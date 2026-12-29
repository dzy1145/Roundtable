using System.Net.Http;
using System.Reflection;

namespace Roundtable;

internal sealed record UpdateStatus(string Phase,UpdateOffer? Offer=null,long Received=0,string Error="");

internal sealed class AppUpdate(string home, ReleaseFeed? source=null)
{
    internal static readonly string Current=Assembly.GetExecutingAssembly().GetName().Version!.ToString(3);
    internal static readonly Version Installed=ReleaseFeed.ReadVersion(Current);
    readonly ReleaseFeed feed=source??new();
    readonly string cache=Path.Combine(home,"Updates");
    readonly object sync=new();
    UpdateStatus state=new("idle");
    CancellationTokenSource? operation;
    bool downloading,paused;
    internal UpdateStatus State=>state;

    static string Stem(UpdateOffer offer)=>"v"+offer.Version+"-"+offer.Digest;
    string FileFor(UpdateOffer offer,string ext)=>Path.Combine(cache,Stem(offer)+ext);
    internal static void Regular(string path)
    {
        if(File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
            throw new UserError("更新目录或文件为链接，已停止安装");
    }
    static long Size(string file)
    {
        if(!File.Exists(file))return 0;
        Regular(file);
        return new FileInfo(file).Length;
    }
    internal static void Remove(string file)
    {
        try {if(File.Exists(file)){Regular(file);File.Delete(file);}}
        catch(Exception e)when(e is IOException or UnauthorizedAccessException or UserError){}
    }
    void SetUp()
    {
        Regular(home);
        Directory.CreateDirectory(cache);
        Regular(cache);
    }
    void Prune(UpdateOffer? keep)
    {
        foreach(var path in Directory.EnumerateFiles(cache)){
            var name=Path.GetFileName(path);
            if(Regex.IsMatch(name,@"\Av[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}-[0-9a-f]{64}\.(?:zip|part)\z")&&
               (keep==null||Path.GetFileNameWithoutExtension(name)!=Stem(keep)))Remove(path);
        }
    }
    internal void CleanWorkers(string? applied=null)
    {
        try{
            if(!Directory.Exists(cache))return;
            Regular(home);Regular(cache);
            foreach(var file in Directory.EnumerateFiles(cache)){
                var name=Path.GetFileName(file);
                if(Regex.IsMatch(name,@"\Aworker-[a-f0-9]{32}\.exe\z")&&
                   (name=="worker-"+applied+".exe"||File.GetLastWriteTimeUtc(file)<DateTime.UtcNow.AddMinutes(-5)))Remove(file);
                var match=Regex.Match(name,@"\Av([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})-[0-9a-f]{64}\.(?:zip|part)\z");
                if(match.Success&&Version.TryParse(match.Groups[1].Value,out var old)&&old<=Installed)Remove(file);
            }
        }catch(Exception e)when(e is IOException or UnauthorizedAccessException or UserError){}
    }
    internal void Pause()
    {
        lock(sync)if(downloading&&operation!=null){paused=true;operation.Cancel();}
    }
    // Only a checked offer held in native memory can be downloaded or installed.
    internal async Task<UpdateStatus> Run(string method,Action<DownloadReport> progress,CancellationToken cancel)
    {
        using var task=CancellationTokenSource.CreateLinkedTokenSource(cancel);
        lock(sync){
            if(operation!=null)throw new UserError("更新操作正在进行");
            operation=task;paused=false;downloading=method=="updateDownload";
        }
        task.CancelAfter(TimeSpan.FromSeconds(method=="updateDownload"?3600:method=="updateInstall"?90:25));
        var ct=task.Token;
        try{
            if(method=="updateCheck"){
                var offer=await feed.Latest(Installed,ct);
                SetUp();
                Prune(offer);
                if(offer==null)return state=new("latest");
                state=new("available",offer);
                var zip=FileFor(offer,".zip");
                if(File.Exists(zip)){
                    try{
                        progress(new("verifying",offer.Size,offer.Size,""));
                        await Verify(zip,offer,ct);
                        return state=new("ready",offer,offer.Size);
                    }catch(InvalidDataException){Remove(zip);}
                }
                return state=Partial(offer);
            }
            var target=state.Offer??throw new UserError("请先检查更新");
            SetUp();
            if(method=="updateDiscard"){
                foreach(var ext in new[]{".part",".zip"}){
                    var path=FileFor(target,ext);
                    Remove(path);
                    if(File.Exists(path))throw new UserError("更新文件暂时被占用");
                }
                return state=new("available",target);
            }
            if(method=="updateDownload"){
                if(state.Phase=="ready")return state;
                await Fetch(target,progress,ct);
                return state=new("ready",target,target.Size);
            }
            if(method!="updateInstall"||state.Phase!="ready")throw new UserError("更新包还未就绪");
            var file=FileFor(target,".zip");
            if(!File.Exists(file))return state=Partial(target,"更新包已移除，请重新下载");
            Regular(file);
            // Recheck the official digest before using a cached package. The
            // check also catches withdrawn releases and replaced attachments.
            using(var refresh=CancellationTokenSource.CreateLinkedTokenSource(ct)){
                refresh.CancelAfter(TimeSpan.FromSeconds(25));
                var active=await feed.Latest(Installed,refresh.Token);
                if(active?.Version!=target.Version||active.Digest!=target.Digest||active.Size!=target.Size){
                    Remove(file);
                    return state=new("idle",Error:"正式版本已变更，请重新检查");
                }
            }
            await UpdateInstaller.Arm(cache,file,target,ct);
            return state=new("installing",target,target.Size);
        }
        catch(Exception ex)when(ex is not OutOfMemoryException)
        {
            var message=ex switch{
                OperationCanceledException when paused=>"",
                OperationCanceledException=>"连接超时，请稍后重试",
                UserError err=>err.Message,
                HttpRequestException=>"无法连接更新服务，请检查网络",
                JsonException=>"版本信息异常，请稍后重试",
                InvalidDataException=>"校验未通过，请重新下载",
                UnauthorizedAccessException=>"没有写入权限，请将同桌移至可写目录",
                IOException=>"文件读写失败，请检查可用空间及文件占用",
                _=>"更新未完成，请稍后重试"
            };
            if(method=="updateInstall"&&ex is InvalidDataException&&state.Offer is {} bad){
                Remove(FileFor(bad,".zip"));
                return state=new("available",bad,Error:message);
            }
            if(method=="updateDownload"&&state.Offer is {} interrupted)
                return state=Partial(interrupted,message);
            return state=state with{Error=message};
        }
        finally{lock(sync){operation=null;downloading=false;}}
    }

    UpdateStatus Partial(UpdateOffer offer,string error="")
    {
        var part=FileFor(offer,".part");
        var size=Size(part);
        if(size>offer.Size){Remove(part);size=0;}
        return new(size>0?"paused":"available",offer,size,error);
    }
    static async Task Verify(string path,UpdateOffer offer,CancellationToken ct)
    {
        Regular(path);
        await using var data=File.OpenRead(path);
        await ReleaseFeed.Validate(data,offer,null,ct);
    }
    async Task Fetch(UpdateOffer offer,Action<DownloadReport> progress,CancellationToken ct)
    {
        var part=FileFor(offer,".part");
        var zip=FileFor(offer,".zip");
        var initial=Partial(offer).Received;
        progress(new("connecting",initial,offer.Size,""));
        var urls=await feed.Sources(offer,ct);
        // One extra official attempt permits a full retry after an untrusted
        // partial file, or continuation after the direct connection dropped.
        Exception? last=null;
        foreach(var uri in urls.Append(urls[^1])){
            ct.ThrowIfCancellationRequested();
            try{
                if(File.Exists(part))Regular(part);
                await using(var writer=new FileStream(part,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None,81920,true)){
                    await feed.Transfer(offer,uri,writer,progress,ct);
                    progress(new("verifying",offer.Size,offer.Size,""));
                    await ReleaseFeed.Validate(writer,offer,null,ct);
                    writer.Flush(true);
                }
                ct.ThrowIfCancellationRequested();
                File.Move(part,zip,true);
                return;
            }
            catch(InvalidDataException e){Remove(part);last=e;}
            catch(OperationCanceledException e)when(!ct.IsCancellationRequested){last=e;}
            catch(Exception e)when(e is HttpRequestException or UserError or IOException){
                last=e;
                if(e is IOException io && (io.HResult&0xffff) is 39 or 112)
                    throw new UserError("磁盘可用空间不足");
            }
            progress(new("connecting",Partial(offer).Received,offer.Size,""));
        }
        throw last??new UserError("暂时无法下载更新");
    }
}
