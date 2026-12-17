using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using ICSharpCode.Decompiler.Metadata;

namespace ILSpyWeb;

/// <summary>Formatting helpers for PE headers, adapted from ILSpy's Language helper (MIT).</summary>
public static class PeHelpers
{
    static readonly IReadOnlyDictionary<Machine, string> osMachineLookup = new Dictionary<Machine, string>
    {
        { (Machine)0x4644, "MacOS" },
        { (Machine)0x7b79, "Linux" },
        { (Machine)0xadc4, "FreeBSD" },
        { (Machine)0x1993, "NetBSD" },
        { (Machine)0x1992, "Sun" },
    };

    public static string GetPlatformDisplayName(PEFile module)
    {
        var headers = module.Reader.PEHeaders;
        var architecture = headers.CoffHeader.Machine;
        var characteristics = headers.CoffHeader.Characteristics;
        var corHeader = headers.CorHeader;
        var corflags = corHeader?.Flags ?? 0;

        var modifier = string.Empty;
        if (!Enum.IsDefined(architecture))
        {
            foreach (var (osEnum, osText) in osMachineLookup)
            {
                var candidate = architecture ^ osEnum;
                if (Enum.IsDefined(candidate))
                {
                    modifier = osText + " ";
                    architecture = candidate;
                    break;
                }
            }
        }

        switch (architecture)
        {
            case Machine.I386:
                if ((corflags & CorFlags.Prefers32Bit) != 0)
                    return modifier + "AnyCPU (32-bit preferred)";
                if ((corflags & CorFlags.Requires32Bit) != 0)
                    return modifier + "x86";
                if ((corflags & CorFlags.ILOnly) == 0 && (characteristics & Characteristics.Bit32Machine) != 0)
                    return modifier + "x86";
                return modifier + "AnyCPU (64-bit preferred)";
            case Machine.Amd64:
                return modifier + "x64";
            case Machine.IA64:
                return modifier + "Itanium";
            case Machine.Arm:
                return modifier + "ARM";
            case Machine.Arm64:
                return modifier + "ARM64";
            default:
                return modifier + architecture.ToString();
        }
    }

    public static string GetRuntimeDisplayName(MetadataFile module)
    {
        try
        {
            return module.Metadata.MetadataVersion;
        }
        catch
        {
            return "";
        }
    }

    public static string GetMachineLabel(Machine machine)
    {
        return machine switch
        {
            Machine.I386 => "x86 / AnyCPU",
            Machine.Amd64 => "x64",
            Machine.Arm => "ARM",
            Machine.Arm64 => "ARM64",
            Machine.IA64 => "Itanium",
            _ => machine.ToString()
        };
    }

    public static (int token, string? display) GetEntryPoint(PEFile module)
    {
        try
        {
            if (module.CorHeader == null)
                return (0, null);
            int token = module.CorHeader.EntryPointTokenOrRelativeVirtualAddress;
            if ((token >> 24) != 0x06)
                return (0, null);
            var handle = MetadataTokens.MethodDefinitionHandle(token & 0x00FFFFFF);
            if (handle.IsNil)
                return (0, null);
            var md = module.Metadata.GetMethodDefinition(handle);
            var td = module.Metadata.GetTypeDefinition(md.GetDeclaringType());
            var ns = module.Metadata.GetString(td.Namespace);
            var typeName = MetadataName(module.Metadata.GetString(td.Name));
            var name = module.Metadata.GetString(md.Name);
            var typeDisplay = string.IsNullOrEmpty(ns) ? typeName : ns + "." + typeName;
            return (token, typeDisplay + "." + name);
        }
        catch
        {
            return (0, null);
        }
    }

    /// <summary>Strips the CLR generic arity suffix (`Foo`1 -> Foo).</summary>
    public static string MetadataName(string name)
    {
        int tick = name.LastIndexOf('`');
        if (tick > 0 && tick < name.Length - 1 && int.TryParse(name.AsSpan(tick + 1), out _))
            return name.Substring(0, tick);
        return name;
    }
}
