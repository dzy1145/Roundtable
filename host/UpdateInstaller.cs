using System.Reflection.PortableExecutable;
using System.Security.Cryptography;

namespace Roundtable;

internal static class UpdateInstaller
{
    const string Busy=@"Local\Roundtable-Update-Running";
    const string Prefix=@"Local\Roundtable-Update-";
    static string CurrentPath=>Environment.ProcessPath??throw new UserError("找不到同桌程序");
    static string Staged(string target,string token)=>Path.Combine(Path.GetDirectoryName(target)!,".roundtable-next-"+token+".exe");
    static string Backup(string target,string token)=>Path.Combine(Path.GetDirectoryName(target)!,".roundtable-previous-"+token+".exe");
    static string Worker(string cache,string token)=>Path.Combine(cache,"worker-"+token+".exe");
    static bool Token(string s)=>Regex.IsMatch(s,@"\A[a-f0-9]{32}\z");
    static string Hash(string path)
    {
        AppUpdate.Regular(path);
        using var data=File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(data));
    }
    internal static void CheckProgram(string path,Version version)
    {
        AppUpdate.Regular(path);
        var info=FileVersionInfo.GetVersionInfo(path);
        if(info.ProductName!="同桌 · Roundtable"||info.OriginalFilename!="Roundtable.dll"||
           new Version(info.FileMajorPart,info.FileMinorPart,info.FileBuildPart)!=version||info.FilePrivatePart!=0)
            throw new InvalidDataException("unexpected product version");
        using var file=File.OpenRead(path);
        using var pe=new PEReader(file);
        if(pe.PEHeaders.CoffHeader.Machine!=Machine.Amd64||
           pe.PEHeaders.PEHeader?.Subsystem!=Subsystem.WindowsGui)throw new InvalidDataException("wrong platform");
    }
    static Process Start(string path,params string[] args)
    {
        var start=new ProcessStartInfo(path){WorkingDirectory=Path.GetDirectoryName(path)!,UseShellExecute=false,
            CreateNoWindow=true,WindowStyle=args[0] is "--after-update" or "--update-failed"
                ?ProcessWindowStyle.Normal:ProcessWindowStyle.Hidden};
        foreach(var arg in args)start.ArgumentList.Add(arg);
        return Process.Start(start)??throw new UserError("无法启动更新程序");
    }
    internal static bool InProgress()
    {
        if(!EventWaitHandle.TryOpenExisting(Busy,out var handle))return false;
        handle.Dispose();return true;
    }
    static EventWaitHandle Create(string token,string phase)
    {
        var evt=new EventWaitHandle(false,EventResetMode.ManualReset,Prefix+token+phase,out var created);
        if(created)return evt;
        evt.Dispose();
        throw new UserError("另一次更新正在进行");
    }
    internal static EventWaitHandle Open(string token,string phase)
    {
        if(!Token(token)||!EventWaitHandle.TryOpenExisting(Prefix+token+phase,out var evt))
            throw new UserError("本次更新已结束");
        return evt;
    }
    static bool Wait(EventWaitHandle evt,Process child,int seconds,CancellationToken ct=default)
    {
        var timer=Stopwatch.StartNew();
        while(timer.Elapsed.TotalSeconds<seconds){
            ct.ThrowIfCancellationRequested();
            if(evt.WaitOne(100))return true;
            if(child.HasExited)return evt.WaitOne(0);
        }
        return false;
    }

    // The installed application is a single executable. Only its own directory
    // is used for the candidate and the short-lived rollback file.
    internal static async Task Arm(string cache,string zip,UpdateOffer offer,CancellationToken ct)
    {
        var target=CurrentPath;
        var version=ReleaseFeed.ReadVersion(offer.Version);
        if(version<=AppUpdate.Installed)throw new UserError("只能安装更高版本");
        if(!target.EndsWith(".exe",StringComparison.OrdinalIgnoreCase)||
            File.GetAttributes(target).HasFlag(FileAttributes.ReadOnly))throw new UserError("同桌程序为只读，无法安装");
        try{CheckProgram(target,AppUpdate.Installed);}
        catch(InvalidDataException){throw new UserError("请从正式单文件版本安装更新");}
        var token=Tools.Nonce();
        var next=Staged(target,token);
        var worker=Worker(cache,token);
        var handedOff=false;
        using var armed=Create(token,"armed");
        using var proceed=Create(token,"go");
        try{
            VerifiedBinary binary;
            await using(var archive=File.OpenRead(zip))
            await using(var output=new FileStream(next,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,true)){
                binary=await ReleaseFeed.Validate(archive,offer,output,ct);
                output.Flush(true);
            }
            CheckProgram(next,version);
            File.Copy(target,worker,false);
            if(Hash(worker)!=Hash(target))throw new UserError("更新助手校验失败");
            using var helper=Start(worker,"--apply-update",Environment.ProcessId.ToString(),token,offer.Version,binary.Hash);
            if(!Wait(armed,helper,25,ct))throw new UserError("更新助手未能启动，原版本已保留");
            ct.ThrowIfCancellationRequested();
            proceed.Set();
            handedOff=true;
        }
        finally{
            if(!handedOff){AppUpdate.Remove(next);AppUpdate.Remove(worker);}
        }
    }

    static void Replace(string from,string target,string? backup)
    {
        for(int n=0;;n++){
            try{File.Replace(from,target,backup,true);return;}
            catch(IOException)when(n<25&&File.Exists(from)&&File.Exists(target)){Thread.Sleep(160);}
            catch(UnauthorizedAccessException)when(n<25&&File.Exists(from)&&File.Exists(target)){Thread.Sleep(160);}
        }
    }

    static bool StartCandidate(string target,string token)
    {
        using var ready=Create(token,"ready");
        using var accept=Create(token,"accept");
#if UPDATE_PROOF
        using var child=Start(target,"--smoke-update",token);
#else
        using var child=Start(target,"--after-update",token);
#endif
        if(Wait(ready,child,55)){
#if UPDATE_PROOF
            if(UpdateProof.SimulateFailure(target)){
                child.WaitForExit(13000);
                return false;
            }
#endif
            accept.Set();
#if UPDATE_PROOF
            return child.WaitForExit(15000)&&child.ExitCode==0;
#else
            return true;
#endif
        }
        // This is our own hidden, unacknowledged boot test. No interactive
        // window or model request is permitted until "accept" has been set.
        if(!child.WaitForExit(1500)){child.Kill();child.WaitForExit(5000);}
        return false;
    }

    // No command line path is accepted. The live parent must be an identical
    // copy, covering the staged executable and the destination by construction.
    internal static int Apply(string parentId,string token,string label,string expected)
    {
        try{
            if(!Token(token)||!int.TryParse(parentId,out var pid)||pid<=0||pid==Environment.ProcessId||
               !Regex.IsMatch(expected,@"\A[0-9A-F]{64}\z"))return 2;
            var version=ReleaseFeed.ReadVersion(label);
            if(version<=AppUpdate.Installed)return 2;
            using var parent=Process.GetProcessById(pid);
            var target=parent.MainModule?.FileName??throw new UserError("原程序已退出");
#if UPDATE_PROOF
            var cache=Path.Combine(UpdateProof.Home(target),"Updates");
            var lockName=Busy+token;
#else
            var cache=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Roundtable","Updates");
            const string lockName=Busy;
#endif
            if(!string.Equals(CurrentPath,Worker(cache,token),StringComparison.OrdinalIgnoreCase))return 2;
            using var guard=new EventWaitHandle(false,EventResetMode.ManualReset,lockName,out var created);
            if(!created)return 2;
            using var armed=Open(token,"armed");
            using var proceed=Open(token,"go");
            var next=Staged(target,token);
            var backup=Backup(target,token);
            var previous=Hash(CurrentPath);
            if(previous!=Hash(target)||Hash(next)!=expected||File.Exists(backup))return 2;
            CheckProgram(target,AppUpdate.Installed);
            CheckProgram(next,version);
            armed.Set();
            if(!proceed.WaitOne(30000)||!parent.WaitForExit(45000))return 3;
            return Swap(target,token,previous,expected);
        }catch{return 2;}
    }

    static int Swap(string target,string token,string previous,string expected)
    {
        var backup=Backup(target,token);
        var next=Staged(target,token);
        try{
            if(Hash(target)!=previous||Hash(next)!=expected)throw new InvalidDataException();
            Replace(next,target,backup);
            if(Hash(target)==expected&&StartCandidate(target,token)){
                AppUpdate.Remove(backup);
#if UPDATE_PROOF
                UpdateProof.Finish(target,"installed");
#endif
                return 0;
            }
        }catch(Exception){ /* Recover even when startup or replacement itself failed. */ }
        finally{AppUpdate.Remove(next);}
        try{
            if(File.Exists(backup)&&Hash(backup)==previous){
                if(!File.Exists(target))File.Move(backup,target);
                else if(Hash(target)==expected)Replace(backup,target,null);
            }
            if(Hash(target)!=previous)throw new IOException();
#if UPDATE_PROOF
            using var restored=Start(target,"--smoke");
            if(!restored.WaitForExit(45000)||restored.ExitCode!=0)throw new IOException();
            UpdateProof.Finish(target,"restored");
#else
            using var original=Start(target,"--update-failed");
#endif
            return 4;
        }catch{
#if UPDATE_PROOF
            UpdateProof.Finish(target,"failed");
#else
            System.Windows.MessageBox.Show("安装失败。旧版程序保留在\n"+backup,"同桌",System.Windows.MessageBoxButton.OK,System.Windows.MessageBoxImage.Error);
#endif
            return 5;
        }
    }
}
