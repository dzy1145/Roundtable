using System.Net;
using System.Net.Sockets;
namespace Roundtable;

internal static class Checks
{
    static int count;
    static void Assert(bool ok,string label)
    {
        if(!ok) throw new InvalidOperationException(label);
        count++;Console.WriteLine("PASS "+label);
    }
    static async Task Reject(Func<Task> action,string label)
    {
        try {await action();}catch(UserError){Assert(true,label);return;}
        throw new InvalidOperationException(label);
    }
    static JsonElement Json(object data)=> JsonSerializer.SerializeToElement(data,Tools.Json);
    static JsonNode Node(object data)=>JsonSerializer.SerializeToNode(data,Tools.Json)!;
    public static async Task<int> Run()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(70));
        var ct=timeout.Token;
        string folder=Tools.Folder(Path.Combine(Path.GetTempPath(),"Roundtable-tests-"+Tools.Nonce()));
        try
        {
            var store=new Store(Path.Combine(folder,"TestStore"));
            store.Save("room-one",Json(new{text="中文消息"})); store.Save("room-one",Json(new{text="新消息"}));
            Assert(Json(store.Load("room-one")!).Str("text")=="新消息","atomic save");
            File.WriteAllText(Path.Combine(store.Root,"Data","room-one.json"),"{",Tools.Utf8);
            Assert(Json(store.Load("room-one")!).Str("text")=="中文消息","read backup after interrupted write");
            store.Save("room-one",Json(new{text="恢复"}));
            Assert(Json(store.Load("room-one")!).Str("text")=="恢复","recover record");
            store.Trash("room-one");
            Assert(store.Load("room-one")==null&&Directory.GetFiles(Path.Combine(store.Root,"Archive")).Length>0,"local archive");
            var api=new Api(store);
            const string origin="https://example.invalid/v1";
            store.SetKey("demo",origin,"roundtable-test-value");
            Assert(store.Key("demo",origin)=="roundtable-test-value","Windows DPAPI roundtrip");
            await Reject(()=>Task.FromResult(store.Key("demo","https://other.invalid")),"endpoint binding");
            await Reject(()=>Task.FromResult(Api.Address("http://example.com")),"reject plaintext external API");
            Assert(Api.Endpoint(origin+"/responses","responses",true)==origin+"/models","listing URL");
            var request=Api.Body(Json(new{kind="responses",effort="high",model="example",temperature=.2,maxTokens=1024}),"测试");
            Assert(request["reasoning"]?["effort"]?.ToString()=="high"&&request["input"]?.ToString()=="测试","responses parameters");
            Assert(Api.Extract(JsonNode.Parse("""{"output":[{"type":"reasoning","text":"private"},{"type":"message","content":[{"type":"output_text","text":"ok"}]}]}""")!)=="ok","extract answers only");
            Assert(Api.Extract(JsonNode.Parse("""{"content":[{"type":"thinking","text":"discard"},{"type":"text","text":"a"}]}""")!)=="a","messages protocol");
            await Reject(()=>Task.FromResult(Api.Extract(Node(new{type="message_delta",delta=new{stop_reason="max_tokens"}}))),"truncated Messages");
            await Reject(()=>Task.FromResult(Api.Extract(Node(new{status="incomplete",output_text="partial"}))),"truncated Responses");
            await Reject(()=>Task.FromResult(Api.Extract(Node(new{choices=new[]{new{finish_reason="length"}}}))),"truncated Chat");
            await Reject(()=>Task.FromResult(Api.Body(Json(new{kind="chat",model="local",extra="""{"previous_response_id":"other"}"""}),"测试")),"disallow shared remote session");
            var chat=Api.Body(Json(new{kind="chat",model="local",effort="low",frequency=.2,presence=.3,seed=17,maxTokens=101,topP=.91,completionTokens=true,extra="""{"top_k":17}"""}),"演示");
            Assert(chat["max_completion_tokens"]?.ToString()=="101"&&chat["top_k"]?.ToString()=="17"&&chat["seed"]?.ToString()=="17"&&chat["reasoning_effort"]?.ToString()=="low","Chat parameters");
            var claude=Api.Body(Json(new{kind="anthropic",model="local",effort="high",maxTokens=1234}),"演示");
            Assert(claude["thinking"]?["type"]?.ToString()=="adaptive"&&claude["output_config"]?["effort"]?.ToString()=="high"&&claude["max_tokens"]?.ToString()=="1234","Messages parameters");
            var agy=Clients.AgResponse("""{"event":"init","init":{"model":"gemini-4-neon-high"}}"""+"\n"+"""{"event":"result","result":{"status":"SUCCESS","response":"ok"}}""","gemini-4-neon-high");
            Assert(agy=="ok","Antigravity response");
            Assert(Clients.DshPatch("deepseek-flash","low","account").Contains("deepseek-account"),"DSH route");
            string streamed="";
            await LocalServer(async addr=>await api.Ask(Json(new{id="test",@base=addr,model="local",kind="chat",stream=true}),"test",s=>streamed+=s,ct),ct);
            Assert(streamed=="你好","UTF-8 streaming delta");
            async Task Exchange(string kind,string events,string mime="text/event-stream")
            {
                string received="";
                await LocalServer(async addr=>await api.Ask(Json(new{id="test",@base=addr,model="local",kind,stream=true}),"test",s=>received+=s,ct),ct,
                    kind=="anthropic"?"messages":kind,events,mime);
                if(mime=="text/event-stream")Assert(received=="你好",kind+" text-only stream");
            }
            await Exchange("responses","data: {\"type\":\"response.output_text.delta\",\"delta\":\"你好\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"output_text\":\"你好\"}}\n\n");
            await Exchange("responses","data: {\"type\":\"response.completed\",\"response\":{\"output_text\":\"你好\"}}\n\n");
            await Exchange("anthropic","data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"private\"}}\n\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"你好\"}}\n\ndata: {\"type\":\"message_stop\"}\n\n");
            await Exchange("anthropic","{\"content\":[{\"type\":\"text\",\"text\":\"你好\"}]}","application/json");
            await Reject(()=>Exchange("responses","data: {\"type\":\"response.output_text.delta\",\"delta\":\"partial\"}\n\n"),"drop incomplete SSE");
            Console.WriteLine(count+" checks passed");
            return 0;
        }
        catch(Exception ex){Console.Error.WriteLine(ex.ToString());return 1;}
        finally
        {
            // The only removable tree is the random directory constructed above.
            if(Path.GetDirectoryName(folder)==Path.TrimEndingDirectorySeparator(Path.GetTempPath()) &&
               Regex.IsMatch(Path.GetFileName(folder),@"^Roundtable-tests-[0-9a-f]{32}$"))
                try {Directory.Delete(folder,true);}catch(IOException){}
        }
    }
    internal static async Task LocalServer(Func<string,Task<string>> send,CancellationToken ct,string endpoint="chat/completions",string? payload=null,string mime="text/event-stream")
    {
        using var server=new TcpListener(IPAddress.Loopback,0);
        server.Start();
        var addr="http://127.0.0.1:"+((IPEndPoint)server.LocalEndpoint).Port+"/v1";
        var done=Task.Run(async()=>
        {
            using var client=await server.AcceptTcpClientAsync(ct);
            using var net=client.GetStream();
            using var reader=new StreamReader(net,Encoding.UTF8,leaveOpen:true);
            var line=await reader.ReadLineAsync(ct);
            Assert(line?.StartsWith("POST /v1/"+endpoint+" ")==true,"HTTP target");
            int length=0;
            while(await reader.ReadLineAsync(ct) is {Length:>0} hdr)
                if(hdr.StartsWith("Content-Length:",StringComparison.OrdinalIgnoreCase))length=int.Parse(hdr.Split(':')[1]);
            var body=new char[length];await reader.ReadBlockAsync(body,ct);
            Assert(JsonNode.Parse(new string(body))?["model"]?.ToString()=="local","HTTP request");
            var text=payload??"data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\n\ndata: [DONE]\n\n";
            await net.WriteAsync(Encoding.UTF8.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: "+mime+"\r\nConnection: close\r\n\r\n"+text),ct);
        },ct);
        var answer=await send(addr);
        await done;
        Assert(answer=="你好","UTF-8 "+endpoint);
    }
}
