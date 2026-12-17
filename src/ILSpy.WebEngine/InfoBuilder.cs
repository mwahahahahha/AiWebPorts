using System.Collections.Immutable;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Text.Json.Nodes;
using ICSharpCode.Decompiler.CSharp.OutputVisitor;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.TypeSystem;
using ConversionFlags = ICSharpCode.Decompiler.Output.ConversionFlags;

namespace ILSpyWeb;

/// <summary>
/// Builds the JSON model consumed by the browser's assembly tree. Labels use ILSpy's own
/// CSharpAmbience and icon choices so the tree matches the desktop application.
/// </summary>
public static class InfoBuilder
{
    // Same flags as ILSpy's CSharpLanguage.CreateAmbience / EntityToString.
    static readonly CSharpAmbience TypeAmbience = new()
    {
        ConversionFlags = ConversionFlags.ShowTypeParameterList | ConversionFlags.PlaceReturnTypeAfterParameterList
    };

    static readonly CSharpAmbience MemberAmbience = new()
    {
        ConversionFlags = ConversionFlags.ShowTypeParameterList
            | ConversionFlags.PlaceReturnTypeAfterParameterList
            | ConversionFlags.ShowReturnType
            | ConversionFlags.ShowParameterList
            | ConversionFlags.ShowParameterModifiers
    };

    static readonly CSharpAmbience FullNameAmbience = new()
    {
        ConversionFlags = ConversionFlags.ShowTypeParameterList
            | ConversionFlags.PlaceReturnTypeAfterParameterList
            | ConversionFlags.UseFullyQualifiedTypeNames
            | ConversionFlags.UseFullyQualifiedEntityNames
    };

    public static void PopulateTypes(AssemblyEntry entry)
    {
        entry.TypesByToken.Clear();
        entry.TypeList.Clear();
        entry.DefsByToken.Clear();

        var pe = entry.File;
        var metadata = pe.Metadata;

        if (entry.TypeSystem != null)
        {
            try
            {
                foreach (var td in entry.TypeSystem.MainModule.TypeDefinitions)
                {
                    entry.DefsByToken[MetadataTokens.GetToken(td.MetadataToken)] = td;
                }
            }
            catch
            {
                // Fall through to metadata-only type descriptions below.
            }
        }

        foreach (var handle in metadata.TypeDefinitions)
        {
            var tdHandle = handle;
            var md = metadata.GetTypeDefinition(tdHandle);
            int token = MetadataTokens.GetToken(handle);
            if (token == 0x02000001 && metadata.GetString(md.Name) == "<Module>")
                continue;

            ITypeDefinition? def = null;
            entry.DefsByToken.TryGetValue(token, out def);

            var info = def != null ? FromTypeSystem(entry, def) : FromMetadata(entry, tdHandle, md);
            entry.TypeList.Add(info);
            entry.TypesByToken[info.Token] = info;
        }
    }

    static TypeInfo FromTypeSystem(AssemblyEntry entry, ITypeDefinition def)
    {
        int token = MetadataTokens.GetToken(def.MetadataToken);
        var declaring = def.DeclaringTypeDefinition;
        var ns = GetRootNamespace(def);
        var name = def.Name ?? "";
        var fallbackLabel = name;
        var label = SafeConvert(TypeAmbience, def, fallbackLabel);
        var fullName = GetFullSearchName(def);
        string kind = def.Kind switch
        {
            TypeKind.Interface => "interface",
            TypeKind.Struct or TypeKind.Void => "struct",
            TypeKind.Delegate => "delegate",
            TypeKind.Enum => "enum",
            _ => "class"
        };
        var overlays = new List<string>();
        AddAccessOverlay(overlays, def.Accessibility, isMember: false);
        if (kind == "class" && def.IsStatic)
            overlays.Add("Static");

        return new TypeInfo
        {
            Token = token,
            Rid = token & 0x00FFFFFF,
            Name = name,
            Label = label,
            FullName = fullName,
            Namespace = ns,
            Kind = kind,
            Access = AccessText(def.Accessibility),
            IsStatic = def.IsStatic,
            IsAbstract = def.IsAbstract,
            IsSealed = def.IsSealed,
            IsNested = declaring != null,
            DeclaringToken = declaring != null ? MetadataTokens.GetToken(declaring.MetadataToken) : 0,
            GenericParameterCount = def.TypeParameterCount,
            Overlays = overlays,
            Def = def
        };
    }

