#if UPDATE_PROOF
// This entry point exists only in a separate, lower-version integration-test build.
// Everything, including the copied installer, stays beside the disposable test exe.
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
namespace Roundtable;

internal static class UpdateProof
{
    static string Root(string target)=>Path.GetDirectoryName(target)!;
    internal static string Home(string target)=>Path.Combine(Root(target),"ProofData");
    internal static bool SimulateFailure(string target)=>File.Exists(Path.Combine(Root(target),"refuse-boot.test"));
    internal static void Finish(string target,string status)=>File.WriteAllText(Path.Combine(Home(target),"receipt.txt"),status);
    sealed class Local(string file,string version):HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
        {
            var url=request.RequestUri!;
            if(url.Host=="api.github.com"){
                using var input=File.OpenRead(file);
                var offer=new UpdateOffer(version,"测试",input.Length,Convert.ToHexString(SHA256.HashData(input)));
                var body=JsonSerializer.Serialize(new{draft=false,prerelease=false,tag_name="v"+version,assets=new[]{
                    new{name=UpdateOffer.Name,state="uploaded",size=offer.Size,digest="sha256:"+offer.Digest,browser_download_url=offer.Url}}});
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent(body)});
            }
            return Task.FromResult(url.Host=="github.com"
                ?new HttpResponseMessage(HttpStatusCode.OK){Content=new StreamContent(File.OpenRead(file))}
                :new HttpResponseMessage(HttpStatusCode.NotFound));
        }
    }
    public static async Task<int> Run(string[] args)
    {
        var target=Environment.ProcessPath!;
        var folder=Tools.Folder(Home(target));
        var result=Path.Combine(folder,"receipt.txt");
        if(File.Exists(result))return 11;
        void Log(string line)=>File.AppendAllText(Path.Combine(folder,"progress.txt"),line+"\n");
        try{
            using var ct=new CancellationTokenSource(TimeSpan.FromMinutes(12));
            using var client=args is [_, "local",var label]?new HttpClient(new Local(Path.Combine(Root(target),"candidate.zip"),label)):null;
            if(client==null&&args is not [_, "github"])throw new Exception("mode");
            var feed=new ReleaseFeed(client);
            var app=new AppUpdate(folder,feed);
            long checkpoint=-1;
            void Report(DownloadReport report){
                var step=report.Received/(4*1024*1024);
                if(report.Phase=="receiving"&&step==checkpoint)return;
                checkpoint=step;
                Log(report.Phase+" "+report.Source+" "+report.Received+"/"+report.Total);
            }
            Log("bootstrap "+AppUpdate.Current);
            var check=await app.Run("updateCheck",Report,ct.Token);
            Log("source "+feed.Channel);
            if(check.Offer==null||check.Error!="")throw new Exception("no release "+check.Error);
            Log("target "+check.Offer.Version+" "+check.Offer.Digest);
            if(check.Phase!="ready"){
                var download=await app.Run("updateDownload",Report,ct.Token);
                if(download.Phase!="ready")throw new Exception(download.Phase+" "+download.Error);
            }
            var install=await app.Run("updateInstall",Report,ct.Token);
            Log(install.Phase+" "+install.Error);
            if(install.Phase!="installing")throw new Exception("installation not armed");
            return 0;
        }catch(Exception e){
            Log(e.GetType().Name+" "+e.Message);
            Finish(target,"blocked");
            return 12;
        }
    }
}
#endif
