using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Text;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.CSharp;
using ICSharpCode.Decompiler.CSharp.OutputVisitor;
using ICSharpCode.Decompiler.CSharp.Syntax;
using ICSharpCode.Decompiler.CSharp.Transforms;
using ICSharpCode.Decompiler.Disassembler;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.Output;
using ICSharpCode.Decompiler.TypeSystem;
using ConversionFlags = ICSharpCode.Decompiler.Output.ConversionFlags;

namespace ILSpyWeb;

/// <summary>
/// C# and IL rendering. The C# path follows ILSpy's CSharpLanguage (same decompiler,
/// constructor/field member selection transforms and output formatting). The IL path
/// uses ILSpy's ReflectionDisassembler with the same options as ILLanguage.
/// </summary>
public static class DecompilerService
{
    static readonly CSharpAmbience TypeNameAmbience = new()
    {
        ConversionFlags = ConversionFlags.ShowTypeParameterList
            | ConversionFlags.PlaceReturnTypeAfterParameterList
            | ConversionFlags.UseFullyQualifiedTypeNames
            | ConversionFlags.UseFullyQualifiedEntityNames
    };

    public static string Decompile(AssemblyEntry entry, string kind, string key, string language, DecompilerSettings settings)
    {
        bool il = string.Equals(language, "IL", StringComparison.OrdinalIgnoreCase);
        return kind switch
        {
            "assembly" => il ? DecompileAssemblyIL(entry, settings, full: false) : DecompileAssemblyCSharp(entry, settings, full: false),
            "assemblyFull" => il ? DecompileAssemblyIL(entry, settings, full: true) : DecompileAssemblyCSharp(entry, settings, full: true),
            "namespace" => il ? DecompileNamespaceIL(entry, key, settings) : DecompileNamespaceCSharp(entry, key, settings),
            "type" => DecompileEntity(entry, ParseToken(key), il, settings),
            "member" => DecompileEntity(entry, ParseToken(key), il, settings),
            _ => throw new ArgumentException("Unknown decompile kind: " + kind)
        };
    }

    static int ParseToken(string key)
    {
        if (string.IsNullOrWhiteSpace(key))
            throw new ArgumentException("Missing metadata token.");
        var s = key.Trim();
        if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            return unchecked((int)Convert.ToUInt32(s.Substring(2), 16));
        if (int.TryParse(s, out var dec))
            return dec;
        return unchecked((int)Convert.ToUInt32(s, 16));
    }

    static CSharpDecompiler CreateCSharpDecompiler(AssemblyEntry entry, DecompilerSettings settings)
        => new(entry.File, Engine.Resolver, settings);

    static string FullNameOf(AssemblyEntry entry)
    {
        try
        {
            return entry.File.FullName;
        }
        catch
        {
            return entry.DisplayName;
        }
    }

    static void AppendAssemblyHeader(AssemblyEntry entry, TextWriter writer, bool includeFullNameLine)
    {
        if (includeFullNameLine)
        {
            writer.WriteLine("// " + FullNameOf(entry));
            writer.WriteLine();
        }

        bool wroteComment = false;
        if (!string.IsNullOrEmpty(entry.EntryPointDisplay))
        {
            writer.WriteLine("// Entry point: " + entry.EntryPointDisplay);
            wroteComment = true;
        }
        if (!string.IsNullOrEmpty(entry.Architecture))
        {
            writer.WriteLine("// Architecture: " + entry.Architecture);
            wroteComment = true;
        }
        if (!string.IsNullOrEmpty(entry.RuntimeDisplay))
        {
            writer.WriteLine("// Runtime: " + entry.RuntimeDisplay);
            wroteComment = true;
        }
        try
        {
            var cor = entry.File.CorHeader;
            if (cor != null && (cor.Flags & CorFlags.StrongNameSigned) != 0)
            {
                writer.WriteLine("// This assembly is signed with a strong name key.");
                wroteComment = true;
            }
        }
        catch { }
        try
        {
            if (entry.File.Reader.ReadDebugDirectory().Any(d => d.Type == DebugDirectoryEntryType.Reproducible))
            {
                writer.WriteLine("// This assembly was compiled using the /deterministic option.");
                wroteComment = true;
            }
        }
        catch { }
        if (wroteComment)
            writer.WriteLine();
    }

