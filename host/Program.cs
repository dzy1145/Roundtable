using System.Windows;
using System.Windows.Shell;
using System.Windows.Interop;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Net.Http;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Microsoft.Win32;

namespace Roundtable;
internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        if(args is ["--check"]) return Checks.Run().GetAwaiter().GetResult();
        if(args is ["--apply-update",var parent,var token,var version,var digest])
            return UpdateInstaller.Apply(parent,token,version,digest);
#if UPDATE_PROOF
        if(args is ["--update-proof",..])return UpdateProof.Run(args).GetAwaiter().GetResult();
#endif
        bool smoke=args is ["--smoke"] or ["--smoke-update",_];
        string? restart=args is ["--after-update" or "--smoke-update",var nonce]?nonce:null;
        bool rollback=args is ["--update-failed"];
        if(!smoke&&restart==null&&!rollback&&UpdateInstaller.InProgress())return 0;
        if(restart!=null){
            try{using var handle=UpdateInstaller.Open(restart,"ready");}catch{return 2;}
        }
        using var instance = new Mutex(true, smoke ? null : @"Local\Roundtable-Desktop-1", out bool fresh);
        if(!fresh)
        {
            if(restart!=null)return 2;
            foreach(var p in Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName))
                if(p.Id!=Environment.ProcessId && p.MainWindowHandle!=0)
                {
                    ShowWindow(p.MainWindowHandle,9);
                    SetForegroundWindow(p.MainWindowHandle);
                    break;
                }
            return 0;
        }
        var app = new Application();
        var shell=new Shell(smoke,restart,rollback);
        var result=app.Run(shell);
        if(smoke)shell.CleanTestProfile();
        return result;
    }
    [DllImport("user32.dll")]static extern bool ShowWindow(IntPtr hwnd,int command);
    [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr hwnd);
}

