using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;

namespace Roundtable;

internal sealed record UpdateOffer(string Version,string Notes,long Size,string Digest)
{
    public const string Name="Roundtable-win-x64.zip";
    public string Url=>"https://github.com/dzy1145/Roundtable/releases/download/v"+Version+"/"+Name;
}
internal sealed record DownloadReport(string Phase,long Received,long Total,string Source);
internal sealed record VerifiedBinary(string Hash,long Bytes);

// Release metadata is trusted only over the fixed GitHub endpoints. A mirror
// supplies bytes, never the advertised version, pathname, hash, or launch command.
internal sealed class ReleaseFeed
{
    const string Endpoint="https://api.github.com/repos/dzy1145/Roundtable/releases/latest";
    const string Manifest="https://github.com/dzy1145/Roundtable/releases/latest/download/Roundtable-update.json";
    internal string Channel {get;private set;}="";
    internal const long MiB=1024*1024, MinLength=10*MiB,MaxLength=256*MiB;
    static readonly string[] Mirrors=["ghfast.top","gh-proxy.com","ghproxy.net"];
    static readonly HttpClient Web=new(new SocketsHttpHandler{
        AllowAutoRedirect=false,UseCookies=false,ConnectTimeout=TimeSpan.FromSeconds(8),
        AutomaticDecompression=DecompressionMethods.None,PooledConnectionLifetime=TimeSpan.FromMinutes(5)
    }){Timeout=Timeout.InfiniteTimeSpan};
    readonly HttpClient http;
    internal ReleaseFeed(HttpClient? client=null){http=client??Web;}
    internal static Version ReadVersion(string label)
    {
        if(!Regex.IsMatch(label,@"\A(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\z")||
           !Version.TryParse(label,out var v)||Math.Max(Math.Max(v.Major,v.Minor),v.Build)>65534)
            throw new UserError("无法识别发布版本");
        return v;
    }
    internal static UpdateOffer? Parse(JsonElement json,Version installed)
    {
        if(json.ValueKind!=JsonValueKind.Object||!json.TryGetProperty("draft",out var draft)||
           !json.TryGetProperty("prerelease",out var beta))throw new UserError("版本信息不完整");
        if(draft.ValueKind!=JsonValueKind.False||beta.ValueKind!=JsonValueKind.False)
            throw new UserError("未找到正式发布版本");
        var tag=json.Str("tag_name");
        if(!tag.StartsWith('v'))throw new UserError("无法识别发布版本");
        var version=ReadVersion(tag[1..]);
        if(version<=installed)return null;
        if(!json.TryGetProperty("assets",out var assets)||assets.ValueKind!=JsonValueKind.Array)
            throw new UserError("该版本尚未提供 Windows 下载包");
        var packages=assets.EnumerateArray().Where(x=>x.Str("name")==UpdateOffer.Name).ToArray();
        if(packages.Length!=1||packages[0].Str("state")!="uploaded")
            throw new UserError("正式安装包尚未就绪，请稍后重试");
        var file=packages[0];
        var result=Offer(version,file,file.Str("digest"),json.Str("body"));
        if(!string.Equals(result.Url,file.Str("browser_download_url"),StringComparison.Ordinal))
            throw new UserError("更新来源与官方仓库不符");
        return result;
    }
    static UpdateOffer Offer(Version version,JsonElement file,string hash,string body)
    {
        if(!Regex.IsMatch(hash,@"\Asha256:[a-fA-F0-9]{64}\z")||
            !file.TryGetProperty("size",out var len)||len.ValueKind!=JsonValueKind.Number||
            !len.TryGetInt64(out var size)||size<MinLength||size>MaxLength)
            throw new UserError("官方发布包缺少有效校验信息");
        var notes=body.Replace("\r","").Trim();
        return new(version.ToString(3),notes.Length>8000?notes[..8000]:notes,size,hash[7..].ToLowerInvariant());
    }