    // ---------------------------------------------------------------------
    // C#
    // ---------------------------------------------------------------------

    static string DecompileAssemblyCSharp(AssemblyEntry entry, DecompilerSettings settings, bool full)
    {
        var sw = new StringWriter();
        try
        {
            sw.WriteLine("// " + FullNameOf(entry));
            sw.WriteLine();
            sw.WriteLine("// Global type: <Module>");
            if (!string.IsNullOrEmpty(entry.EntryPointDisplay))
                sw.WriteLine("// Entry point: " + entry.EntryPointDisplay);
            if (!string.IsNullOrEmpty(entry.Architecture))
                sw.WriteLine("// Architecture: " + entry.Architecture);
            if (!string.IsNullOrEmpty(entry.RuntimeDisplay))
                sw.WriteLine("// Runtime: " + entry.RuntimeDisplay);
            try
            {
                var cor = entry.File.CorHeader;
                if (cor != null && (cor.Flags & CorFlags.StrongNameSigned) != 0)
                    sw.WriteLine("// This assembly is signed with a strong name key.");
            }
            catch { }
            try
            {
                if (entry.File.Reader.ReadDebugDirectory().Any(d => d.Type == DebugDirectoryEntryType.Reproducible))
                    sw.WriteLine("// This assembly was compiled using the /deterministic option.");
            }
            catch { }
            sw.WriteLine();

            var decompiler = CreateCSharpDecompiler(entry, settings);
            SyntaxTree tree = full
                ? decompiler.DecompileWholeModuleAsSingleFile()
                : decompiler.DecompileModuleAndAssemblyAttributes();
            FormatSyntaxTree(tree, settings, sw);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine();
            sw.WriteLine("// Decompilation failed: " + ex.Message);
        }
        return sw.ToString();
    }

    static string DecompileNamespaceCSharp(AssemblyEntry entry, string ns, DecompilerSettings settings)
    {
        var sw = new StringWriter();
        try
        {
            var decompiler = CreateCSharpDecompiler(entry, settings);
            var handles = decompiler.TypeSystem.MainModule.TypeDefinitions
                .Where(t => t.DeclaringTypeDefinition == null && (t.Namespace ?? "") == ns)
                .Select(t => (TypeDefinitionHandle)t.MetadataToken)
                .ToList();
            sw.WriteLine("// " + FullNameOf(entry));
            sw.WriteLine("// Namespace: " + (string.IsNullOrEmpty(ns) ? "-" : ns));
            sw.WriteLine();
            if (handles.Count == 0)
            {
                sw.WriteLine("// No types in this namespace.");
                return sw.ToString();
            }
            sw.Write(decompiler.DecompileTypesAsString(handles));
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine();
            sw.WriteLine("// Decompilation failed: " + ex.Message);
        }
        return sw.ToString();
    }

    static string DecompileEntity(AssemblyEntry entry, int token, bool il, DecompilerSettings settings)
    {
        return il ? DecompileEntityIL(entry, token, settings) : DecompileEntityCSharp(entry, token, settings);
    }

    static string TypeNameFull(IType type)
    {
        try
        {
            return type is ITypeDefinition def
                ? TypeNameAmbience.ConvertSymbol(def)
                : TypeNameAmbience.ConvertType(type);
        }
        catch
        {
            return type.FullName;
        }
    }

