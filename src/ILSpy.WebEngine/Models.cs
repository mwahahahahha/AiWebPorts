using System.Text.Json.Nodes;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.TypeSystem;

namespace ILSpyWeb;

public sealed class TypeInfo
{
    public int Token { get; init; }
    public int Rid { get; init; }
    public string Name { get; init; } = "";
    public string Label { get; init; } = "";
    public string FullName { get; init; } = "";
    public string Namespace { get; init; } = "";
    public string Kind { get; init; } = "class";
    public string Access { get; init; } = "internal";
    public bool IsStatic { get; init; }
    public bool IsAbstract { get; init; }
    public bool IsSealed { get; init; }
    public bool IsNested { get; init; }
    public int DeclaringToken { get; init; }
    public int GenericParameterCount { get; init; }
    public List<string> Overlays { get; init; } = new();
    public ITypeDefinition? Def { get; init; }
}

public sealed class MemberInfo
{
    public int Token { get; init; }
    public int Rid { get; init; }
    public string Kind { get; init; } = "method";
    public string Name { get; init; } = "";
    public string Label { get; init; } = "";
    public string Access { get; init; } = "private";
    public bool IsStatic { get; init; }
    public bool IsAbstract { get; init; }
    public bool IsVirtual { get; init; }
    public bool IsOverride { get; init; }
    public bool IsConst { get; init; }
    public bool IsReadOnly { get; init; }
    public bool IsExtension { get; init; }
    public bool IsOperator { get; init; }
    public bool IsConstructor { get; init; }
    public int DeclaringToken { get; init; }
    public string Icon { get; init; } = "Method";
    public List<string> Overlays { get; init; } = new();
}

/// <summary>Lightweight entry for the engine-side member index used by Search.</summary>
public sealed class SearchMember
{
    public AssemblyEntry Entry { get; init; } = null!;
    public TypeInfo Type { get; init; } = null!;
    public string Kind { get; init; } = "";
    public string Name { get; init; } = "";
    public int Token { get; init; }
    public IEntity Entity { get; init; } = null!;
}

public sealed class AssemblyEntry
{
    public int Id { get; init; }
    public string FileName { get; init; } = "";
    public string DisplayName { get; set; } = "";
    public byte[] Bytes { get; init; } = Array.Empty<byte>();
    public PEFile File { get; init; } = null!;
    public DecompilerTypeSystem? TypeSystem { get; set; }
    public Dictionary<int, ITypeDefinition> DefsByToken { get; } = new();
    public Dictionary<int, TypeInfo> TypesByToken { get; } = new();
    public List<TypeInfo> TypeList { get; } = new();
    public Dictionary<int, List<MemberInfo>> MembersCache { get; } = new();
    public List<SearchMember>? MemberIndex { get; set; }
    public string? EntryPointDisplay { get; set; }
    public int EntryPointToken { get; set; }
    public string Architecture { get; set; } = "";
    public string RuntimeDisplay { get; set; } = "";
    public JsonObject? InfoJson { get; set; }
}
