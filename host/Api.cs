using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
namespace Roundtable;

internal sealed class Api(Store store)
{
    static readonly HttpClient Client = new(new HttpClientHandler
    {
        AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.All
    }) {Timeout = Timeout.InfiniteTimeSpan, MaxResponseContentBufferSize=16*1024*1024};

    public static string Address(string value)
    {
        if(!Uri.TryCreate(value.Trim(), UriKind.Absolute, out var url) ||
           (url.Scheme!="https" && !(url.Scheme=="http" && url.IsLoopback)) ||
           !string.IsNullOrEmpty(url.UserInfo+url.Fragment+url.Query) || url.HostNameType == UriHostNameType.Unknown)
            throw new UserError("地址需使用 HTTPS 或本机 HTTP，不含密码、查询参数或片段");
        return url.AbsoluteUri.TrimEnd('/');
    }
    internal static string Endpoint(string address, string kind, bool listing=false)
    {
        var root=Regex.Replace(Address(address),@"/(chat/completions|responses|messages|models)$","",RegexOptions.IgnoreCase);
        if(listing) return root+"/models";
        return root+(kind switch {"responses"=>"/responses","anthropic"=>"/messages",_=>"/chat/completions"});
    }
    static double? Number(JsonElement cfg,string key,double min,double max)
    {
        if(!cfg.TryGetProperty(key,out var x)||x.ValueKind==JsonValueKind.Null)return null;
        if(x.ValueKind!=JsonValueKind.Number||!x.TryGetDouble(out var n)||!double.IsFinite(n)||n<min||n>max)
            throw new UserError(key+" 的参数超出范围");
        return n;
    }
    internal static JsonObject Body(JsonElement cfg,string prompt)
    {
        var model=cfg.Str("model").Trim();
        if(model.Length==0||model.Length>200)throw new UserError("请填写模型 ID");
        var kind=cfg.Str("kind");
        var effort=cfg.Str("effort");
        var body=new JsonObject{["model"]=model,["stream"]=cfg.Flag("stream")};
        var limit=Number(cfg,"maxTokens",1,262144);
        if(kind=="responses")
        {
            body["input"]=prompt;
            body["store"]=false;
            if(limit!=null)body["max_output_tokens"]=(int)limit;
            if(effort!="")body["reasoning"]=new JsonObject{["effort"]=effort};
        }
        else
        {
            body["messages"]=new JsonArray(new JsonObject{["role"]="user",["content"]=prompt});
            if(kind=="anthropic")
            {
                body["max_tokens"]=(int)(limit??4096);
                if(effort!="" && effort!="off")
                {
                    body["thinking"]=new JsonObject{["type"]="adaptive"};
                    body["output_config"]=new JsonObject{["effort"]=effort};
                }
                if(effort=="off")body["thinking"]=new JsonObject{["type"]="disabled"};
            }
            else
            {
                if(limit!=null)body[cfg.Flag("completionTokens")?"max_completion_tokens":"max_tokens"]=(int)limit;
                if(effort!="") {
                    if(effort=="off")body["thinking"]=new JsonObject{["type"]="disabled"};
                    else body["reasoning_effort"]=effort;
                }
                if(Number(cfg,"frequency",-2,2) is double f)body["frequency_penalty"]=f;
                if(Number(cfg,"presence",-2,2) is double p)body["presence_penalty"]=p;
                if(Number(cfg,"seed",0,int.MaxValue) is double s)body["seed"]=(int)s;
            }
        }
        if(Number(cfg,"temperature",0,2) is double temp)body["temperature"]=temp;
        if(Number(cfg,"topP",0,1) is double top)body["top_p"]=top;
        if(cfg.Str("extra").Trim() is {Length:>0} extra)
        {
            if(extra.Length>12000) throw new UserError("自定义参数过长");
            JsonObject obj;
            try { obj=JsonNode.Parse(extra) as JsonObject ?? throw new JsonException(); }
            catch(JsonException) { throw new UserError("附加参数需为 JSON 对象"); }
            foreach(var kv in obj)
            {
                if(Regex.IsMatch(kv.Key,@"^(model|stream|input|messages|tools?|tool_choice|store|instructions|conversation|previous_response_id|session_id|background|api[_-]?key|authorization|headers|password|token|secret)$",RegexOptions.IgnoreCase))
                    throw new UserError("附加参数不能覆盖 "+kv.Key);
                body[kv.Key]=kv.Value?.DeepClone();
            }
        }
        return body;
    }
    HttpRequestMessage Request(JsonElement cfg, bool listing, string? prompt=null)
    {
        var kind=cfg.Str("kind");
        if(kind is not ("chat" or "responses" or "anthropic"))throw new UserError("请选择有效的 API 协议");
        var addr=Address(cfg.Str("base"));
        var req = new HttpRequestMessage(listing?HttpMethod.Get:HttpMethod.Post,Endpoint(addr,kind,listing));
        var key=store.Key(cfg.Str("id"),addr);
        if(kind=="anthropic")
        {
            req.Headers.Add("anthropic-version","2023-06-01");
            if(key!="")req.Headers.Add("x-api-key",key);
        }
        else if(key!="") req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",key);
        if(!listing) req.Content=new StringContent(Body(cfg,prompt!).ToJsonString(),Encoding.UTF8,"application/json");
        return req;
    }
    static void Check(HttpResponseMessage response)
    {
        if(response.IsSuccessStatusCode) return;
        int code=(int)response.StatusCode;
        var message=code switch {
            400 or 422 => "请求参数不兼容，检查推理档位、采样参数和模型名称",
            401 or 403 => "密钥无效或模型权限不足",
            402 => "账户余额不足",
            404 => "找不到接口或模型，请检查地址和模型 ID",
            429 => "请求过于频繁或额度不足",
            >=300 and <400 => "为保护密钥，不跟随重定向，请填最终地址",
            >=500 => "服务暂时不可用",
            _ => "请求未成功"
        };
        throw new UserError("HTTP "+code+" · "+message);
    }
    public async Task<ModelInfo[]> Models(JsonElement cfg,CancellationToken ct)
    {
        using var req=Request(cfg,true);
        using var res=await Client.SendAsync(req,ct);
        Check(res);
        var j=JsonNode.Parse(await res.Content.ReadAsStringAsync(ct));
        var rows=j?["data"] as JsonArray ?? j?["models"] as JsonArray ?? throw new UserError("接口没有返回模型列表，请手填 ID");
        return rows.Select(row=>(row?["id"]??row?["name"])?.ToString()??"").Where(id=>id.Length>0)
            .Distinct().Order().Take(3000).Select(id=>new ModelInfo(id,id,[])).ToArray();
    }
    static string TextBlocks(JsonNode? node)
    {
        if(node is JsonValue)return node.ToString();
        if(node is not JsonArray parts)return "";
        var text=new StringBuilder();
        foreach(var p in parts)
        {
            var type=p?["type"]?.ToString();
            if(type is "text" or "output_text" or "text_delta") text.Append(p?["text"]?.ToString());
            if(type=="message")text.Append(TextBlocks(p?["content"]));
        }
        return text.ToString();
    }
    internal static string Extract(JsonNode obj)
    {
        if(obj is not JsonObject)throw new UserError("服务端响应不是有效对象");
        var stop=obj["stop_reason"]?.ToString()??(obj["delta"] is JsonObject patch?patch["stop_reason"]?.ToString():null);
        if(stop is "max_tokens" or "model_context_window_exceeded" || obj["status"]?.ToString()=="incomplete")
            throw new UserError("回复被截断，请提高输出上限或缩短上下文");
        if(stop=="tool_use")throw new UserError("模型请求调用工具，已停止");
        if(obj["status"]?.ToString() is "failed" or "cancelled")throw new UserError("服务端未完成本次请求");
        if(obj["error"]!=null||obj["type"]?.ToString() is "error" or "response.failed")
            throw new UserError("模型服务返回错误，本轮未重试");
        if(obj["choices"] is JsonArray {Count:>0} choices)
        {
            var first=choices[0]!;
            if(first["finish_reason"]?.ToString()=="length")throw new UserError("回复超过输出上限，请提高最大输出或缩短任务");
            if(first["finish_reason"]?.ToString() is "tool_calls" or "function_call" or "content_filter")
                throw new UserError("模型未完成文字回复，已停止");
            return TextBlocks(first["message"]?["content"]??first["delta"]?["content"]??first["text"]);
        }
        return obj["type"]?.ToString() switch
        {
            "response.output_text.delta" => obj["delta"]?.ToString()??"",
            "content_block_delta" when obj["delta"]?["type"]?.ToString()=="text_delta" => obj["delta"]?["text"]?.ToString()??"",
            "response.incomplete" => throw new UserError("回复被服务端截断"),
            _=>TextBlocks(obj["output_text"]??obj["output"]??obj["content"])
        };
    }
    public async Task<string> Ask(JsonElement cfg,string prompt,Action<string> chunk,CancellationToken ct)
    {
        using var req=Request(cfg,false,prompt);
        using var res=await Client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct);
        Check(res);
        var result=new StringBuilder();
        if(res.Content.Headers.ContentType?.MediaType=="text/event-stream")
        {
            await using var stream=await res.Content.ReadAsStreamAsync(ct);
            using var reader=new StreamReader(stream);
            var evt=new StringBuilder();
            bool complete=false;
            while(!complete)
            {
                string? line=await reader.ReadLineAsync(ct);
                if(line==null && evt.Length==0)break;
                if(line?.StartsWith("data:")==true)evt.AppendLine(line[5..].TrimStart());
                if(evt.Length>2_000_000)throw new UserError("单次事件超出范围");
                if(!string.IsNullOrEmpty(line)||evt.Length==0)continue;
                var data=evt.ToString().Trim();evt.Clear();
                if(data=="[DONE]"){complete=true;break;}
                var obj=JsonNode.Parse(data) ?? throw new UserError("服务端流式响应为空");
                var delta=Extract(obj);
                if(obj["type"]?.ToString()=="response.completed" && obj["response"] is JsonObject final)
                {
                    var finalText=Extract(final);
                    if(result.Length==0)delta=finalText;
                }
                if(delta!=""){result.Append(delta);chunk(delta);}
                if(result.Length>2_000_000)throw new UserError("单条回复过长");
                complete=obj["type"]?.ToString() is "message_stop" or "response.completed" ||
                    (obj["choices"] is JsonArray {Count:>0} c && c[0]?["finish_reason"]!=null);
            }
            if(!complete)throw new UserError("流式连接提前断开，未采纳不完整的回答");
        }
        else
        {
            await res.Content.LoadIntoBufferAsync(16*1024*1024).WaitAsync(ct);
            result.Append(Extract(JsonNode.Parse(await res.Content.ReadAsStringAsync(ct))!));
        }
        return result.ToString().Trim() is {Length:>0} s ? s : throw new UserError("服务没有返回文本，请确认响应协议");
    }
}