    static string DecompileEntityCSharp(AssemblyEntry entry, int token, DecompilerSettings settings)
    {
        var sw = new StringWriter();
        try
        {
            var decompiler = CreateCSharpDecompiler(entry, settings);
            var module = decompiler.TypeSystem.MainModule;
            EntityHandle handle = MetadataTokens.EntityHandle(token);
            IEntity? entity = module.ResolveEntity(handle);
            if (entity == null)
            {
                sw.WriteLine("// Could not resolve metadata token 0x" + token.ToString("X8") + ".");
                return sw.ToString();
            }

            // Same preamble as ILSpy's CSharpLanguage.BeginDecompile.
            sw.WriteLine("// " + FullNameOf(entry));
            IType? declaringType = entity as IType ?? (entity as IMember)?.DeclaringType;
            if (declaringType != null)
                sw.WriteLine("// " + TypeNameFull(declaringType));

            SyntaxTree? tree = null;
            switch (entity)
            {
                case IMethod method:
                    if (method.IsConstructor && method.DeclaringType.IsReferenceType != false && method.DeclaringTypeDefinition != null)
                    {
                        var members = CollectFieldsAndCtors(method.DeclaringTypeDefinition, method.IsStatic);
                        decompiler.AstTransforms.Add(new SelectCtorTransform(method));
                        tree = decompiler.Decompile(members);
                    }
                    else
                    {
                        tree = decompiler.Decompile(method.MetadataToken);
                    }
                    break;
                case IField field:
                    if (field.IsConst)
                    {
                        tree = decompiler.Decompile(field.MetadataToken);
                    }
                    else if (field.DeclaringTypeDefinition != null)
                    {
                        var members = CollectFieldsAndCtors(field.DeclaringTypeDefinition, field.IsStatic);
                        var resolvedField = decompiler.TypeSystem.MainModule.GetDefinition((FieldDefinitionHandle)field.MetadataToken);
                        decompiler.AstTransforms.Add(new SelectFieldTransform(resolvedField));
                        tree = decompiler.Decompile(members);
                    }
                    else
                    {
                        tree = decompiler.Decompile(field.MetadataToken);
                    }
                    break;
                case IProperty property:
                    tree = decompiler.Decompile(property.MetadataToken);
                    break;
                case IEvent ev:
                    tree = decompiler.Decompile(ev.MetadataToken);
                    break;
                case ITypeDefinition typeDef:
                    tree = decompiler.Decompile(typeDef.MetadataToken);
                    break;
                default:
                    tree = decompiler.Decompile(entity.MetadataToken);
                    break;
            }

            if (tree != null)
                FormatSyntaxTree(tree, settings, sw);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine();
            sw.WriteLine("// Decompilation failed: " + ex.GetType().Name + ": " + ex.Message);
        }
        return sw.ToString();
    }

    static void FormatSyntaxTree(SyntaxTree syntaxTree, DecompilerSettings settings, TextWriter writer)
    {
        syntaxTree.AcceptVisitor(new InsertParenthesesVisitor { InsertParenthesesForReadability = true });
        var output = new PlainTextOutput(writer) { IndentationString = settings.CSharpFormattingOptions.IndentationString };
        TokenWriter tokenWriter = new TextTokenWriter(output, settings);
        syntaxTree.AcceptVisitor(new CSharpOutputVisitor(tokenWriter, settings.CSharpFormattingOptions));
    }

    // ---------------------------------------------------------------------
    // Member selection helpers copied from ILSpy's CSharpLanguage.cs (MIT).
    // ---------------------------------------------------------------------

    static List<EntityHandle> CollectFieldsAndCtors(ITypeDefinition type, bool isStatic)
    {
        var members = new List<EntityHandle>();
        foreach (var field in type.Fields)
            if (!field.MetadataToken.IsNil && field.IsStatic == isStatic)
                members.Add(field.MetadataToken);
        foreach (var e in type.Events)
            if (!e.MetadataToken.IsNil && e.IsStatic == isStatic)
                members.Add(e.MetadataToken);
        foreach (var p in type.Properties)
            if (!p.MetadataToken.IsNil && p.IsStatic == isStatic && !p.IsIndexer)
                members.Add(p.MetadataToken);
        foreach (var ctor in type.Methods)
            if (!ctor.MetadataToken.IsNil && ctor.IsConstructor && ctor.IsStatic == isStatic)
                members.Add(ctor.MetadataToken);
        return members;
    }

