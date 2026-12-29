using System.Security.Cryptography;

namespace Roundtable;

// Every invocation owns a fresh directory. A staged client id is bound to this
// directory and Windows account, and contains no room id, user text or reply.
internal sealed class TurnScope
{
    internal static readonly string Root=Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData),"Roundtable","Turns");
    static readonly Regex Name=new(@"\A(dsh|agy|codex|doubao)-[0-9a-f]{32}\z");
    static readonly SemaphoreSlim RecoveryLock=new(1);
    static readonly object Gate=new();
    static readonly HashSet<string> Busy=new(StringComparer.OrdinalIgnoreCase);
    readonly string kind;
    public string DirectoryPath {get;}
    string Ticket=>Path.Combine(DirectoryPath,".cleanup");
    string AuthFile=>Path.Combine(DirectoryPath,".owner");
    string? id;
    bool captured;
    TurnScope(string directory,string source){DirectoryPath=directory;kind=source;}
    static void Plain(string path)
    {
        if(!Directory.Exists(path)||File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
            throw new UserError("本机临时目录不可用");
    }
    static bool Owned(string path)
    {
        var full=Path.GetFullPath(path);
        return Path.GetDirectoryName(full)!.Equals(Root,StringComparison.OrdinalIgnoreCase)
            && Name.IsMatch(Path.GetFileName(full));
    }
    static void CheckRoot()
    {
        var parent=Tools.Folder(Path.GetDirectoryName(Root)!);
        Plain(parent);Plain(Tools.Folder(Root));
    }
    void Seal(string path,string value)
    {
        var bytes=ProtectedData.Protect(Tools.Utf8.GetBytes(value),Tools.Utf8.GetBytes(DirectoryPath),DataProtectionScope.CurrentUser);
        Tools.Atomic(path,bytes);
    }
    string ReadSeal(string path)
    {
        if(File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)||new FileInfo(path).Length>4096)
            throw new UserError("无法核对临时目录");
        var bytes=ProtectedData.Unprotect(File.ReadAllBytes(path),Tools.Utf8.GetBytes(DirectoryPath),DataProtectionScope.CurrentUser);
        return Tools.Utf8.GetString(bytes);
    }
    internal static TurnScope Create(string source)
    {
        if(source is not ("dsh" or "codex" or "agy" or "doubao"))throw new UserError("未知客户端");
        CheckRoot();
        var path=Path.Combine(Root,source+"-"+Tools.Nonce());
        lock(Gate)
        {
            if(Directory.Exists(path))throw new UserError("临时目录冲突");
            var scope=new TurnScope(Tools.Folder(path),source);
            Plain(path);
            scope.Seal(scope.AuthFile,"roundtable-turn-1");
            Busy.Add(path);
            return scope;
        }
    }
    internal static string? InitId(string line,string cwd)
    {
        try
        {
            using var doc=JsonDocument.Parse(line);
            var obj=doc.RootElement;
            if(obj.Str("event")!="init"||!obj.TryGetProperty("init",out var init))return null;
            var reported=init.Str("cwd");
            if(reported.Length!=0&&!string.Equals(Path.TrimEndingDirectorySeparator(reported.Replace('/','\\')),
                Path.TrimEndingDirectorySeparator(cwd),StringComparison.OrdinalIgnoreCase))return null;
            if(Guid.TryParseExact(obj.Str("conversation_id"),"D",out var key)&&key!=Guid.Empty)return key.ToString("D");
        }catch(JsonException){}
        return null;
    }
    public void Observe(string line)
    {
        if(kind!="agy"||id!=null)return;
        var found=InitId(line,DirectoryPath);
        if(found==null)return;
        id=found;
        try{Seal(Ticket,found);captured=true;}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    internal static string[] DoubaoSessions(string json,string cwd)
    {
        using var doc=JsonDocument.Parse(json);
        var obj=doc.RootElement;
        if(obj.Flag("is_error")||!obj.TryGetProperty("result",out var result)||!result.TryGetProperty("sessions",out var list)||list.ValueKind!=JsonValueKind.Array)
            throw new UserError("无法核对豆包会话列表");
        return list.EnumerateArray().Where(s=>string.Equals(Path.TrimEndingDirectorySeparator(s.Str("cwd").Replace('/','\\')),
            Path.TrimEndingDirectorySeparator(cwd),StringComparison.OrdinalIgnoreCase))
            .Select(s=>s.Str("session_id")).Select(s=>Regex.IsMatch(s,@"\A[0-9]{15,22}\z")?s:throw new UserError("豆包会话编号无效"))
            .Distinct().ToArray();
    }
    static async Task<Result> Invoke(string exe,string[] args,CancellationToken ct)
    {
        var result=await Clients.Run(exe,args,null,Path.GetTempPath(),ct);
        if(result.Code!=0)throw new UserError("客户端未能清理本次会话");
        return result;
    }
    async Task CleanDoubao(string exe,bool requireMatch,CancellationToken ct)
    {
        async Task<string[]> Lookup()=>DoubaoSessions((await Invoke(exe,["--list","--limit","100","--json"],ct)).Output,DirectoryPath);
        var found=await Lookup();
        if(requireMatch&&found.Length==0)
        {
            await Task.Delay(650,ct);
            found=await Lookup();
            if(found.Length==0)throw new UserError("无法核对豆包临时会话");
        }
        foreach(var session in found)await Invoke(exe,["delete",session,"--yes"],ct);
        if(found.Length>0&&(await Lookup()).Length>0)throw new UserError("豆包仍有待清理会话");
    }
    async Task CleanAgy(string exe,bool requireMatch,CancellationToken ct)
    {
        if(id==null&&File.Exists(Ticket))id=ReadSeal(Ticket);
        if(id==null&&!requireMatch)return;
        if(!Guid.TryParseExact(id,"D",out var key)||key==Guid.Empty)throw new UserError("未收到 Antigravity 临时会话编号");
        if(!captured&&!File.Exists(Ticket))Seal(Ticket,key.ToString("D"));
        var res=await Clients.Run(exe,["conversations","clean","--yes",key.ToString("D")],null,Path.GetTempPath(),ct);
        if(res.Code!=0&&!(res.Error+res.Output).Contains("not found",StringComparison.OrdinalIgnoreCase))
            throw new UserError("Antigravity 临时会话清理失败");
    }
    static void ClearContents(string root)
    {
        Plain(root);
        foreach(var dir in Directory.GetDirectories(root))
        {
            Plain(dir);
            ClearContents(dir);
            Directory.Delete(dir,false);
        }
        foreach(var file in Directory.GetFiles(root))
        {
            if(file==Path.Combine(root,".owner")&&Owned(root))continue;
            if(File.GetAttributes(file).HasFlag(FileAttributes.ReparsePoint))throw new IOException();
            File.Delete(file);
        }
    }
    static async Task RemoveEmpty(string path)
    {
        // Some CLI helpers briefly keep the working directory open after exit.
        // Only an empty, app-owned directory is eligible for deferred removal.
        for(int attempt=0;attempt<5;attempt++)
        {
            if(!Directory.Exists(path))return;
            Plain(path);
            if(!Owned(path)||Directory.EnumerateFileSystemEntries(path).Any())throw new IOException();
            try{Directory.Delete(path,false);return;}
            catch(Exception ex)when(ex is IOException or UnauthorizedAccessException)
            {if(attempt<4)await Task.Delay(125<<attempt);}
        }
    }
    public async Task Finish(bool requireMatch)
    {
        try
        {
            CheckRoot();
            Plain(DirectoryPath);
            if(!Directory.EnumerateFileSystemEntries(DirectoryPath).Any())
            {
                await RemoveEmpty(DirectoryPath);
                return;
            }
            if(!Owned(DirectoryPath)||ReadSeal(AuthFile)!="roundtable-turn-1")throw new IOException();
            using var limit=new CancellationTokenSource(TimeSpan.FromSeconds(38));
            if(kind is "agy" or "doubao")
            {
                var exe=Clients.Locate(kind)??throw new IOException();
                if(kind=="agy")await CleanAgy(exe,requireMatch,limit.Token);
                else await CleanDoubao(exe,requireMatch,limit.Token);
            }
            for(var retry=0;;retry++)
            {
                try{ClearContents(DirectoryPath);break;}
                catch(IOException)when(retry<3){await Task.Delay(180*(retry+1));}
            }
            File.Delete(AuthFile);
            await RemoveEmpty(DirectoryPath);
        }
        catch(Exception e)when(e is not OutOfMemoryException)
        {
            throw new UserError("有临时会话尚未清理，已暂停。请检查客户端登录与网络，重新检测时会再清理");
        }
        finally{lock(Gate)Busy.Remove(DirectoryPath);}
    }
    internal static async Task Recover()
    {
        await RecoveryLock.WaitAsync();
        try
        {
            if(!Directory.Exists(Root))return;
            CheckRoot();
            var tasks=new List<Task>();
            foreach(var dir in Directory.GetDirectories(Root))
            {
                if(!Owned(dir))continue;
                lock(Gate){if(!Busy.Add(dir))continue;}
                var kind=Name.Match(Path.GetFileName(dir)).Groups[1].Value;
                tasks.Add(new TurnScope(dir,kind).Finish(false));
            }
            await Task.WhenAll(tasks);
        }
        finally{RecoveryLock.Release();}
    }
}