    static TypeInfo FromMetadata(AssemblyEntry entry, TypeDefinitionHandle handle, TypeDefinition md)
    {
        var metadata = entry.File.Metadata;
        string name = PeHelpers.MetadataName(metadata.GetString(md.Name));
        string ns = metadata.GetString(md.Namespace);
        int declaringToken = 0;
        var declaringHandle = md.GetDeclaringType();
        if (!declaringHandle.IsNil)
        {
            declaringToken = MetadataTokens.GetToken(declaringHandle);
            if (entry.TypesByToken.TryGetValue(declaringToken, out var parent))
            {
                ns = parent.Namespace;
                name = parent.Label + "." + name;
            }
        }
        string kind = GetMetadataTypeKind(metadata, md);
        string access = GetMetadataTypeAccess(md);
        var overlays = new List<string>();
        AddAccessOverlayText(overlays, access, isMember: false);
        bool isStatic = kind == "class" && (md.Attributes & TypeAttributes.Abstract) != 0 && (md.Attributes & TypeAttributes.Sealed) != 0;
        if (isStatic)
            overlays.Add("Static");
        string fullName = string.IsNullOrEmpty(ns) ? name : ns + "." + name;
        return new TypeInfo
        {
            Token = MetadataTokens.GetToken(handle),
            Rid = MetadataTokens.GetRowNumber(handle),
            Name = name,
            Label = name,
            FullName = fullName,
            Namespace = ns,
            Kind = kind,
            Access = access,
            IsStatic = isStatic,
            IsAbstract = (md.Attributes & TypeAttributes.Abstract) != 0,
            IsSealed = (md.Attributes & TypeAttributes.Sealed) != 0,
            IsNested = declaringToken != 0,
            DeclaringToken = declaringToken,
            GenericParameterCount = md.GetGenericParameters().Count,
            Overlays = overlays,
            Def = null
        };
    }

    static string GetRootNamespace(ITypeDefinition def)
    {
        var root = def;
        while (root.DeclaringTypeDefinition != null)
            root = root.DeclaringTypeDefinition;
        return root.Namespace ?? "";
    }

    static string GetFullSearchName(ITypeDefinition def)
    {
        var parts = new List<string>();
        for (var t = def; t != null; t = t.DeclaringTypeDefinition)
            parts.Insert(0, t.Name ?? "");
        var ns = GetRootNamespace(def);
        return string.IsNullOrEmpty(ns) ? string.Join(".", parts) : ns + "." + string.Join(".", parts);
    }

    static string SafeConvert(CSharpAmbience ambience, IEntity symbol, string fallback)
    {
        try
        {
            var s = ambience.ConvertSymbol(symbol);
            return string.IsNullOrWhiteSpace(s) ? fallback : s;
        }
        catch
        {
            return fallback;
        }
    }

    public static string AccessText(Accessibility a) => a switch
    {
        Accessibility.Public => "public",
        Accessibility.Protected => "protected",
        Accessibility.Internal => "internal",
        Accessibility.Private => "private",
        Accessibility.ProtectedOrInternal => "protected internal",
        Accessibility.ProtectedAndInternal => "private protected",
        _ => "private"
    };

    static void AddAccessOverlay(List<string> overlays, Accessibility a, bool isMember)
        => AddAccessOverlayText(overlays, AccessText(a), isMember);

    static void AddAccessOverlayText(List<string> overlays, string access, bool isMember)
    {
        switch (access)
        {
            case "private": overlays.Add("Private"); break;
            case "protected": overlays.Add("Protected"); break;
            case "internal": overlays.Add("Internal"); break;
            case "protected internal":
                overlays.Add(isMember ? "ProtectedInternal" : "Protected");
                break;
            case "private protected": overlays.Add("PrivateProtected"); break;
        }
    }

