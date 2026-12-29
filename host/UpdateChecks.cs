using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;

namespace Roundtable;

internal static partial class Checks
{
    sealed class FakeFeed(Func<HttpRequestMessage,HttpResponseMessage> respond):HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(respond(request));
        }
    }
    static byte[] Bundle(string? extra=null,bool bad=false)
    {
        var bin=new byte[ReleaseFeed.MinLength];
        using var buffer=new MemoryStream();
        using(var archive=new ZipArchive(buffer,ZipArchiveMode.Create,true)){
            using(var exe=archive.CreateEntry("同桌.exe",CompressionLevel.NoCompression).Open())exe.Write(bin);
            using(var text=archive.CreateEntry("SHA256SUMS.txt").Open())
                text.Write(Tools.Utf8.GetBytes((bad?new string('f',64):Tools.Digest(bin))+"  同桌.exe\n"));
            if(extra!=null)archive.CreateEntry(extra);
        }
        return buffer.ToArray();
    }
    static async Task UpdateChecks(string folder,CancellationToken ct)
    {
        const string label="65000.2.12";
        var zip=Bundle();
        UpdateOffer Offer(byte[] bytes)=>new(label,"更新记录",bytes.Length,Tools.Digest(bytes).ToLowerInvariant());
        var offer=Offer(zip);
        JsonElement Metadata(string? tag=null,string? hash=null,string? url=null,bool draft=false,bool prerelease=false)
            =>Json(new{tag_name=tag??"v"+label,draft,prerelease,body=offer.Notes,assets=new[]{
                new{name=UpdateOffer.Name,state="uploaded",size=offer.Size,digest=hash??"sha256:"+offer.Digest,browser_download_url=url??offer.Url}}});
        var current=AppUpdate.Installed;
        Assert(ReleaseFeed.Parse(Metadata(),current)==offer,"fixed repository, release and asset metadata");
        Assert(ReleaseFeed.Parse(Metadata(),new Version(label))==null&&ReleaseFeed.Parse(Metadata(),new Version(65000,3,0))==null&&
            ReleaseFeed.ReadVersion("1.10.0")>ReleaseFeed.ReadVersion("1.9.9"),"numeric version ordering, no downgrade");
        foreach(var json in new[]{Metadata("v1.2.3-rc1"),Metadata("v01.2.3"),Metadata("v2.0/../"),Metadata(hash:""),
            Metadata(draft:true),Metadata(prerelease:true),Metadata(url:offer.Url+".exe")})
            await Reject(()=>Task.FromResult(ReleaseFeed.Parse(json,current)),"reject incompatible release metadata");
        Assert(!ReleaseFeed.Allowed(new("http://github.com/x"))&&!ReleaseFeed.Allowed(new("https://github.com.example.invalid/x"))&&
            !ReleaseFeed.Allowed(new("https://example.org@github.com/x"))&&!ReleaseFeed.Allowed(new("https://github.com:5000/x"))&&
            ReleaseFeed.Allowed(new("https://release-assets.githubusercontent.com/path")),"HTTPS redirect allowlist");

        async Task Invalid(byte[] bytes,UpdateOffer info,string what){
            try{await ReleaseFeed.Validate(new MemoryStream(bytes),info,null,ct);}
            catch(InvalidDataException){Assert(true,what);return;}
            throw new InvalidOperationException(what);
        }
        await Invalid(zip,offer with{Digest=new string('0',64)},"reject wrong official SHA-256");
        await Invalid(zip,offer with{Size=zip.Length-2},"reject incomplete download");
        foreach(var bytes in new[]{Bundle("../同桌.exe"),Bundle("同桌.exe"),Bundle(bad:true)})
            await Invalid(bytes,Offer(bytes),"reject unsafe, duplicate or changed executable");
        using var staging=new MemoryStream();
        var verified=await ReleaseFeed.Validate(new MemoryStream(zip),offer,staging,ct);
        Assert(verified.Bytes==ReleaseFeed.MinLength&&verified.Hash==Tools.Digest(staging.ToArray()),"extract only verified executable");

        var urls=new List<string>();
        bool corrupt=false,withdrawn=false,redirect=false,ignoreRange=false;
        long? resumed=null;
        var client=new FakeFeed(req=>{
            var uri=req.RequestUri!;
            if(req.Headers.Authorization!=null||req.Headers.Contains("Cookie"))throw new Exception("credential on update request");
            if(uri.IdnHost=="api.github.com")return new HttpResponseMessage(HttpStatusCode.OK){
                Content=new StringContent(Metadata(withdrawn?"v0.0.1":null).GetRawText())};
            if(uri.IdnHost is not ("ghfast.top" or "github.com"))return new HttpResponseMessage(HttpStatusCode.NotFound);
            if(redirect)return new HttpResponseMessage(HttpStatusCode.Found){Headers={Location=new Uri("https://example.invalid/")}};
            var range=req.Headers.Range?.Ranges.Single();
            var probe=range?.To==1023;
            var from=ignoreRange&&!probe?0:(int)(range?.From??0);
            var to=(int)(range?.To??zip.Length-1);
            var body=zip;
            if(!probe){
                urls.Add(uri.IdnHost);resumed=range?.From;
                if(corrupt&&uri.IdnHost=="ghfast.top"){body=(byte[])zip.Clone();body[^1]^=1;}
            }
            var content=new ByteArrayContent(body,from,to-from+1);
            if(range==null||ignoreRange&&!probe)return new HttpResponseMessage(HttpStatusCode.OK){Content=content};
            content.Headers.ContentRange=new ContentRangeHeaderValue(from,to,zip.Length);
            return new HttpResponseMessage(HttpStatusCode.PartialContent){Content=content};
        });
        using var http=new HttpClient(client);
        var feed=new ReleaseFeed(http);
        var manager=new AppUpdate(folder,feed);
        Task<UpdateStatus> Run(string method)=>manager.Run(method,_=>{},ct);
        Assert((await Run("updateCheck")).Phase=="available","check only, no background download");
        var cache=Path.Combine(folder,"Updates");
        var file=Path.Combine(cache,"v"+label+"-"+offer.Digest);
        File.WriteAllBytes(file+".part",zip[..85000]);
        Assert((await Run("updateCheck")).Received==85000,"reopen paused transfer");
        var paused=await manager.Run("updateDownload",p=>{if(p.Phase=="receiving")manager.Pause();},ct);
        Assert(paused.Phase=="paused"&&paused.Error==""&&paused.Received==85000,"pause without losing bytes");
        Assert((await Run("updateDownload")).Phase=="ready"&&resumed==85000&&urls.Last()=="ghfast.top","HTTP range continuation");
        Assert((await Run("updateCheck")).Phase=="ready","recheck downloaded archive");
        using(var output=File.OpenWrite(file+".zip"))output.WriteByte(7);
        Assert((await Run("updateCheck")).Phase=="available"&&!File.Exists(file+".zip"),"discard changed cache");
        urls.Clear();corrupt=true;
        Assert((await Run("updateDownload")).Phase=="ready"&&urls.SequenceEqual(["ghfast.top","github.com"]),
            "discard corrupt mirror and fall back to GitHub");
        withdrawn=true;
        Assert((await Run("updateInstall")).Phase=="idle"&&!File.Exists(file+".zip"),"withdrawn release blocked before restart");
        withdrawn=false;corrupt=false;ignoreRange=true;
        await Run("updateCheck");
        File.WriteAllBytes(file+".part",zip[..320]);
        Assert((await Run("updateDownload")).Phase=="ready"&&resumed==320,"restart when Range ignored");
        Assert((await Run("updateDiscard")).Phase=="available"&&!File.Exists(file+".zip"),"remove pending package");
        redirect=true;
        Assert((await Run("updateDownload")).Error.Contains("不受信任"),"block unsafe redirect before making next request");
        Assert((await Run("updateInstall")).Phase!="installing","install requires fully verified package");
        var alternate="https://github.com/dzy1145/Roundtable/releases/download/v"+label+"/Roundtable-update.json";
        var destination=alternate;
        var version=label;
        var bounce=false;
        using var offline=new HttpClient(new FakeFeed(req=>{
            if(req.RequestUri!.Host=="api.github.com")return new HttpResponseMessage(HttpStatusCode.Forbidden);
            if(req.RequestUri.AbsolutePath.Contains("latest/download/"))
                return new HttpResponseMessage(HttpStatusCode.Found){Headers={Location=new Uri(destination)}};
            if(req.RequestUri.AbsoluteUri!=alternate)throw new InvalidOperationException("metadata left official repository");
            if(bounce)return new HttpResponseMessage(HttpStatusCode.Found){Headers={Location=new Uri("https://ghfast.top/manifest")}};
            var body=Json(new{version,name=UpdateOffer.Name,size=offer.Size,sha256=offer.Digest,notes=offer.Notes});
            return new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent(body.GetRawText())};
        }));
        var fallback=new ReleaseFeed(offline);
        Assert(await fallback.Latest(current,ct)==offer&&fallback.Channel=="GitHub Releases","REST quota fallback to exact release asset");
        Assert(await fallback.Latest(new Version(label),ct)==null,"fallback never downgrades or reinstalls");
        destination=alternate.Replace("dzy1145","different-owner");
        await Reject(()=>fallback.Latest(current,ct),"reject unrelated owner in fallback");
        destination=alternate;version="2.0.0";
        await Reject(()=>fallback.Latest(current,ct),"reject version mismatch in fallback");
        version=label;bounce=true;
        await Reject(()=>fallback.Latest(current,ct),"never load release metadata from mirrors");
    }
}