    sealed class SelectCtorTransform(IMethod ctor) : IAstTransform
    {
        readonly HashSet<ISymbol?> removedSymbols = new();

        public void Run(AstNode rootNode, TransformContext context)
        {
            ConstructorDeclaration? ctorDecl = null;
            foreach (var node in rootNode.Children)
            {
                switch (node)
                {
                    case ConstructorDeclaration cd:
                        if (cd.GetSymbol() == ctor)
                            ctorDecl = cd;
                        else
                        {
                            cd.Remove();
                            removedSymbols.Add(cd.GetSymbol());
                        }
                        break;
                    case FieldDeclaration fd:
                        if (fd.Variables.All(v => v.Initializer is null))
                        {
                            fd.Remove();
                            removedSymbols.Add(fd.GetSymbol());
                        }
                        break;
                    case EventDeclaration ed:
                        if (ed.Variables.All(v => v.Initializer is null))
                        {
                            ed.Remove();
                            removedSymbols.Add(ed.GetSymbol());
                        }
                        break;
                    case PropertyDeclaration pd:
                        if (pd.Initializer is null)
                        {
                            pd.Remove();
                            removedSymbols.Add(pd.GetSymbol());
                        }
                        break;
                    case CustomEventDeclaration:
                    case IndexerDeclaration:
                        node.Remove();
                        removedSymbols.Add(node.GetSymbol());
                        break;
                }
            }
            if (ctorDecl?.Initializer?.ConstructorInitializerType == ConstructorInitializerType.This)
            {
                foreach (var node in rootNode.Children)
                {
                    if (node is not ConstructorDeclaration)
                    {
                        node.Remove();
                        removedSymbols.Add(node.GetSymbol());
                    }
                }
            }
            foreach (var node in rootNode.Children)
            {
                if (node is Comment && removedSymbols.Contains(node.GetSymbol()))
                    node.Remove();
            }
        }
    }

    sealed class SelectFieldTransform(IField field) : IAstTransform
    {
        public void Run(AstNode rootNode, TransformContext context)
        {
            foreach (var node in rootNode.Children)
            {
                switch (node)
                {
                    case EntityDeclaration:
                        if (node.GetSymbol() != field)
                            node.Remove();
                        break;
                    case Comment c:
                        if (c.GetSymbol() != field)
                            node.Remove();
                        break;
                }
            }
        }
    }

    // ---------------------------------------------------------------------
    // IL
    // ---------------------------------------------------------------------

    static ReflectionDisassembler CreateDisassembler(ITextOutput output, DecompilerSettings settings)
    {
        return new ReflectionDisassembler(output, CancellationToken.None)
        {
            DetectControlStructure = true,
            ShowSequencePoints = settings.ShowDebugInfo,
            ShowMetadataTokens = false,
            ShowMetadataTokensInBase10 = false,
            ShowRawRVAOffsetAndBytes = false,
            ExpandMemberDefinitions = settings.ExpandMemberDefinitions,
            DecodeCustomAttributeBlobs = false,
            AssemblyResolver = Engine.Resolver,
        };
    }