    static string GetMetadataTypeKind(MetadataReader metadata, TypeDefinition md)
    {
        if ((md.Attributes & TypeAttributes.Interface) != 0)
            return "interface";
        try
        {
            var baseHandle = md.BaseType;
            if (!baseHandle.IsNil && baseHandle.Kind == HandleKind.TypeReference)
            {
                var tr = metadata.GetTypeReference((TypeReferenceHandle)baseHandle);
                var ns = metadata.GetString(tr.Namespace);
                var name = metadata.GetString(tr.Name);
                if (ns == "System")
                {
                    if (name == "Enum") return "enum";
                    if (name == "ValueType") return "struct";
                    if (name == "MulticastDelegate" || name == "Delegate") return "delegate";
                }
            }
            else if (!baseHandle.IsNil && baseHandle.Kind == HandleKind.TypeDefinition)
            {
                var bd = metadata.GetTypeDefinition((TypeDefinitionHandle)baseHandle);
                var ns = metadata.GetString(bd.Namespace);
                var name = metadata.GetString(bd.Name);
                if (ns == "System")
                {
                    if (name == "Enum") return "enum";
                    if (name == "ValueType") return "struct";
                    if (name == "MulticastDelegate" || name == "Delegate") return "delegate";
                }
            }
        }
        catch
        {
        }
        return "class";
    }

    static string GetMetadataTypeAccess(TypeDefinition md)
    {
        return (md.Attributes & TypeAttributes.VisibilityMask) switch
        {
            TypeAttributes.Public or TypeAttributes.NestedPublic => "public",
            TypeAttributes.NestedFamily => "protected",
            TypeAttributes.NotPublic or TypeAttributes.NestedAssembly => "internal",
            TypeAttributes.NestedPrivate => "private",
            TypeAttributes.NestedFamORAssem => "protected internal",
            TypeAttributes.NestedFamANDAssem => "private protected",
            _ => "internal"
        };
    }

    public static List<MemberInfo> GetMembers(AssemblyEntry entry, TypeInfo type)
    {
        if (entry.MembersCache.TryGetValue(type.Token, out var cached))
            return cached;
        var list = new List<MemberInfo>();
        if (type.Def is { } def)
        {
            try
            {
                bool isEnum = def.Kind == TypeKind.Enum;

                foreach (var field in def.Fields)
                {
                    if (isEnum && field.Name == "value__")
                        continue;
                    list.Add(BuildFieldMember(type, def, field));
                }

                foreach (var prop in def.Properties)
                    list.Add(BuildPropertyMember(type, def, prop));

                foreach (var ev in def.Events)
                    list.Add(BuildEventMember(type, def, ev));

                foreach (var method in def.Methods)
                {
                    if (method.MetadataToken.IsNil || method.IsAccessor)
                        continue;
                    list.Add(BuildMethodMember(type, def, method));
                }
            }
            catch
            {
                // Keep whatever could be enumerated.
            }
        }
        entry.MembersCache[type.Token] = list;
        return list;
    }

    static MemberInfo BuildFieldMember(TypeInfo type, ITypeDefinition declaring, IField field)
    {
        string icon;
        var overlays = new List<string>();
        bool isEnumValue = declaring.Kind == TypeKind.Enum && field.ReturnType.Kind == TypeKind.Enum;
        if (isEnumValue)
        {
            icon = "EnumValue";
            AddAccessOverlay(overlays, field.Accessibility, isMember: true);
        }
        else if (field.IsConst)
        {
            icon = "Literal";
            AddAccessOverlay(overlays, field.Accessibility, isMember: true);
        }
        else if (field.IsReadOnly)
        {
            icon = "FieldReadOnly";
            AddAccessOverlay(overlays, field.Accessibility, isMember: true);
            if (field.IsStatic) overlays.Add("Static");
        }
        else
        {
            icon = "Field";
            AddAccessOverlay(overlays, field.Accessibility, isMember: true);
            if (field.IsStatic) overlays.Add("Static");
        }
        return new MemberInfo
        {
            Token = MetadataTokens.GetToken(field.MetadataToken),
            Rid = (MetadataTokens.GetToken(field.MetadataToken)) & 0x00FFFFFF,
            Kind = "field",
            Name = field.Name,
            Label = SafeConvert(MemberAmbience, field, field.Name),
            Access = AccessText(field.Accessibility),
            IsStatic = field.IsStatic,
            IsConst = field.IsConst,
            IsReadOnly = field.IsReadOnly,
            DeclaringToken = type.Token,
            Icon = icon,
            Overlays = overlays
        };
    }