internal sealed class Shell : Window
{
    const string Origin="https://roundtable.local/";
    readonly WebView2 web = new();
    readonly Store store;
    readonly Api api;
    readonly AppUpdate updates;
    readonly bool smoke;
    readonly string? restart;
    readonly bool rollback;
    readonly Dictionary<string,CancellationTokenSource> active=[];
    readonly Dictionary<string,string> roomCalls=[];
    readonly CancellationTokenSource lifetime=new();
    int exitCode = 0;
    bool closing, signingIn, flushing, installing, acknowledged;
    int inferences;
    long flushId;
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int value,int size);

    internal void CleanTestProfile()
    {
        if(!smoke||Path.GetDirectoryName(store.Root)!=Path.TrimEndingDirectorySeparator(Path.GetTempPath())||
            !Regex.IsMatch(Path.GetFileName(store.Root),@"\ARoundtable-check-[a-f0-9]{32}\z"))return;
        for(int i=0;i<24&&Directory.Exists(store.Root);i++)
        {
            try{
                if(File.GetAttributes(store.Root).HasFlag(FileAttributes.ReparsePoint))return;
                Directory.Delete(store.Root,true);
            }catch(Exception e)when(e is IOException or UnauthorizedAccessException){Thread.Sleep(180);}
        }
    }
    void ConfigureCorners()
    {
        var chrome=WindowChrome.GetWindowChrome(this);
        if(!OperatingSystem.IsWindowsVersionAtLeast(10,0,22000))return;
        // A custom region would disable DWM rounding. Leave a narrow glass frame
        // on Windows 11 so the compositor handles snapping, zoom and DPI changes.
        int round=2;
        if(DwmSetWindowAttribute(new WindowInteropHelper(this).Handle,33,ref round,sizeof(int))==0)
            chrome.GlassFrameThickness=new Thickness(1);
    }
    public Shell(bool test,string? startup,bool recovered)
    {
        smoke=test;
        restart=startup;
        rollback=recovered;
        var home = smoke ? Path.Combine(Path.GetTempPath(),"Roundtable-check-"+Tools.Nonce())
                         : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Roundtable");
        store=new Store(home);
        updates=new AppUpdate(home);
        api=new Api(store);
        Title="同桌 · Roundtable";
        Width=Math.Min(1280,SystemParameters.WorkArea.Width*0.9);
        Height=Math.Min(852,SystemParameters.WorkArea.Height*0.92);
        MinWidth=Math.Min(900,SystemParameters.WorkArea.Width);
        MinHeight=Math.Min(600,SystemParameters.WorkArea.Height);
        WindowStartupLocation=WindowStartupLocation.CenterScreen;
        WindowStyle=WindowStyle.None;
        ResizeMode=ResizeMode.CanResize;
        WindowChrome.SetWindowChrome(this,new WindowChrome{CaptionHeight=0, ResizeBorderThickness=new Thickness(6),
            CornerRadius=new CornerRadius(12), GlassFrameThickness=new Thickness(0), UseAeroCaptionButtons=false});
        SourceInitialized+=(_,_)=>ConfigureCorners();
        web.DefaultBackgroundColor=System.Drawing.Color.White;
        Content=web;
        if(smoke||restart!=null){ ShowActivated=false;ShowInTaskbar=false;Opacity=0; }
        Loaded+=Ready;
        StateChanged+=(_,_)=>{ BorderThickness=WindowState==WindowState.Maximized?new Thickness(7):new Thickness(0); Push(new {evt="max",value=WindowState==WindowState.Maximized}); };
        Closed+=(_,_)=>{ lifetime.Cancel(); web.Dispose(); Application.Current.Shutdown(exitCode); };
        Closing+=async (_,e)=>{
            if(installing&&!closing){e.Cancel=true;return;}
            if(closing&&inferences>0){e.Cancel=true;return;}
            if (closing || smoke || web.CoreWebView2==null) return;
            e.Cancel=true;
            if(flushing)return;
            if(inferences!=0 && MessageBox.Show(this,"有模型请求正在进行。停止并退出？","同桌",MessageBoxButton.OKCancel,MessageBoxImage.Question)!=MessageBoxResult.OK)return;
            flushing=true;
            var cycle=++flushId;
            Push(new {evt="closing"});
            await Task.Delay(6000);
            if(IsLoaded && flushing && cycle==flushId)CompleteClose(false);
        };
    }
    async void CompleteClose(bool saved)
    {
        if(!flushing||closing)return;
        flushing=false;
        if(!saved && MessageBox.Show(this,"部分记录还没有保存。仍要退出？","同桌",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)!=MessageBoxResult.Yes)return;
        closing=true;
        // Allow canceled CLI processes to finish their independent cleanup
        // before the last window shuts down the dispatcher.
        foreach(var job in active.Values.ToArray())job.Cancel();
        while(inferences>0)await Task.Delay(60);
        Close();
    }
    async void Ready(object sender,RoutedEventArgs args)
    {
        try
        {
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(store.Root,"WebView"));
            var options=env.CreateCoreWebView2ControllerOptions();
            options.IsInPrivateModeEnabled=true;
            await web.EnsureCoreWebView2Async(env,options);
            var core=web.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.IsZoomControlEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.IsSwipeNavigationEnabled=false;
            core.NavigationStarting+=(_,e)=>e.Cancel=e.Uri!=Origin+"index.html";
            core.NewWindowRequested+=(_,e)=>e.Handled=true;
            core.DownloadStarting+=(_,e)=>e.Cancel=true;
            core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested+=(_,e)=>
            {
                var url=e.Request.Uri;
                string name=url.StartsWith(Origin,StringComparison.Ordinal)?url[Origin.Length..]:"";
                Stream? resource=Regex.IsMatch(name,@"^[a-z0-9.-]+$") ? Assembly.GetExecutingAssembly().GetManifestResourceStream("ui/"+name) : null;
                if(resource==null){ e.Response=env.CreateWebResourceResponse(null,404,"Not Found","");return; }
                string mime=Path.GetExtension(name) switch
                {
                    ".html"=>"text/html; charset=utf-8",".js"=>"application/javascript; charset=utf-8",".css"=>"text/css; charset=utf-8",
                    ".svg"=>"image/svg+xml",".png"=>"image/png",".webp"=>"image/webp",".woff2"=>"font/woff2",_=>"application/octet-stream"
                };
                e.Response=env.CreateWebResourceResponse(resource,200,"OK","Content-Type: "+mime+"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
            };
            core.WebMessageReceived+=OnMessage;
            core.ProcessFailed+=(_,e)=>{ if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited && !closing)core.Reload(); };
            core.Navigate(Origin+"index.html");
            if(!smoke&&restart!=null)
            {
                await Task.Delay(30000,lifetime.Token);
                if(!acknowledged)Fail("更新启动超时");
            }
            if(smoke)
            {
                await Task.Delay(20000,lifetime.Token);
                Fail("启动检测超时");
            }
        }
        catch(OperationCanceledException)when(lifetime.IsCancellationRequested){}
        catch(Exception ex){Fail("窗口加载失败。请检查 Microsoft Edge WebView2 运行时。\n"+ex.Message);}
    }
    void Fail(string text)
    {
        if (smoke||restart!=null&&!acknowledged) Console.Error.WriteLine(text);
        else MessageBox.Show(text,"同桌",MessageBoxButton.OK,MessageBoxImage.Error);
        closing=true;exitCode=1;Close();
    }
    void Push(object payload)
    {
        if(!Dispatcher.CheckAccess()){Dispatcher.BeginInvoke(()=>Push(payload));return;}
        if(!lifetime.IsCancellationRequested && web.CoreWebView2!=null)
            web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(payload,Tools.Json));
    }
    async void OnMessage(object? sender,CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(e.Source!=Origin+"index.html")return;
        string id="";
        try
        {
            using var doc=JsonDocument.Parse(e.WebMessageAsJson);
            var data=doc.RootElement;
            id=Tools.Id(data.Str("id"));
            var method=data.Str("method");
            var x=data.GetProperty("args");
            if(method=="cancel"){if(active.TryGetValue(x.Str("target"),out var pending))pending.Cancel();Push(new {id,ok=true});return;}
            using var task=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
            if(installing||closing&&method!="flushed")throw new UserError("正在退出");
            if(flushing && method is "ask" or "models" or "login" or "updateInstall")throw new UserError("正在退出，已停止发起请求");
            if(method is "ask" or "models")
            {
                if(!active.TryAdd(id,task))throw new UserError("请求编号重复");
                task.CancelAfter(TimeSpan.FromSeconds(method=="models"?35:600));
                if(method=="ask"){inferences++;roomCalls[id]=x.Str("room");}
            }
            try
            {
                object? result=await Handle(method,id,x,task.Token);
                Push(new{id,ok=true,result});
            }
            finally { if(method=="ask"){inferences--;roomCalls.Remove(id);} active.Remove(id); }
        }
        catch(Exception ex)
        {
            var msg=ex switch
            {
                UserError err=>err.Message,
                OperationCanceledException=>"请求已停止或超时",
                HttpRequestException=>"无法连接模型接口，请检查地址和网络",
                JsonException=>"数据格式不兼容",
                UnauthorizedAccessException=>"没有访问该目录的权限",
                IOException=>"文件读写失败，文件可能正被其他程序使用",
                _=>"操作失败，请检查客户端版本和配置 ("+ex.GetType().Name+")"
            };
            Push(new {id,ok=false,error=msg});
        }
    }
    async Task<object?> Handle(string method,string id,JsonElement x,CancellationToken ct)
    {
        if(smoke&&method.StartsWith("update")&&method!="updateInfo")throw new UserError("启动测试禁止联网更新");
        if(smoke && method is "clients" or "models")return Array.Empty<object>();
        if(smoke && method=="ask" && (x.GetProperty("config").Str("kind")!="chat"||
            !x.GetProperty("config").Str("base").StartsWith("http://127.0.0.1:",StringComparison.Ordinal)))throw new UserError("离线测试禁止外部请求");
        switch(method)
        {
            case "ready":
                if(restart!=null&&!acknowledged){
                    await Task.Delay(150,ct);
                    var loaded=await web.CoreWebView2.ExecuteScriptAsync("!!document.querySelector('main .page-title')");
                    if(loaded!="true"||!smoke&&!AcceptUpdate()){Fail("新版未就绪");return null;}
                    if(!smoke){
                        ShowInTaskbar=true;Opacity=1;ShowActivated=true;Activate();
                    }
                }
                if(smoke) _=Smoke();
                else{
                    _=Task.Run(async ()=>{await Task.Delay(3500);updates.CleanWorkers(restart);});
                }
                return new {max=WindowState==WindowState.Maximized};
            case "updateInfo":
                return new {current=AppUpdate.Current,enabled=!smoke,updated=restart!=null&&!smoke,rollback,state=updates.State};
            case "updatePause":updates.Pause();return null;
            case "updateCheck":case "updateDownload":case "updateDiscard":case "updateInstall":
                if(method=="updateInstall"){
                    if(signingIn||inferences!=0||active.Count!=0)throw new UserError("模型仍在运行或登录，请稍后安装");
                    installing=true;
                }
                try{
                    var result=await Task.Run(()=>updates.Run(method,
                        report=>Push(new {evt="chunk",id,delta=JsonSerializer.Serialize(report,Tools.Json)}),ct),ct);
                    if(result.Phase=="installing"){
                        closing=true;
                        _=Dispatcher.BeginInvoke(Close);
                    }
                    return result;
                }
                finally{if(method=="updateInstall"&&!closing)installing=false;}
            case "min": WindowState=WindowState.Minimized;break;
            case "max": WindowState=WindowState==WindowState.Maximized?WindowState.Normal:WindowState.Maximized;break;
            case "close":Close();break;
            case "drag":
                var handle=new WindowInteropHelper(this).Handle;
                ReleaseCapture();SendMessage(handle,0xA1,2,0);break;
            case "flushed":CompleteClose(x.Flag("ok"));return null;
            case "copy":Clipboard.SetText(x.Str("text"));break;
            case "load":return store.Load(x.Str("key"));
            case "save":store.Save(x.Str("key"),x.GetProperty("value"));break;
            case "settleRoom":
                // A canceled call still owns its workspace while the CLI cleans up.
                var room=x.Str("room");
                while(roomCalls.ContainsValue(room))await Task.Delay(80,ct);
                break;
            case "eraseRoom":store.EraseRoom(x.Str("key"),x.GetProperty("library"));break;
            case "key":store.SetKey(x.Str("key"),Api.Address(x.Str("base")),x.Str("value"));break;
            case "clients":
                await Task.Run(TurnScope.Recover);
                return await Task.Run(()=>Clients.Status(ct),ct);
            case "login":
                if(signingIn)throw new UserError("已有登录窗口");
                signingIn=true;
                try { await ClientLogin.Open(this,Clients.DoubaoPath(),ct); }
                finally { signingIn=false; }
                break;
            case "models":
                var config=x.GetProperty("config");
                return IsApi(config)?await api.Models(config,ct):await Task.Run(()=>Clients.Models(config.Str("kind"),ct),ct);
            case "ask":
                var cfg=x.GetProperty("config");
                var prompt=x.Str("prompt").Trim();
                if(prompt.Length is 0 or >250000)throw new UserError("消息为空或上下文超过 25 万字符");
                return IsApi(cfg)?await api.Ask(cfg,prompt,d=>Push(new {evt="chunk",id,delta=d}),ct)
                    :await Task.Run(()=>Clients.Ask(cfg,prompt,ct),ct);
            case "export":
                var picker=new SaveFileDialog{ Filter="Markdown (*.md)|*.md", FileName=Regex.Replace(x.Str("name"), @"[\\/<>:""|?*]","_")+".md",AddExtension=true,DefaultExt=".md",OverwritePrompt=true };
                if(picker.ShowDialog(this)!=true)return false;
                if(Path.GetExtension(picker.FileName).ToLowerInvariant()!=".md")throw new UserError("仅支持导出 Markdown 文件");
                Tools.Atomic(picker.FileName,Tools.Utf8.GetBytes(x.Str("text")),picker.FileName+".bak-"+Tools.Stamp());return true;
            default:throw new UserError("未知操作");
        }
        return null;
    }
    bool AcceptUpdate()
    {
        if(restart==null)return true;
        try{
            using var ready=UpdateInstaller.Open(restart,"ready");
            using var accept=UpdateInstaller.Open(restart,"accept");
            ready.Set();
            return acknowledged=accept.WaitOne(9000);
        }catch{return false;}
    }
    static bool IsApi(JsonElement cfg)=>cfg.Str("kind") is "chat" or "responses" or "anthropic";
    async Task Smoke()
    {
        try
        {
            await Task.Delay(250);
            var chrome=WindowChrome.GetWindowChrome(this);
            if(chrome.CornerRadius.TopLeft<8)throw new UserError("备用窗口圆角未启用");
            if(OperatingSystem.IsWindowsVersionAtLeast(10,0,22000)&&
               DwmGetWindowAttribute(new WindowInteropHelper(this).Handle,33,out var setting,sizeof(int))==0&&setting!=2)
                throw new UserError("系统窗口圆角未启用");
            WindowState=WindowState.Maximized;
            await Task.Delay(80,lifetime.Token);
            if(WindowState!=WindowState.Maximized||BorderThickness.Top<=0)throw new UserError("最大化布局错误");
            WindowState=WindowState.Normal;
            await Task.Delay(80,lifetime.Token);
            if(WindowState!=WindowState.Normal||BorderThickness.Top!=0)throw new UserError("还原布局错误");
            Console.WriteLine("PASS native window corners and restore");
            var status=await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('main')?.innerText.includes('伙伴大厅') && document.querySelectorAll('[data-seat]').length>=6");
            if(status!="true") {Fail("大厅未加载");return;}
            await Checks.LocalServer(async addr=>{
                using var timer=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
                timer.CancelAfter(TimeSpan.FromSeconds(13));
                var script="""
                (async()=>{
                  const wait=ms=>new Promise(r=>setTimeout(r,ms));
                  const click=async text=>{
                    for(let i=0;i<40;i++){
                      const el=Array.from(document.querySelectorAll('button')).find(b=>!b.disabled&&(b.getAttribute('aria-label')===text||b.textContent.trim()===text))
                      if(el){el.click();await wait(40);return}
                      await wait(40)
                    }
                    throw new Error(text)
                  }
                  const fill=async (label,value)=>{
                    const el=document.querySelector('[aria-label="'+label+'"]')
                    if(!el)throw new Error(label)
                    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value)
                    el.dispatchEvent(new Event('input',{bubbles:true}));await wait(40)
                  }
                  await click('偏好设置')
                  if(!document.querySelector('.update-settings')?.innerText.includes('__VERSION__')||
                     !document.querySelector('[aria-label="自动检查更新"]'))throw Error('更新入口或版本号')
                  await click('伙伴大厅');await click('按模型');await click('添加 API')
                  await fill('连接名称','本机接口');await fill('接口地址','__LOCAL__');await fill('模型 ID','local')
                  await click('保存');await click('本机接口');await click('选择玩法')
                  document.querySelector('.mode-card').click();await wait(60)
                  await click('开始聊天');await fill('消息','测试');await click('发送')
                })().catch(e=>window.testIssue=e.message);
                """;
                await web.CoreWebView2.ExecuteScriptAsync(script.Replace("__LOCAL__",addr).Replace("__VERSION__",AppUpdate.Current));
                while(!timer.IsCancellationRequested)
                {
                    await Task.Delay(120,timer.Token);
                    var answer=await web.CoreWebView2.ExecuteScriptAsync("window.testIssue||document.querySelector('.error-row')?.innerText||document.querySelector('.markdown')?.innerText||''");
                    var value=JsonSerializer.Deserialize<string>(answer)??"";
                    if(value=="")continue;
                    if(value.Trim()!="你好")throw new UserError("连接检查未完成 · "+value);
                    var db=JsonSerializer.SerializeToElement(store.Load("library"));
                    var room=db.GetProperty("rooms")[0].Str("id");
                    var lines=JsonSerializer.SerializeToElement(store.Load("room-"+room)).GetProperty("lines");
                    if(lines.GetArrayLength()!=2||lines[1].Str("text")!="你好")throw new UserError("消息未保存");
                    await web.CoreWebView2.ExecuteScriptAsync("""
                    (async()=>{
                      for(const name of ['房间设置','删除房间','永久删除']){
                        const button=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===name||b.textContent.trim()===name)
                        if(!button)throw Error(name)
                        button.click()
                        await new Promise(resolve=>setTimeout(resolve,80))
                      }
                    })().catch(e=>window.testIssue=e.message)
                    """);
                    for(int i=0;i<45&&store.Load("room-"+room)!=null;i++)await Task.Delay(80,timer.Token);
                    if(store.Load("room-"+room)!=null||Directory.Exists(Path.Combine(store.Root,"Archive"))||
                        JsonSerializer.SerializeToElement(store.Load("library")).GetProperty("rooms").GetArrayLength()!=0)
                        throw new UserError("永久删除未完成");
                    Console.WriteLine("PASS permanent room removal through WebView2");
                    return value.Trim();
                }
                throw new UserError("连接检查超时");
            },lifetime.Token);
            Console.WriteLine("WebView2 loaded");
            if(!AcceptUpdate()){Fail("验证未获确认");return;}
            Close();
        }
        catch(Exception ex) { if(!lifetime.IsCancellationRequested)Fail("无法验证大厅 · "+ex.Message); }
    }
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,IntPtr l);
}