    static string DecompileAssemblyIL(AssemblyEntry entry, DecompilerSettings settings, bool full)
    {
        var sw = new StringWriter();
        try
        {
            sw.WriteLine("// " + entry.FileName);
            sw.WriteLine();
            var output = new PlainTextOutput(sw) { IndentationString = settings.CSharpFormattingOptions.IndentationString };
            var metadata = entry.File.Metadata;
            var dis = CreateDisassembler(output, settings);
            if (full)
                dis.WriteAssemblyReferences(metadata);
            if (metadata.IsAssembly)
                dis.WriteAssemblyHeader(entry.File);
            output.WriteLine();
            dis.WriteModuleHeader(entry.File);
            if (full)
            {
                output.WriteLine();
                output.WriteLine();
                dis.WriteModuleContents(entry.File);
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine();
            sw.WriteLine("// Disassembly failed: " + ex.GetType().Name + ": " + ex.Message);
        }
        return sw.ToString();
    }

    static string DecompileNamespaceIL(AssemblyEntry entry, string ns, DecompilerSettings settings)
    {
        var sw = new StringWriter();
        try
        {
            var output = new PlainTextOutput(sw) { IndentationString = settings.CSharpFormattingOptions.IndentationString };
            var handles = entry.TypeList
                .Where(t => !t.IsNested && t.Namespace == ns)
                .Select(t => MetadataTokens.TypeDefinitionHandle(t.Rid))
                .ToList();
            var dis = CreateDisassembler(output, settings);
            dis.DisassembleNamespace(ns, entry.File, handles);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine("// Disassembly failed: " + ex.GetType().Name + ": " + ex.Message);
        }
        return sw.ToString();
    }

    static string DecompileEntityIL(AssemblyEntry entry, int token, DecompilerSettings settings)
    {
        var sw = new StringWriter();
        try
        {
            var output = new PlainTextOutput(sw) { IndentationString = settings.CSharpFormattingOptions.IndentationString };
            var dis = CreateDisassembler(output, settings);
            EntityHandle handle = MetadataTokens.EntityHandle(token);
            switch (handle.Kind)
            {
                case HandleKind.MethodDefinition:
                    dis.DisassembleMethod(entry.File, (MethodDefinitionHandle)handle);
                    break;
                case HandleKind.FieldDefinition:
                    dis.DisassembleField(entry.File, (FieldDefinitionHandle)handle);
                    break;
                case HandleKind.PropertyDefinition:
                    dis.DisassembleProperty(entry.File, (PropertyDefinitionHandle)handle);
                    var property = entry.File.Metadata.GetPropertyDefinition((PropertyDefinitionHandle)handle);
                    var propertyAccessors = property.GetAccessors();
                    if (!propertyAccessors.Getter.IsNil)
                    {
                        output.WriteLine();
                        dis.DisassembleMethod(entry.File, propertyAccessors.Getter);
                    }
                    if (!propertyAccessors.Setter.IsNil)
                    {
                        output.WriteLine();
                        dis.DisassembleMethod(entry.File, propertyAccessors.Setter);
                    }
                    break;
                case HandleKind.EventDefinition:
                    dis.DisassembleEvent(entry.File, (EventDefinitionHandle)handle);
                    var ev = entry.File.Metadata.GetEventDefinition((EventDefinitionHandle)handle);
                    var eventAccessors = ev.GetAccessors();
                    if (!eventAccessors.Adder.IsNil)
                    {
                        output.WriteLine();
                        dis.DisassembleMethod(entry.File, eventAccessors.Adder);
                    }
                    if (!eventAccessors.Remover.IsNil)
                    {
                        output.WriteLine();
                        dis.DisassembleMethod(entry.File, eventAccessors.Remover);
                    }
                    if (!eventAccessors.Raiser.IsNil)
                    {
                        output.WriteLine();
                        dis.DisassembleMethod(entry.File, eventAccessors.Raiser);
                    }
                    break;
                case HandleKind.TypeDefinition:
                    dis.DisassembleType(entry.File, (TypeDefinitionHandle)handle);
                    break;
                default:
                    sw.WriteLine("// Unsupported metadata token 0x" + token.ToString("X8") + " for IL view.");
                    break;
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            sw.WriteLine();
            sw.WriteLine("// Disassembly failed: " + ex.GetType().Name + ": " + ex.Message);
        }
        return sw.ToString();
    }
}
