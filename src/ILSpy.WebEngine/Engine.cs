using System.Globalization;
using System.IO.Compression;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text;
using System.Text.Json.Nodes;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.CSharp;
using ICSharpCode.Decompiler.CSharp.ProjectDecompiler;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.TypeSystem;
using ICSharpCode.ILSpyX.Metadata;

namespace ILSpyWeb;

/// <summary>Engine state shared by all [JSExport] calls. The WebAssembly runtime is single-threaded.</summary>
public static class Engine
{
    public const string PortVersion = "1.0.0";
    public const string UpstreamVersion = "11.3";
    public const string UpstreamCommit = "fd8145aba2898f53241ee4551a0f557bc4ce6b70";

    static readonly List<AssemblyEntry> entries = new();
    static readonly List<PEFile> referenceFiles = new();
    static int nextId = 1;

    public static readonly BrowserAssemblyResolver Resolver = new();

    public static IReadOnlyList<AssemblyEntry> GetEntriesSnapshot() => entries.ToArray();

    static AssemblyEntry GetEntry(int id)
    {
        var entry = entries.FirstOrDefault(e => e.Id == id);
        if (entry == null)
            throw new InvalidOperationException("Assembly #" + id + " is not loaded.");
        return entry;
    }

    public static string GetAppInfo()
    {
        string engineVersion = "";
        try { engineVersion = typeof(CSharpDecompiler).Assembly.GetName().Version?.ToString() ?? ""; } catch { }
        string ilspyXVersion = "";
        try { ilspyXVersion = typeof(MetadataTableDumper).Assembly.GetName().Version?.ToString() ?? ""; } catch { }
        var info = new JsonObject
        {
            ["name"] = "ILSpy",
            ["version"] = UpstreamVersion,
            ["portVersion"] = PortVersion,
            ["engineVersion"] = engineVersion,
            ["ilspyXVersion"] = ilspyXVersion,
            ["upstreamCommit"] = UpstreamCommit,
            ["runtimeVersion"] = Environment.Version.ToString(),
            ["referenceCount"] = referenceFiles.Count,
            ["loadedAssemblies"] = entries.Count
        };
        return info.ToJsonString();
    }

    // ------------------------------------------------------------------
    // Reference pack
    // ------------------------------------------------------------------

    /// <summary>
    /// Registers reference assemblies from the browser-friendly ILSPREF1 pack format:
    /// magic "ILSPREF1" (8 bytes), int32 count, then for each file:
    /// uint16 nameLength, UTF-8 file name, int32 dataLength, raw PE bytes.
    /// </summary>
    public static string RegisterReferencePack(byte[] pack)
    {
        var result = new JsonObject();
        try
        {
            if (pack == null || pack.Length < 12)
                throw new InvalidDataException("Reference pack is too small.");
            if (Encoding.ASCII.GetString(pack, 0, 8) != "ILSPREF1")
                throw new InvalidDataException("Reference pack has an unknown format.");
            int count = ReadInt32(pack, 8);
            if (count < 0 || count > 20000)
                throw new InvalidDataException("Reference pack has an invalid file count.");
            int pos = 12;
            int added = 0;
            for (int i = 0; i < count; i++)
            {
                if (pos + 2 > pack.Length) throw new InvalidDataException("Reference pack ended unexpectedly.");
                int nameLen = pack[pos] | (pack[pos + 1] << 8);
                pos += 2;
                if (pos + nameLen + 4 > pack.Length) throw new InvalidDataException("Reference pack ended unexpectedly.");
                string name = Encoding.UTF8.GetString(pack, pos, nameLen);
                pos += nameLen;
                int dataLen = ReadInt32(pack, pos);
                pos += 4;
                if (dataLen < 0 || pos + dataLen > pack.Length) throw new InvalidDataException("Reference pack ended unexpectedly.");
                var data = new byte[dataLen];
                Buffer.BlockCopy(pack, pos, data, 0, dataLen);
                pos += dataLen;
                try
                {
                    var pe = new PEFile(name, new MemoryStream(data, writable: false), PEStreamOptions.PrefetchEntireImage);
                    Resolver.Add(pe);
                    referenceFiles.Add(pe);
                    added++;
                }
                catch
                {
                    // Ignore a single unreadable reference file; the rest of the pack is still useful.
                }
            }
            result["ok"] = true;
            result["count"] = added;
            result["referenceCount"] = referenceFiles.Count;
        }
        catch (Exception ex)
        {
            result["ok"] = false;
            result["error"] = ex.Message;
        }
        return result.ToJsonString();
    }