    static MemberInfo BuildPropertyMember(TypeInfo type, ITypeDefinition declaring, IProperty property)
    {
        string icon = property.IsIndexer ? "Indexer" : "Property";
        var overlays = new List<string>();
        AddAccessOverlay(overlays, property.Accessibility, isMember: true);
        if (property.IsStatic) overlays.Add("Static");
        return new MemberInfo
        {
            Token = MetadataTokens.GetToken(property.MetadataToken),
            Rid = (MetadataTokens.GetToken(property.MetadataToken)) & 0x00FFFFFF,
            Kind = "property",
            Name = property.Name,
            Label = SafeConvert(MemberAmbience, property, property.Name),
            Access = AccessText(property.Accessibility),
            IsStatic = property.IsStatic,
            IsAbstract = property.IsAbstract,
            IsVirtual = property.IsVirtual,
            IsOverride = property.IsOverride,
            DeclaringToken = type.Token,
            Icon = icon,
            Overlays = overlays
        };
    }

    static MemberInfo BuildEventMember(TypeInfo type, ITypeDefinition declaring, IEvent ev)
    {
        var overlays = new List<string>();
        AddAccessOverlay(overlays, ev.Accessibility, isMember: true);
        if (ev.IsStatic) overlays.Add("Static");
        return new MemberInfo
        {
            Token = MetadataTokens.GetToken(ev.MetadataToken),
            Rid = (MetadataTokens.GetToken(ev.MetadataToken)) & 0x00FFFFFF,
            Kind = "event",
            Name = ev.Name,
            Label = SafeConvert(MemberAmbience, ev, ev.Name),
            Access = AccessText(ev.Accessibility),
            IsStatic = ev.IsStatic,
            IsAbstract = ev.IsAbstract,
            IsVirtual = ev.IsVirtual,
            IsOverride = ev.IsOverride,
            DeclaringToken = type.Token,
            Icon = "Event",
            Overlays = overlays
        };
    }

    static MemberInfo BuildMethodMember(TypeInfo type, ITypeDefinition declaring, IMethod method)
    {
        var overlays = new List<string>();
        string icon;
        bool isOperator = false, isExtension = false;
        try { isOperator = method.IsOperator; } catch { }
        try { isExtension = method.IsExtensionMethod; } catch { }
        bool isPInvoke = false;
        try { isPInvoke = !method.HasBody && method.HasAttribute(KnownAttribute.DllImport); } catch { }
        bool isCtor = false;
        try { isCtor = method.IsConstructor; } catch { }

        if (isOperator)
        {
            icon = "Operator";
            AddAccessOverlay(overlays, method.Accessibility, isMember: true);
        }
        else if (isExtension)
        {
            icon = "Method";
            AddAccessOverlay(overlays, method.Accessibility, isMember: true);
            overlays.Add("Extension");
        }
        else if (isCtor)
        {
            icon = "Constructor";
            AddAccessOverlay(overlays, method.Accessibility, isMember: true);
            if (method.IsStatic) overlays.Add("Static");
        }
        else if (isPInvoke)
        {
            icon = "PInvokeMethod";
            AddAccessOverlay(overlays, method.Accessibility, isMember: true);
            overlays.Add("Static");
        }
        else
        {
            icon = method.IsVirtual ? "VirtualMethod" : "Method";
            AddAccessOverlay(overlays, method.Accessibility, isMember: true);
            if (method.IsStatic) overlays.Add("Static");
        }

        string name = method.Name;
        if (isCtor)
        {
            // Matches ILSpy's tree: constructors are shown with the declaring type's name.
            name = type.Name;
            if (method.IsStatic) name = "static " + name;
        }

        return new MemberInfo
        {
            Token = MetadataTokens.GetToken(method.MetadataToken),
            Rid = (MetadataTokens.GetToken(method.MetadataToken)) & 0x00FFFFFF,
            Kind = "method",
            Name = method.Name,
            Label = SafeConvert(MemberAmbience, method, method.Name),
            Access = AccessText(method.Accessibility),
            IsStatic = method.IsStatic,
            IsAbstract = method.IsAbstract,
            IsVirtual = method.IsVirtual,
            IsOverride = method.IsOverride,
            IsExtension = isExtension,
            IsOperator = isOperator,
            IsConstructor = isCtor,
            DeclaringToken = type.Token,
            Icon = icon,
            Overlays = overlays
        };
    }

