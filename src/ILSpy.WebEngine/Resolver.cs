using System.Diagnostics.CodeAnalysis;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.CSharp.ProjectDecompiler;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.TypeSystem;

namespace ILSpyWeb;

/// <summary>
/// Resolves assembly references from the in-browser reference pack and loaded assemblies.
/// No file system or network access is used.
/// </summary>
public sealed class BrowserAssemblyResolver : IAssemblyResolver
{
    readonly Dictionary<string, MetadataFile> byName = new(StringComparer.OrdinalIgnoreCase);

    public int Count => byName.Count;

    public void Add(MetadataFile file)
    {
        if (!string.IsNullOrEmpty(file.Name))
            byName[file.Name] = file;
        var fileName = Path.GetFileName(file.FileName);
        if (!string.IsNullOrEmpty(fileName))
        {
            byName[fileName] = file;
            var withoutExtension = Path.GetFileNameWithoutExtension(fileName);
            if (!string.IsNullOrEmpty(withoutExtension))
                byName[withoutExtension] = file;
        }
    }

    public void Remove(MetadataFile file)
    {
        var keys = byName.Where(kv => ReferenceEquals(kv.Value, file)).Select(kv => kv.Key).ToList();
        foreach (var key in keys)
            byName.Remove(key);
    }

    public void Clear() => byName.Clear();

    public MetadataFile? Resolve(IAssemblyReference reference)
    {
        if (byName.TryGetValue(reference.Name, out var file))
            return file;
        // Fall back to a version-tolerant lookup for facade assemblies (System.Runtime etc.).
        var simpleName = reference.Name;
        foreach (var kv in byName)
        {
            if (string.Equals(kv.Key, simpleName, StringComparison.OrdinalIgnoreCase))
                return kv.Value;
        }
        return null;
    }

    public Task<MetadataFile?> ResolveAsync(IAssemblyReference reference)
        => Task.FromResult(Resolve(reference));

    public MetadataFile? ResolveModule(MetadataFile mainModule, string moduleName)
    {
        if (string.Equals(mainModule.FileName, moduleName, StringComparison.OrdinalIgnoreCase))
            return mainModule;
        if (byName.TryGetValue(moduleName, out var file))
            return file;
        return null;
    }

    public Task<MetadataFile?> ResolveModuleAsync(MetadataFile mainModule, string moduleName)
        => Task.FromResult(ResolveModule(mainModule, moduleName));

    public IDisposable? BeginSnapshot() => null;
}

/// <summary>
/// Framework references come from the bundled reference pack, so exported projects omit
/// HintPaths that would point at files that do not exist on the user's machine.
/// </summary>
public sealed class WebAssemblyReferenceClassifier : AssemblyReferenceClassifier
{
    public override bool IsGacAssembly(IAssemblyReference reference) => true;

    public override bool IsSharedAssembly(IAssemblyReference reference, [NotNullWhen(true)] out string? runtimePack)
    {
        runtimePack = null;
        return false;
    }
}