    static int ReadInt32(byte[] data, int offset)
        => data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24);

    // ------------------------------------------------------------------
    // Assemblies
    // ------------------------------------------------------------------

    public static string LoadAssembly(string fileName, byte[] bytes)
    {
        var result = new JsonObject();
        string step = "start";
        try
        {
            if (bytes == null || bytes.Length == 0)
                throw new InvalidDataException("The file is empty.");
            string safeName = Path.GetFileName(string.IsNullOrWhiteSpace(fileName) ? "assembly.dll" : fileName);
            if (string.IsNullOrEmpty(safeName))
                safeName = "assembly.dll";

            step = "pefile";
            PEFile pe;
            try
            {
                pe = new PEFile(safeName, new MemoryStream(bytes, writable: false), PEStreamOptions.PrefetchEntireImage);
            }
            catch (Exception ex)
            {
                throw new InvalidDataException("This file is not a valid .NET PE assembly (" + ex.Message + "). Only managed .dll, .exe, .winmd and .netmodule files are supported.", ex);
            }

            // Accessing Metadata throws for native PE files without CLI metadata.
            step = "metadata";
            try
            {
                if (pe.CorHeader == null)
                    throw new BadImageFormatException("The PE file has no CLI header.");
                _ = pe.Metadata.TypeDefinitions.Count;
            }
            catch (Exception ex)
            {
                throw new InvalidDataException("This file does not contain managed .NET metadata (" + ex.Message + ").", ex);
            }

            step = "entry";
            var entry = new AssemblyEntry
            {
                Id = nextId++,
                FileName = safeName,
                DisplayName = Path.GetFileNameWithoutExtension(safeName),
                Bytes = bytes,
                File = pe
            };

            try
            {
                entry.Architecture = PeHelpers.GetPlatformDisplayName(pe);
                entry.RuntimeDisplay = PeHelpers.GetRuntimeDisplayName(pe);
                var (epToken, epName) = PeHelpers.GetEntryPoint(pe);
                entry.EntryPointToken = epToken;
                entry.EntryPointDisplay = epName;

                if (pe.Metadata.IsAssembly)
                {
                    var asmName = pe.Metadata.GetString(pe.Metadata.GetAssemblyDefinition().Name);
                    if (!string.IsNullOrEmpty(asmName))
                        entry.DisplayName = asmName;
                }
            }
            catch { }

            step = "typesystem";
            try
            {
                entry.TypeSystem = new DecompilerTypeSystem(pe, Resolver, new DecompilerSettings());
            }
            catch
            {
                entry.TypeSystem = null;
            }

            step = "populate";
            InfoBuilder.PopulateTypes(entry);
            step = "info";
            entry.InfoJson = InfoBuilder.BuildAssemblyInfo(entry);
            step = "register";

            entries.Add(entry);
            Resolver.Add(pe);

            result["ok"] = true;
            result["assembly"] = entry.InfoJson;
        }
        catch (Exception ex)
        {
            result["ok"] = false;
            result["error"] = ex.Message;
            result["step"] = step;
            result["stack"] = ex.ToString();
        }
        return result.ToJsonString();
    }

    public static string RemoveAssembly(int id)
    {
        var entry = entries.FirstOrDefault(e => e.Id == id);
        if (entry == null)
        {
            return new JsonObject { ["ok"] = false, ["error"] = "Assembly #" + id + " is not loaded." }.ToJsonString();
        }
        entries.Remove(entry);
        Resolver.Remove(entry.File);
        return new JsonObject { ["ok"] = true, ["id"] = id }.ToJsonString();
    }

    public static string ClearAssemblies()
    {
        foreach (var entry in entries.ToList())
            Resolver.Remove(entry.File);
        entries.Clear();
        return new JsonObject { ["ok"] = true }.ToJsonString();
    }

    public static string GetTypeMembers(int id, int token)
    {
        try
        {
            var entry = GetEntry(id);
            return InfoBuilder.BuildTypeMembersJson(entry, token);
        }
        catch (Exception ex)
        {
            return new JsonObject { ["error"] = ex.Message }.ToJsonString();
        }
    }

    // ------------------------------------------------------------------
    // Decompilation and search
    // ------------------------------------------------------------------

    public static string Decompile(int id, string kind, string key, string language, string optionsJson)
    {
        var entry = GetEntry(id);
        var settings = SettingsFactory.Create(optionsJson);
        return DecompilerService.Decompile(entry, kind ?? "assembly", key ?? "", language ?? "CSharp", settings);
    }

    public static string Search(string query, string mode, string assemblyIds, string optionsJson)
        => SearchService.Search(query, mode, assemblyIds, optionsJson);

    // ------------------------------------------------------------------
    // Metadata
    // ------------------------------------------------------------------

    public static string GetMetadata(int id)
    {
        try
        {
            return MetadataBrowser.GetMetadata(GetEntry(id));
        }
        catch (Exception ex)
        {
            return new JsonObject { ["ok"] = false, ["error"] = ex.Message }.ToJsonString();
        }
    }

    public static string DumpMetadataTable(int id, string tableName)
    {
        try
        {
            return MetadataBrowser.DumpMetadataTable(GetEntry(id), tableName);
        }
        catch (Exception ex)
        {
            return new JsonObject { ["error"] = ex.Message }.ToJsonString();
        }
    }

    // ------------------------------------------------------------------
    // Resources
    // ------------------------------------------------------------------

    public static string GetResourceText(int id, int token)
    {
        try
        {
            return MetadataBrowser.GetResourceText(GetEntry(id), token);
        }
        catch (Exception ex)
        {
            return "// " + ex.GetType().Name + ": " + ex.Message;
        }
    }

    public static byte[] ExtractResource(int id, int token)
    {
        var entry = GetEntry(id);
        if (MetadataBrowser.TryGetResource(entry, token, out _, out var bytes, out var error) && bytes != null)
            return bytes;
        throw new InvalidOperationException(error ?? "Resource could not be extracted.");
    }

    // ------------------------------------------------------------------
    // Export as C# project (.csproj + .cs files zipped)
    // ------------------------------------------------------------------

    public static byte[] ExportProject(int id, string optionsJson)
    {
        var entry = GetEntry(id);
        var settings = SettingsFactory.Create(optionsJson);
        string tempRoot = "/tmp/ilspy-export-" + Guid.NewGuid().ToString("N");
        string target = tempRoot + "/" + SanitizePathPart(entry.DisplayName);
        Directory.CreateDirectory(target);
        try
        {
            var decompiler = new WholeProjectDecompiler(
                settings,
                Resolver,
                projectWriter: null,
                assemblyReferenceClassifier: new WebAssemblyReferenceClassifier(),
                debugInfoProvider: null);
            decompiler.MaxDegreeOfParallelism = 1;
            decompiler.DecompileProject(entry.File, target);

            if (decompiler.Errors.Count > 0)
            {
                var sb = new StringBuilder();
                sb.AppendLine("ILSpy Web export: decompilation errors");
                sb.AppendLine("=====================================");
                sb.AppendLine();
                foreach (var error in decompiler.Errors)
                    sb.AppendLine(error.ToString());
                File.WriteAllText(Path.Combine(target, "decompilation-errors.txt"), sb.ToString());
            }

            using var zipStream = new MemoryStream();
            using (var archive = new ZipArchive(zipStream, ZipArchiveMode.Create, leaveOpen: true))
            {
                foreach (var file in Directory.EnumerateFiles(target, "*", SearchOption.AllDirectories))
                {
                    string rel = Path.GetRelativePath(target, file).Replace('\\', '/');
                    var zipEntry = archive.CreateEntry(rel, CompressionLevel.Optimal);
                    using var es = zipEntry.Open();
                    using var fs = File.OpenRead(file);
                    fs.CopyTo(es);
                }
            }
            return zipStream.ToArray();
        }
        finally
        {
            try { Directory.Delete(tempRoot, recursive: true); } catch { }
        }
    }

    static string SanitizePathPart(string name)
    {
        var sb = new StringBuilder();
        foreach (char c in name)
        {
            if (char.IsLetterOrDigit(c) || c == '.' || c == '-' || c == '_')
                sb.Append(c);
            else
                sb.Append('_');
        }
        var result = sb.ToString().Trim('.', '_', '-');
        return string.IsNullOrEmpty(result) ? "Project" : result;
    }
}