    static HttpRequestMessage Request(Uri url)
    {
        var req=new HttpRequestMessage(HttpMethod.Get,url);
        req.Headers.UserAgent.ParseAdd("Roundtable-Desktop/"+AppUpdate.Current);
        req.Headers.AcceptEncoding.ParseAdd("identity");
        return req;
    }
    internal async Task<UpdateOffer?> Latest(Version installed,CancellationToken ct)
    {
        using var limit=CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(9));
        Channel="GitHub API";
        try{return await FromApi(installed,limit.Token);}
        catch(Exception ex)when(!ct.IsCancellationRequested&&ex is HttpRequestException or OperationCanceledException or IOException){
            // A public network can exhaust GitHub's anonymous REST quota. The
            // fixed latest asset is a second first-party source, never a proxy.
            Channel="GitHub Releases";
            return await FromManifest(installed,ct);
        }
    }
    async Task<UpdateOffer?> FromApi(Version installed,CancellationToken ct)
    {
        using var request=Request(new Uri(Endpoint));
        request.Headers.Accept.ParseAdd("application/vnd.github+json");
        request.Headers.Add("X-GitHub-Api-Version","2022-11-28");
        request.Headers.CacheControl=new(){NoCache=true};
        using var res=await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,ct);
        if(res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests or HttpStatusCode.RequestTimeout||(int)res.StatusCode>=500)
            throw new HttpRequestException("GitHub API unavailable");
        if(!res.IsSuccessStatusCode)throw new UserError("暂时无法获取最新版本");
        return Parse(await ReadMetadata(res,ct),installed);
    }
    async Task<UpdateOffer?> FromManifest(Version installed,CancellationToken ct)
    {
        using var request=Request(new Uri(Manifest));
        request.Headers.CacheControl=new(){NoCache=true};
        using var redirect=await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,ct);
        if((int)redirect.StatusCode is not (301 or 302 or 303 or 307 or 308)||redirect.Headers.Location is not {} location)
            throw new UserError("GitHub 暂时无法提供正式版本，请稍后重试");
        var url=new Uri(request.RequestUri!,location);
        var match=Regex.Match(url.AbsolutePath,@"\A/dzy1145/Roundtable/releases/download/v([0-9.]+)/Roundtable-update\.json\z");
        if(!Allowed(url)||url.IdnHost!="github.com"||url.Query!=""||!match.Success)
            throw new UserError("正式版清单地址不匹配");
        var version=ReadVersion(match.Groups[1].Value);
        if(version<=installed)return null;
        using var response=await Open(url,0,false,ct,true);
        if(response.StatusCode!=HttpStatusCode.OK)throw new UserError("正式版清单暂不可用");
        var file=await ReadMetadata(response,ct);
        if(file.Str("version")!=version.ToString(3)||file.Str("name")!=UpdateOffer.Name)
            throw new UserError("正式版清单与发布标签不符");
        return Offer(version,file,"sha256:"+file.Str("sha256"),file.Str("notes"));
    }
    static async Task<JsonElement> ReadMetadata(HttpResponseMessage res,CancellationToken ct)
    {
        if(res.Content.Headers.ContentLength>1024*1024)throw new UserError("版本信息异常");
        await using var body=await res.Content.ReadAsStreamAsync(ct);
        using var copy=new MemoryStream();
        var buf=new byte[16384];
        while(await body.ReadAsync(buf,ct) is var n&&n>0)
        {
            if(copy.Length+n>1024*1024)throw new UserError("版本信息异常");
            copy.Write(buf,0,n);
        }
        using var doc=JsonDocument.Parse(copy.ToArray());
        return doc.RootElement.Clone();
    }
    internal static bool Allowed(Uri address)=>address.IsAbsoluteUri&&address.Scheme=="https"&&address.IsDefaultPort&&
        address.UserInfo==""&&address.Fragment==""&&
        (Mirrors.Contains(address.IdnHost,StringComparer.OrdinalIgnoreCase)||
         address.IdnHost is "github.com" or "release-assets.githubusercontent.com" or "objects.githubusercontent.com" or "github-releases.githubusercontent.com");

    async Task<HttpResponseMessage> Open(Uri url,long start,bool probe,CancellationToken ct,bool officialOnly=false)
    {
        for(int hop=0;hop<=5;hop++)
        {
            if(!Allowed(url)||officialOnly&&Mirrors.Contains(url.IdnHost))throw new UserError("下载地址不受信任");
            using var request=Request(url);
            if(officialOnly)request.Headers.CacheControl=new(){NoCache=true};
            if(probe||start!=0)request.Headers.Range=new RangeHeaderValue(start,probe?1023:null);
            var response=await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,ct);
            if((int)response.StatusCode is 301 or 302 or 303 or 307 or 308)
            {
                using(response)
                {
                    var next=response.Headers.Location??throw new UserError("下载重定向无效");
                    url=next.IsAbsoluteUri?next:new Uri(url,next);
                }
                continue;
            }
            return response;
        }
        throw new UserError("下载重定向次数过多");
    }
    async Task<(Uri Url,long Time)?> Probe(UpdateOffer offer,string domain,CancellationToken ct)
    {
        var url=new Uri("https://"+domain+"/"+offer.Url);
        using var limit=CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(5));
        try{
            var timer=Stopwatch.StartNew();
            using var response=await Open(url,0,true,limit.Token);
            var range=response.Content.Headers.ContentRange;
            if(response.StatusCode!=HttpStatusCode.PartialContent||range?.From!=0||range.To!=1023||range.Length!=offer.Size)return null;
            await using var stream=await response.Content.ReadAsStreamAsync(limit.Token);
            var bytes=new byte[1024];
            await stream.ReadExactlyAsync(bytes,limit.Token);
            if(bytes[0]!=0x50||bytes[1]!=0x4B)return null;
            return (url,timer.ElapsedMilliseconds);
        }catch(Exception e)when(e is HttpRequestException or IOException or UserError or OperationCanceledException){return null;}
    }
    internal async Task<Uri[]> Sources(UpdateOffer offer,CancellationToken ct)
    {
        var probes=await Task.WhenAll(Mirrors.Select(s=>Probe(offer,s,ct)));
        ct.ThrowIfCancellationRequested();
        return probes.Where(p=>p.HasValue).OrderBy(p=>p!.Value.Time).Select(p=>p!.Value.Url)
            .Append(new Uri(offer.Url)).ToArray();
    }

    internal async Task Transfer(UpdateOffer offer,Uri url,Stream output,Action<DownloadReport> report,CancellationToken ct)
    {
        var start=output.Length;
        if(start<0||start>offer.Size)throw new UserError("本地下载不完整");
        if(start==offer.Size)return;
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(18));
        using var response=await Open(url,start,false,timeout.Token);
        if(response.StatusCode==HttpStatusCode.OK)start=0; // Server ignored Range.
        else if(response.StatusCode==HttpStatusCode.PartialContent)
        {
            var range=response.Content.Headers.ContentRange;
            if(range?.Unit!="bytes"||range.From!=start||range.To!=offer.Size-1||range.Length!=offer.Size)
                throw new UserError("续传范围与发布包不符");
        }
        else throw new UserError("下载源暂不可用");
        if(response.Content.Headers.ContentLength is long total&&total!=offer.Size-start)
            throw new UserError("下载大小与发布包不符");
        await using var body=await response.Content.ReadAsStreamAsync(timeout.Token);
        if(start==0)output.SetLength(0);
        output.Position=start;
        var label=url.IdnHost=="github.com"?"GitHub":url.IdnHost;
        report(new("receiving",start,offer.Size,label));
        var timer=Stopwatch.StartNew();
        var buf=new byte[81920];
        while(true){
            timeout.CancelAfter(TimeSpan.FromSeconds(22));
            var count=await body.ReadAsync(buf,timeout.Token);
            if(count==0)break;
            if(output.Position+count>offer.Size)throw new UserError("下载内容超过预期大小");
            await output.WriteAsync(buf.AsMemory(0,count),ct);
            if(timer.ElapsedMilliseconds>=120){
                report(new("receiving",output.Position,offer.Size,label));
                timer.Restart();
            }
        }
        await output.FlushAsync(ct);
        if(output.Length!=offer.Size)throw new UserError("下载中断，可继续下载");
    }

    // Extract exactly the portable desktop executable. Never unpack archive paths.
    internal static async Task<VerifiedBinary> Validate(Stream input,UpdateOffer offer,Stream? staging,CancellationToken ct)
    {
        if(input.Length!=offer.Size)throw new InvalidDataException("zip length");
        input.Position=0;
        var zipHash=Convert.ToHexString(await SHA256.HashDataAsync(input,ct));
        if(!zipHash.Equals(offer.Digest,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("zip hash");
        input.Position=0;
        using var zip=new ZipArchive(input,ZipArchiveMode.Read,true);
        if(zip.Entries.Count>40)throw new InvalidDataException("too many entries");
        var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var item in zip.Entries){
            if(!seen.Add(item.FullName)||item.FullName.IndexOfAny(['\\',':','\0'])>=0||
                item.FullName.Split('/').Any(s=>s is "." or ".." or ""))
                throw new InvalidDataException("unsafe entry");
        }
        var file=zip.GetEntry("同桌.exe")??throw new InvalidDataException("missing executable");
        var sums=zip.GetEntry("SHA256SUMS.txt")??throw new InvalidDataException("missing checksums");
        if(file.Length<MinLength||file.Length>MaxLength||sums.Length is <66 or >16384)
            throw new InvalidDataException("invalid file length");
        var raw=new byte[(int)sums.Length];
        await using(var s=sums.Open())await s.ReadExactlyAsync(raw,ct);
        var matches=Regex.Matches(Encoding.UTF8.GetString(raw),@"(?m)^([a-fA-F0-9]{64})  同桌\.exe\r?$");
        if(matches.Count!=1)throw new InvalidDataException("bad checksums");
        using var h=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        await using var source=file.Open();
        var block=new byte[81920];
        long size=0;
        while(true)
        {
            var n=await source.ReadAsync(block,ct);
            if(n==0)break;
            size+=n;
            if(size>file.Length)throw new InvalidDataException("invalid executable length");
            h.AppendData(block,0,n);
            if(staging!=null)await staging.WriteAsync(block.AsMemory(0,n),ct);
        }
        var digest=Convert.ToHexString(h.GetHashAndReset());
        if(size!=file.Length||!digest.Equals(matches[0].Groups[1].Value,StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("invalid executable checksum");
        return new(digest,size);
    }
}
