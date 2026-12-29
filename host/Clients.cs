using Microsoft.Win32;
namespace Roundtable;

internal sealed record Availability(string Kind, string? Path, bool? SignedIn = null);
internal sealed record ModelInfo(string Id, string Name, string[] Efforts);
internal sealed record Result(int Code, string Output, string Error);

internal static class Clients
{
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    static string? Find(params string?[] paths) => paths.FirstOrDefault(p => !string.IsNullOrWhiteSpace(p) && File.Exists(p));
    static string? OnPath(string exe) => Find((Environment.GetEnvironmentVariable("PATH") ?? "")
        .Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
        .Where(Path.IsPathFullyQualified).Select(p => Path.Combine(p, exe)).ToArray());
    static string? Latest(string dir, string child)
    {
        try { return Find(Directory.EnumerateDirectories(dir).Select(x => Path.Combine(x, child))
            .Where(File.Exists).OrderByDescending(File.GetLastWriteTimeUtc).ToArray()); }
        catch { return null; }
    }
    static string? CodexDesktop()
    {
        try
        {
            using var packages=Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages");
            if(packages==null)return null;
            foreach(var id in packages.GetSubKeyNames().Where(s=>s.StartsWith("OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)).OrderDescending())
            {
                using var row=packages.OpenSubKey(id);
                if(row?.GetValue("PackageRootFolder") is not string dir)continue;
                var exe=Path.Combine(dir,@"app\resources\codex.exe");
                if(File.Exists(exe))return exe;
            }
        }
        catch(UnauthorizedAccessException){}
        return null;
    }
    static string? InstallDir(string product)
    {
        foreach (var root in new[] {Registry.CurrentUser, Registry.LocalMachine})
        {
            using var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall");
            if (key == null) continue;
            foreach (var sub in key.GetSubKeyNames())
            {
                try
                {
                    using var row = key.OpenSubKey(sub);
                    if (row != null && (row.GetValue("DisplayName") as string)?.StartsWith(product, StringComparison.OrdinalIgnoreCase) == true
                        && row.GetValue("InstallLocation") is string dir) return dir;
                }
                catch (UnauthorizedAccessException) { }
            }
        }
        return null;
    }
    internal static string? Locate(string kind)
    {
        switch(kind)
        {
            case "dsh":
                var dirs = new[] { @"D:\deepseek harness", Path.Combine(Local, @"Programs\deepseek harness"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"DeepSeek Harness"), InstallDir("DeepSeek Harness") };
                return Find(dirs.Where(x=>x != null).Select(x=>Path.Combine(x!, "DeepSeek Harness.exe")).ToArray());
            case "codex": return CodexDesktop() ?? OnPath("codex.exe") ?? Latest(Path.Combine(Local, @"OpenAI\Codex\bin"), "codex.exe");
            case "agy": return Find(Path.Combine(Local, @"agy\bin\agy.exe"), Path.Combine(Home,@".local\bin\agy.exe"), OnPath("agy.exe"));
            case "doubao": return Find(Latest(Path.Combine(Local, @"Roundtable\Clients"), "doubao.exe"),
                Path.Combine(Home, @".doubao\bin\doubao.exe"),
                Path.Combine(Home, @"AppData\Roaming\npm\node_modules\@bytedance\doubao-cli\bin\doubao.exe"),
                OnPath("doubao.exe") is string bin && File.Exists(Path.Combine(Path.GetDirectoryName(bin)!, "manifest.json")) ? bin : null);
        }
        return null;
    }
    static string Require(string kind) => Locate(kind) ?? throw new UserError("未找到对应客户端的命令行程序");
    internal static async Task<Availability[]> Status(CancellationToken ct)
    {
        return await Task.WhenAll(new[] {"dsh","codex","agy","doubao"}.Select(async kind =>
        {
            var exe = Locate(kind);
            bool? signedIn = null;
            if(exe != null && kind is "doubao" or "agy" or "codex")
            {
                try
                {
                    using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    limit.CancelAfter(TimeSpan.FromSeconds(12));
                    string[] args = kind switch {"doubao"=>["auth","status"], "agy"=>["login","--status"], _=>["login","status"]};
                    var res = await Run(exe, args, null, Path.GetTempPath(), limit.Token);
                    signedIn = res.Code == 0 && !Regex.IsMatch(res.Output + res.Error, "未登[录陆]|请先登录|not (logged|signed) in", RegexOptions.IgnoreCase);
                }
                catch { signedIn = null; }
            }
            return new Availability(kind, exe, signedIn);
        }));
    }

    internal static string DoubaoPath()=>Require("doubao");
    static ProcessStartInfo Start(string path, IEnumerable<string> args, string cwd)
    {
        var psi = new ProcessStartInfo(path)
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = cwd,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false), StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        foreach (var arg in args) psi.ArgumentList.Add(arg);
        psi.Environment.Remove("ELECTRON_RUN_AS_NODE");
        if (path.EndsWith("DeepSeek Harness.exe", StringComparison.OrdinalIgnoreCase)) psi.Environment["ELECTRON_RUN_AS_NODE"]="1";
        return psi;
    }
    static void Stop(Process process)
    {
        try { if(!process.HasExited) process.Kill(entireProcessTree:true); } catch { }
    }
    internal static async Task<Result> Run(string path, IEnumerable<string> args, string? input, string cwd, CancellationToken ct,Action<string>? observe=null)
    {
        ct.ThrowIfCancellationRequested();
        using var p = Process.Start(Start(path, args, cwd)) ?? throw new UserError("未能启动本机程序");
        using var kill = ct.Register(() => Stop(p));
        try
        {
            async Task<string> ReadOutput()
            {
                if(observe==null)return await p.StandardOutput.ReadToEndAsync();
                var text=new StringBuilder();
                while(await p.StandardOutput.ReadLineAsync() is string line)
                {
                    observe(line.TrimStart('\uFEFF'));
                    text.AppendLine(line);
                }
                return text.ToString();
            }
            var stdout = ReadOutput();
            var stderr = p.StandardError.ReadToEndAsync();
            try { if (input != null) await p.StandardInput.WriteAsync(input.AsMemory(), ct); p.StandardInput.Close(); }
            catch (IOException) { }
            await p.WaitForExitAsync();
            await Task.WhenAll(stdout,stderr);
            ct.ThrowIfCancellationRequested();
            return new Result(p.ExitCode, (await stdout).Trim().TrimStart('\uFEFF'), (await stderr).Trim());
        }
        finally { Stop(p); }
    }
    static async Task<ModelInfo[]> CodexModels(string exe, CancellationToken ct)
    {
        using var p = Process.Start(Start(exe, ["app-server","--listen","stdio://"], Path.GetTempPath()))!;
        using var kill = ct.Register(()=>Stop(p));
        try
        {
            _ = p.StandardError.ReadToEndAsync(ct);
            p.StandardInput.AutoFlush = true;
            await p.StandardInput.WriteLineAsync(JsonSerializer.Serialize(new{id=1,method="initialize",@params=new{clientInfo=new{name="roundtable",version=AppUpdate.Current}}}));
            while (await p.StandardOutput.ReadLineAsync(ct) is string line)
            {
                var evt = JsonNode.Parse(line);
                switch (evt?["id"]?.ToString())
                {
                    case "1":
                        await p.StandardInput.WriteLineAsync("""{"method":"initialized","params":{}}""");
                        await p.StandardInput.WriteLineAsync("""{"id":2,"method":"model/list","params":{"limit":100}}""");
                        break;
                    case "2":
                        var rows = evt!["result"]?["data"]?.AsArray() ?? throw new UserError("Codex 暂时无法列出模型");
                        return rows.Select(x=>new ModelInfo(x!["model"]!.ToString(),x["displayName"]!.ToString(),
                            x["supportedReasoningEfforts"]!.AsArray().Select(y=>y!["reasoningEffort"]!.ToString()).ToArray())).ToArray();
                }
            }
            throw new UserError("Codex 没有返回模型");
        }
        finally { try { p.StandardInput.Close(); if(!p.HasExited && !p.WaitForExit(1000)) Stop(p); } catch { Stop(p); } }
    }
    public static async Task<ModelInfo[]> Models(string kind, CancellationToken ct)
    {
        var exe = Require(kind);
        if (kind=="codex") return await CodexModels(exe,ct);
        if (kind=="dsh") return [new("deepseek-flash","DeepSeek-V4.1-Flash",["off","low","high","max"]),
            new("deepseek-v4-pro","DeepSeek-V4-Pro",["off","low","high","max"])];
        string[] args = kind=="agy" ? ["models"] : ["model","list","--json"];
        var r = await Run(exe,args,null,Path.GetTempPath(),ct);
        if(r.Code!=0) throw Failure(kind,r);
        if(kind=="agy")
        {
            var entries = r.Output.Split('\n',StringSplitOptions.TrimEntries)
                .Select(s=>s.Split('\t')).Where(a=>a.Length>=2).Select(a=>new {
                    id=Regex.Replace(a[0], "-(none|low|medium|high|xhigh|max)$",""),
                    name=Regex.Replace(a[1], @"\s*\((None|Low|Medium|High|XHigh|Max)\)$","",RegexOptions.IgnoreCase),
                    effort=Regex.Match(a[0], "-(none|low|medium|high|xhigh|max)$").Groups[1].Value
                });
            return entries.GroupBy(e=>e.id).Select(g=>new ModelInfo(g.Key,g.First().name,
                g.Where(e=>e.effort.Length>0).Select(e=>e.effort).Distinct().OrderBy(e=>Array.IndexOf(new[]{"none","low","medium","high","xhigh","max"},e)).ToArray())).ToArray();
        }
        var root=JsonNode.Parse(r.Output);
        var list = root as JsonArray ?? (root?["result"] as JsonArray) ?? (root?["result"]?["models"] as JsonArray) ?? root?["models"] as JsonArray;
        if (list == null) throw new UserError("未识别到豆包模型列表，可以手填模型 ID");
        return list.Select(x=>{
            var key=(x!["id"] ?? x["model_id"] ?? x["modelId"] ?? x["model"] ?? x["name"])?.ToString() ?? "";
            var levels=(x["efforts"] ?? x["supported_efforts"] ?? x["reasoning_efforts"] ?? x["supportedEfforts"]) as JsonArray;
            return new ModelInfo(key,(x["display_name"]??x["displayName"]??x["name"])?.ToString()??key,
                levels?.Select(z=>z is JsonObject ? (z["id"]??z["effort"])?.ToString()??"" : z!.ToString()).Where(z=>z!="").ToArray()
                    ?? ["none","minimal","low","medium","high","xhigh","max"]);
        }).Where(x=>x.Id.Length>0).ToArray();
    }
    static UserError Failure(string kind, Result r)
    {
        var err = r.Error+"\n"+r.Output;
        if(Regex.IsMatch(err, "401|unauthorized|auth_required|not (logged|signed) in|requires? login|sign.in required|未登|登录|credential|authenticat|api.key|sign.in to", RegexOptions.IgnoreCase))
            return new UserError("客户端需要登录或重新授权。请在模型设置中检查连接");
        if(Regex.IsMatch(err,"quota|429|rate.?limit|额度|余额|限流",RegexOptions.IgnoreCase))
            return new UserError("用量不足或请求过于频繁，已暂停");
        if(Regex.IsMatch(err,"model|effort|reasoning|not supported|unrecognized|模型",RegexOptions.IgnoreCase))
            return new UserError("客户端不接受当前模型、推理档位或启动参数，请刷新模型列表");
        if(Regex.IsMatch(err,"timed? ?out|network|connect|dns|proxy|网络",RegexOptions.IgnoreCase))
            return new UserError("客户端网络连接失败，请检查网络");
        return new UserError(kind+" 请求失败，退出码 "+r.Code+"。未自动重发");
    }

    internal static string DshPatch(string model, string effort, string route,string cwd)
    {
        var patch = new JsonArray();
        patch.Add(new JsonObject {["id"]="session-persistence-jsonl",["config"]=new JsonObject {
            ["root"]=Path.Combine(cwd,"sessions")
        }});
        foreach(var id in new[]{"credentials","authorization","deepseek-account"}) patch.Add(new JsonObject {["id"]=id, ["disabled"]=false});
        var config = new JsonObject { ["provider"] = route=="api"?"deepseek-official":"deepseek-account", ["model"]=model.Length==0?"deepseek-flash":model };
        if(effort.Length>0) config["reasoningEffort"]=effort;
        patch.Add(new JsonObject {["id"]="agent-default-model", ["config"]=config});
        foreach(var id in new[]{"tool-pwsh","tool-bash","tool-jobs","tool-fs","tool-fs-search","tool-web","tool-agent-team","tool-subagent",
               "tool-subagent-fork","tool-subagent-control","tool-plugin-manager","tool-skill","agent-instructions","session-title-llm"})
            patch.Add(new JsonObject {["id"]=id,["disabled"]=true});
        return patch.ToJsonString();
    }
    internal static string[] DshArgs(string exe,string patch) => ["--expose-internals",
        Path.Combine(Path.GetDirectoryName(exe)!,@"resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js"),
        "headless","--patch",patch,"--permission-mode","read-only","--approval-policy","never","-"];
    internal static string AgResponse(string raw, string requested)
    {
        string? reply = null;
        foreach(var line in raw.Split('\n',StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            var j=JsonNode.Parse(line)!;
            if(j["event"]?.ToString()=="init" && requested!="" && j["init"]?["model"]?.ToString()!=requested)
                throw new UserError("Antigravity 返回了其他模型，请刷新列表");
            if(j["step_update"]?["step_type"]?.ToString()=="tool") throw new UserError("Antigravity 尝试使用工具，本轮已中止");
            if(j["event"]?.ToString()=="error" || j["error"]!=null) throw new UserError("Antigravity 返回错误");
            if(j["event"]?.ToString()=="result" && j["result"]?["status"]?.ToString()=="SUCCESS")
                reply=j["result"]?["response"]?.ToString();
        }
        return reply ?? throw new UserError("Antigravity 没有返回完整结果");
    }
    internal static async Task<string> Ask(JsonElement cfg,string prompt,CancellationToken ct)
    {
        string kind=cfg.Str("kind"), model=cfg.Str("model").Trim(), effort=cfg.Str("effort");
        if(!Regex.IsMatch(effort,@"^(|off|none|minimal|low|medium|high|xhigh|max|ultra|persistent)$") ||
           model.Length>160 || model.StartsWith('-') || model.Any(char.IsControl)) throw new UserError("模型或推理等级不合法");
        var exe=Require(kind);
        ct.ThrowIfCancellationRequested();
        var scope=TurnScope.Create(kind);
        var cwd=scope.DirectoryPath;
        var answered=false;
        var patch = Path.Combine(cwd, "model.yml");
        var input=prompt;
        List<string> args=[];
        try
        {
            switch(kind)
            {
                case "dsh":
                    File.WriteAllText(patch,DshPatch(model,effort,cfg.Str("route"),cwd),Tools.Utf8);
                    args.AddRange(DshArgs(exe,patch));
                    break;
                case "codex":
                    args.AddRange(["exec","--ignore-user-config","--ephemeral","--skip-git-repo-check","--no-subagents",
                        "--sandbox","read-only","-c","web_search=\"disabled\"","-c","history.persistence=\"none\"",
                        "-c","log_dir="+JsonSerializer.Serialize(cwd),"--color","never"]);
                    foreach(var flag in new[]{"apps","computer_use","plugins","shell_tool","unified_exec","multi_agent_v2","memories"}) args.AddRange(["--disable",flag]);
                    if(model!="") args.AddRange(["--model",model]);
                    if(effort!="")args.AddRange(["-c","model_reasoning_effort=\""+effort+"\""]);
                    args.Add("-");
                    break;
                case "agy":
                    var deny = new[]{"read_file","write_file","command","unsandboxed","mcp","read_url","execute_url"}.Select(s=>s+"(*)").ToArray();
                    args.AddRange(["--no-server","--log-file",Path.Combine(cwd,"agy.log"),"--mode=plan","--sandbox","--disable-slash-commands",
                        "--settings",JsonSerializer.Serialize(new {permissions=new {deny}}),"--input-format","stream-json",
                        "--output-format","stream-json","--print-timeout","9m"]);
                    if(model!="" && effort!="") model = Regex.Replace(model, "-(none|low|medium|high|xhigh|max)$","")+"-"+effort;
                    if(model!="") args.AddRange(["--model",model]);
                    else if(effort!="") args.AddRange(["--effort",effort]);
                    input=JsonSerializer.Serialize(new { @event="user",message=new {content=prompt} })+"\n";
                    break;
                case "doubao":
                    args.AddRange(["-C",cwd,"-p","-","--permission-mode","ask_always","--output-format","text"]);
                    if(model!="") args.AddRange(["--model", model]);
                    if(effort!="")args.AddRange(["--effort",effort]);
                    break;
                default: throw new UserError("未知客户端");
            }
            var result=await Run(exe,args,input,kind=="doubao"?Path.GetTempPath():cwd,ct,kind=="agy"?scope.Observe:null);
            answered=result.Code==0;
            if(result.Code!=0)throw Failure(kind,result);
            var answer=kind=="agy"?AgResponse(result.Output,model):result.Output;
            return !string.IsNullOrWhiteSpace(answer) ? answer : throw new UserError("模型没有返回文本");
        }
        finally
        {
            await scope.Finish(answered);
        }
    }
}
