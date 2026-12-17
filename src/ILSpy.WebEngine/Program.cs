using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using ILSpyWeb;

[assembly: SupportedOSPlatform("browser")]

/// <summary>
/// JavaScript-callable entry points. The web UI calls these functions through the
/// .NET WebAssembly JS interop bridge (see wwwroot/js/engine.js).
/// </summary>
public static partial class Program
{
    public static void Main()
    {
        // The application is driven entirely through [JSExport] calls.
    }

    [JSExport]
    public static string GetAppInfo() => Engine.GetAppInfo();

    [JSExport]
    public static string RegisterReferencePack(byte[] pack) => Engine.RegisterReferencePack(pack);

    [JSExport]
    public static string LoadAssembly(string fileName, byte[] bytes) => Engine.LoadAssembly(fileName, bytes);

    [JSExport]
    public static string RemoveAssembly(int id) => Engine.RemoveAssembly(id);

    [JSExport]
    public static string ClearAssemblies() => Engine.ClearAssemblies();

    [JSExport]
    public static string GetTypeMembers(int id, int token) => Engine.GetTypeMembers(id, token);

    [JSExport]
    public static string Decompile(int id, string kind, string key, string language, string optionsJson)
        => Engine.Decompile(id, kind, key, language, optionsJson);

    [JSExport]
    public static string Search(string query, string mode, string assemblyIds, string optionsJson)
        => Engine.Search(query, mode, assemblyIds, optionsJson);

    [JSExport]
    public static string GetMetadata(int id) => Engine.GetMetadata(id);

    [JSExport]
    public static string DumpMetadataTable(int id, string tableName) => Engine.DumpMetadataTable(id, tableName);

    [JSExport]
    public static string GetResourceText(int id, int token) => Engine.GetResourceText(id, token);

    [JSExport]
    public static byte[] ExtractResource(int id, int token) => Engine.ExtractResource(id, token);

    [JSExport]
    public static byte[] ExportProject(int id, string optionsJson) => Engine.ExportProject(id, optionsJson);
}