    public static JsonObject BuildAssemblyInfo(AssemblyEntry entry)
    {
        var pe = entry.File;
        var metadata = pe.Metadata;
        var info = new JsonObject
        {
            ["id"] = entry.Id,
            ["fileName"] = entry.FileName,
            ["name"] = entry.DisplayName,
            ["fileSize"] = entry.Bytes.Length,
            ["architecture"] = entry.Architecture,
            ["runtime"] = entry.RuntimeDisplay,
            ["entryPointToken"] = entry.EntryPointToken,
            ["entryPointName"] = entry.EntryPointDisplay,
            ["metadataVersion"] = SafeMetadataString(() => metadata.MetadataVersion),
            ["isAssembly"] = SafeMetadataBool(() => metadata.IsAssembly),
            ["mvid"] = SafeGuid(metadata)
        };

        if (SafeMetadataBool(() => metadata.IsAssembly))
        {
            var asm = metadata.GetAssemblyDefinition();
            var version = asm.Version;
            var publicKeyToken = GetPublicKeyToken(asm, metadata);
            var culture = metadata.GetString(asm.Culture);
            if (string.IsNullOrEmpty(culture)) culture = "neutral";
            info["assemblyName"] = metadata.GetString(asm.Name);
            info["version"] = version?.ToString() ?? "";
            info["culture"] = culture;
            info["publicKeyToken"] = publicKeyToken;
            info["fullName"] = metadata.GetString(asm.Name) + ", Version=" + (version?.ToString() ?? "0.0.0.0")
                + ", Culture=" + culture + ", PublicKeyToken=" + publicKeyToken;
        }
        else
        {
            info["assemblyName"] = entry.DisplayName;
            info["version"] = "";
            info["culture"] = "";
            info["publicKeyToken"] = "";
            info["fullName"] = entry.DisplayName;
        }

        // References
        var refs = new JsonArray();
        try
        {
            foreach (var r in pe.AssemblyReferences)
            {
                var tokenBytes = r.GetPublicKeyToken();
                string pkt = tokenBytes is { Length: > 0 }
                    ? Convert.ToHexString(tokenBytes).ToLowerInvariant()
                    : "null";
                refs.Add(new JsonObject
                {
                    ["name"] = r.Name,
                    ["version"] = r.Version?.ToString() ?? "",
                    ["culture"] = string.IsNullOrEmpty(r.Culture) ? "neutral" : r.Culture,
                    ["publicKeyToken"] = pkt,
                    ["fullName"] = r.FullName,
                    ["resolved"] = Engine.Resolver.Resolve(r) != null
                });
            }
        }
        catch { }
        info["references"] = refs;

        // Resources
        var resources = new JsonArray();
        try
        {
            int rid = 0;
            foreach (var res in pe.Resources)
            {
                rid++;
                long size = -1;
                try { size = res.TryGetLength() ?? -1; } catch { }
                string type = "Embedded";
                try { type = res.ResourceType.ToString(); } catch { }
                string name = "";
                try { name = res.Name; } catch { }
                string icon = name.EndsWith(".resources", StringComparison.OrdinalIgnoreCase)
                    ? "ResourceResourcesFile" : "Resource";
                string attributes = "Public";
                try { attributes = res.Attributes.ToString(); } catch { }
                resources.Add(new JsonObject
                {
                    ["token"] = unchecked((int)0x28000000) | rid,
                    ["rid"] = rid,
                    ["name"] = name,
                    ["attributes"] = attributes,
                    ["type"] = type,
                    ["size"] = size,
                    ["icon"] = icon
                });
            }
        }
        catch { }
        info["resources"] = resources;

        // Types
        var types = new JsonArray();
        foreach (var t in entry.TypeList)
        {
            types.Add(TypeToJson(t));
        }
        info["types"] = types;

        return info;
    }

    public static JsonObject TypeToJson(TypeInfo t)
    {
        var overlays = new JsonArray();
        foreach (var o in t.Overlays) overlays.Add(JsonValue.Create(o));
        return new JsonObject
        {
            ["token"] = t.Token,
            ["rid"] = t.Rid,
            ["name"] = t.Name,
            ["label"] = t.Label,
            ["fullName"] = t.FullName,
            ["ns"] = t.Namespace,
            ["kind"] = t.Kind,
            ["access"] = t.Access,
            ["static"] = t.IsStatic,
            ["abstract"] = t.IsAbstract,
            ["sealed"] = t.IsSealed,
            ["nested"] = t.IsNested,
            ["declaringToken"] = t.DeclaringToken,
            ["genericCount"] = t.GenericParameterCount,
            ["icon"] = TypeIcon(t.Kind),
            ["overlays"] = overlays
        };
    }

