global using System.IO;
global using System.Text;
global using System.Text.Json;
global using System.Text.Json.Nodes;
global using System.Diagnostics;
global using System.Text.RegularExpressions;

using System.Security.Cryptography;
namespace Roundtable;

internal sealed class UserError(string message) : Exception(message);
internal static class Tools
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static readonly UTF8Encoding Utf8 = new(false, true);
    public static string Str(this JsonElement data, string key, string fallback = "") =>
        data.ValueKind == JsonValueKind.Object && data.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? fallback : fallback;
    public static bool Flag(this JsonElement data, string key) =>
        data.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True;
    public static string Id(string id)
        => Regex.IsMatch(id, @"\A[A-Za-z0-9_-]{1,90}\z") ? id : throw new UserError("记录编号无效");
    public static string Nonce() => Guid.NewGuid().ToString("N");
    public static string Stamp() => DateTime.Now.ToString("yyyyMMdd-HHmmss-ffff");
    public static string Digest(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes));
    public static string Folder(string path) => Directory.CreateDirectory(path).FullName;

    public static void Atomic(string path, byte[] bytes, string? backup = null)
    {
        if (bytes.Length == 0) throw new UserError("拒绝用空内容覆盖文件");
        var tmp = path + "." + Nonce() + ".tmp";
        try
        {
            using (var writer = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                writer.Write(bytes);
                writer.Flush(true);
            }
            if (!File.ReadAllBytes(tmp).AsSpan().SequenceEqual(bytes)) throw new UserError("临时文件校验失败");
            if (File.Exists(path)) File.Replace(tmp, path, backup, true);
            else File.Move(tmp, path);
        }
        finally { if (File.Exists(tmp)) File.Delete(tmp); }
    }
}

// Only the native host sees stored keys. Keys cannot follow a connection to another endpoint.
internal sealed class Store
{
    public readonly string Root;
    readonly string data, vault;
    public Store(string root)
    {
        Root = Tools.Folder(root);
        data = Tools.Folder(Path.Combine(root, "Data"));
        vault = Tools.Folder(Path.Combine(root, "Vault"));
    }
    string Slot(string id) => Path.Combine(data, Tools.Id(id) + ".json");
    public object? Load(string id)
    {
        var file = Slot(id);
        foreach (var candidate in new[] {file, file + ".prev"})
        {
            if (!File.Exists(candidate)) continue;
            try { return JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(candidate)); }
            catch (JsonException) { }
        }
        if (File.Exists(file)) throw new UserError("本地记录损坏，已保留原件");
        return null;
    }
    public void Save(string id, JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) throw new UserError("记录格式无效");
        var bytes = JsonSerializer.SerializeToUtf8Bytes(value, Tools.Json);
        if (bytes.Length > 64 * 1024 * 1024) throw new UserError("该房间超过 64 MB，请先导出归档");
        var target = Slot(id);
        if (File.Exists(target))
        {
            try { using var doc = JsonDocument.Parse(File.ReadAllBytes(target)); }
            catch (JsonException) { File.Move(target, target + ".damaged-" + Tools.Stamp()); }
        }
        Tools.Atomic(target, bytes, target + ".prev");
    }
    public void Trash(string id)
    {
        if (!id.StartsWith("room-")) throw new UserError("只能移除房间");
        var path = Slot(id);
        foreach (var p in new[] {path, path + ".prev"})
            if (File.Exists(p)) File.Move(p, Path.Combine(Tools.Folder(Path.Combine(Root, "Archive")), Path.GetFileName(p) + "." + Tools.Stamp()));
    }
    string KeyFile(string id) => Path.Combine(vault, Tools.Id(id) + ".bin");
    static byte[] Binding(string id, string address) => Tools.Utf8.GetBytes("roundtable-v1\n" + id + "\n" + address);
    public void SetKey(string id, string address, string secret)
    {
        var file = KeyFile(id);
        if (secret.Length == 0) { if (File.Exists(file)) File.Delete(file); return; }
        if (secret.Length > 8192 || secret.Any(char.IsControl)) throw new UserError("密钥格式无效");
        var bytes = Tools.Utf8.GetBytes(secret);
        try { Tools.Atomic(file, ProtectedData.Protect(bytes, Binding(id, address), DataProtectionScope.CurrentUser)); }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    public string Key(string id, string address)
    {
        var file = KeyFile(id);
        if (!File.Exists(file)) return "";
        try
        {
            var bytes = ProtectedData.Unprotect(File.ReadAllBytes(file), Binding(id, address), DataProtectionScope.CurrentUser);
            try { return Tools.Utf8.GetString(bytes); }
            finally { CryptographicOperations.ZeroMemory(bytes); }
        }
        catch (CryptographicException) { throw new UserError("接口地址或 Windows 账户已改变，请重新填写密钥"); }
    }
}