    public static JsonObject MemberToJson(TypeInfo type, MemberInfo m)
    {
        var overlays = new JsonArray();
        foreach (var o in m.Overlays) overlays.Add(JsonValue.Create(o));
        return new JsonObject
        {
            ["token"] = m.Token,
            ["rid"] = m.Rid,
            ["typeToken"] = type.Token,
            ["kind"] = m.Kind,
            ["name"] = m.Name,
            ["label"] = m.Label,
            ["access"] = m.Access,
            ["static"] = m.IsStatic,
            ["abstract"] = m.IsAbstract,
            ["virtual"] = m.IsVirtual,
            ["override"] = m.IsOverride,
            ["const"] = m.IsConst,
            ["readonly"] = m.IsReadOnly,
            ["extension"] = m.IsExtension,
            ["operator"] = m.IsOperator,
            ["constructor"] = m.IsConstructor,
            ["icon"] = m.Icon,
            ["overlays"] = overlays
        };
    }

    public static string BuildTypeMembersJson(AssemblyEntry entry, int typeToken)
    {
        if (!entry.TypesByToken.TryGetValue(typeToken, out var type))
        {
            return new JsonObject { ["error"] = "Type token 0x" + typeToken.ToString("X8") + " was not found." }.ToJsonString();
        }
        var members = GetMembers(entry, type);
        var arr = new JsonArray();
        foreach (var m in members)
            arr.Add(MemberToJson(type, m));
        return arr.ToJsonString();
    }

    public static string TypeIcon(string kind) => kind switch
    {
        "interface" => "Interface",
        "struct" => "Struct",
        "delegate" => "Delegate",
        "enum" => "Enum",
        _ => "Class"
    };

    public static List<SearchMember> GetMemberIndex(AssemblyEntry entry)
    {
        if (entry.MemberIndex != null)
            return entry.MemberIndex;
        var index = new List<SearchMember>();
        if (entry.TypeSystem != null)
        {
            foreach (var type in entry.TypeList)
            {
                if (type.Def is not { } def)
                    continue;
                try
                {
                    bool isEnum = def.Kind == TypeKind.Enum;
                    foreach (var field in def.Fields)
                    {
                        if (isEnum && field.Name == "value__") continue;
                        index.Add(new SearchMember { Entry = entry, Type = type, Kind = "field", Name = field.Name, Token = MetadataTokens.GetToken(field.MetadataToken), Entity = field });
                    }
                    foreach (var prop in def.Properties)
                        index.Add(new SearchMember { Entry = entry, Type = type, Kind = "property", Name = prop.Name, Token = MetadataTokens.GetToken(prop.MetadataToken), Entity = prop });
                    foreach (var ev in def.Events)
                        index.Add(new SearchMember { Entry = entry, Type = type, Kind = "event", Name = ev.Name, Token = MetadataTokens.GetToken(ev.MetadataToken), Entity = ev });
                    foreach (var method in def.Methods)
                    {
                        if (method.MetadataToken.IsNil || method.IsAccessor) continue;
                        index.Add(new SearchMember { Entry = entry, Type = type, Kind = "method", Name = method.Name, Token = MetadataTokens.GetToken(method.MetadataToken), Entity = method });
                    }
                }
                catch { }
            }
        }
        entry.MemberIndex = index;
        return index;
    }

    public static MemberInfo ToMemberInfo(SearchMember sm)
    {
        foreach (var m in GetMembers(sm.Entry, sm.Type))
            if (m.Token == sm.Token) return m;
        return new MemberInfo { Token = sm.Token, Kind = sm.Kind, Name = sm.Name, Label = sm.Name, DeclaringToken = sm.Type.Token };
    }

    static string SafeMetadataString(Func<string> f) { try { return f() ?? ""; } catch { return ""; } }
    static bool SafeMetadataBool(Func<bool> f) { try { return f(); } catch { return false; } }

    static string SafeGuid(MetadataReader metadata)
    {
        try { return metadata.GetGuid(metadata.GetModuleDefinition().Mvid).ToString(); }
        catch { return ""; }
    }

    static string GetPublicKeyToken(AssemblyDefinition asm, MetadataReader metadata)
    {
        try
        {
            if (asm.PublicKey.IsNil) return "null";
            var blob = metadata.GetBlobBytes(asm.PublicKey);
            if (blob.Length == 0) return "null";
            var hash = System.Security.Cryptography.SHA1.HashData(blob);
            var token = new byte[8];
            for (int i = 0; i < 8; i++)
                token[i] = hash[hash.Length - 1 - i];
            return Convert.ToHexString(token).ToLowerInvariant();
        }
        catch { return "null"; }
    }
}
