using System.Globalization;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using ICSharpCode.Decompiler.CSharp.OutputVisitor;
using ICSharpCode.Decompiler.Metadata;
using ICSharpCode.Decompiler.TypeSystem;
using ConversionFlags = ICSharpCode.Decompiler.Output.ConversionFlags;

namespace ILSpyWeb;

/// <summary>
/// Search that follows ILSpy's query syntax: whitespace separated terms, +term (must contain),
/// -term (must not contain), =term (exact), ~term (fuzzy), /regex/, "quoted terms",
/// inassembly: and innamespace: scopes, and mode prefixes such as t:, m:, md:, f:, p:, e:,
/// n:, @:, a:, r:, tm:.
/// Supported modes: TypeAndMember (TM), Type (T), Member (M), Method (MD), Field (F),
/// Property (P), Event (E), Namespace (N), Token (@), Assembly (A), Resource (R).
/// Constant/literal search (C) is not implemented in the web port.
/// </summary>
public static class SearchService
{
    const int MaxResults = 500;

    enum TermOperator { Contains, NotContains, Exact, Fuzzy }

    sealed class PreparedTerm
    {
        public TermOperator Operator;
        public string Text = "";
    }

    sealed class Request
    {
        public string Mode = "TM";
        public List<string> Keywords = new();
        public List<PreparedTerm> Terms = new();
        public Regex? Regex;
        public bool FullNameSearch;
        public bool OmitGenerics;
        public string? InAssembly;
        public string? InNamespace;
        public bool InvalidRegex;
        public bool IncludesCompilerGenerated;
    }

    public static string Search(string query, string mode, string assemblyIds, string optionsJson)
    {
        var result = new JsonObject();
        var results = new JsonArray();
        result["query"] = query;
        try
        {
            var request = ParseInput(query ?? "", mode);
            if (request.InvalidRegex)
            {
                result["results"] = results;
                result["total"] = 0;
                result["error"] = "Invalid regular expression.";
                result["mode"] = request.Mode;
                return result.ToJsonString();
            }
            if (request.Keywords.Count == 0 && request.Regex == null)
            {
                result["results"] = results;
                result["total"] = 0;
                result["mode"] = request.Mode;
                return result.ToJsonString();
            }

            var entries = SelectEntries(assemblyIds);
            var collected = new List<(int score, int order, JsonObject item)>();
            int order = 0;
            bool truncated = false;

            void Add(JsonObject item, int score)
            {
                if (collected.Count >= MaxResults)
                {
                    truncated = true;
                    return;
                }
                collected.Add((score, order++, item));
            }

            if (request.Mode == "C")
            {
                result["results"] = results;
                result["total"] = 0;
                result["mode"] = request.Mode;
                result["error"] = "Constant/literal search is not supported in this web port.";
                return result.ToJsonString();
            }

            if (request.Mode == "@")
            {
                SearchToken(entries, request, Add);
            }
            else if (request.Mode == "A")
            {
                foreach (var entry in entries)
                {
                    if (entry.InfoJson == null) continue;
                    string name = entry.InfoJson["assemblyName"]?.GetValue<string>() ?? entry.DisplayName;
                    string full = entry.InfoJson["fullName"]?.GetValue<string>() ?? name;
                    string file = entry.FileName;
                    string candidate = request.FullNameSearch ? full : name;
                    if (request.Regex != null)
                    {
                        if (!request.Regex.IsMatch(candidate) && !request.Regex.IsMatch(file)) continue;
                        Add(AssemblyResult(entry, full), 0);
                    }
                    else if (Matches(candidate, request) || Matches(file, request))
                    {
                        Add(AssemblyResult(entry, full), MatchScore(candidate, request));
                    }
                }
            }
            else
            {
                foreach (var entry in entries)
                {
                    if (entry.InfoJson == null) continue;
                    string entryLower = entry.DisplayName;
                    if (request.InAssembly != null && !entry.FileName.Contains(request.InAssembly, StringComparison.OrdinalIgnoreCase)
                        && !entryLower.Contains(request.InAssembly, StringComparison.OrdinalIgnoreCase))
                        continue;

                    switch (request.Mode)
                    {
                        case "N":
                            SearchNamespaces(entry, request, Add);
                            break;
                        case "R":
                            SearchResources(entry, request, Add);
                            break;
                        default:
                            if (request.Mode is "TM" or "T")
                                SearchTypes(entry, request, Add);
                            if (request.Mode is "TM" or "M" or "MD" or "F" or "P" or "E")
                                SearchMembers(entry, request, Add);
                            break;
                    }
                }
            }

            // ILSpy streams results; we sort by match quality then discovery order for a stable UI.
            collected.Sort((a, b) => a.score != b.score ? a.score.CompareTo(b.score) : a.order.CompareTo(b.order));
            int total = 0;
            foreach (var c in collected)
            {
                results.Add(c.item);
                total++;
            }
            result["results"] = results;
            result["total"] = total;
            result["truncated"] = truncated;
            result["mode"] = request.Mode;
        }
        catch (Exception ex)
        {
            result["results"] = results;
            result["total"] = 0;
            result["error"] = ex.GetType().Name + ": " + ex.Message;
        }
        return result.ToJsonString();
    }

    // ------------------------------------------------------------------
    // Query parsing (mirrors ILSpy's RunningSearch.ParseInput)
    // ------------------------------------------------------------------

    static Request ParseInput(string input, string defaultMode)
    {
        var request = new Request { Mode = NormalizeMode(defaultMode, "TM") };
        var keywords = new List<string>();
        foreach (var part in TokenizeQuoted(input))
        {
            string? prefix;
            string term;
            if (part.StartsWith("@", StringComparison.Ordinal))
            {
                prefix = "@";
                term = part.Substring(1);
            }
            else
            {
                int quoteOrSlash = part.IndexOfAny(new[] { '"', '/' });
                int searchEnd = quoteOrSlash < 0 ? part.Length : quoteOrSlash;
                int colon = searchEnd > 0 ? part.IndexOf(':', 0, searchEnd) : -1;
                if (colon > 0)
                {
                    prefix = part.Substring(0, colon);
                    term = part.Substring(colon + 1);
                }
                else
                {
                    prefix = null;
                    term = part;
                }
            }

            if (term.Length >= 2 && term[0] == '"' && term[^1] == '"')
                term = term.Substring(1, term.Length - 2);

            if (prefix != null && term.Length == 0)
            {
                prefix = null;
                term = part;
            }

            switch (prefix?.ToUpperInvariant())
            {
                case "INASSEMBLY":
                    request.InAssembly ??= term;
                    continue;
                case "INNAMESPACE":
                    request.InNamespace ??= term;
                    continue;
            }

            if (request.Regex == null && term.StartsWith("/", StringComparison.Ordinal) && term.Length > 1)
            {
                int innerEnd = term.EndsWith("/", StringComparison.Ordinal) && term.Length > 2 ? term.Length - 1 : term.Length;
                string inner = term.Substring(1, innerEnd - 1);
                if (inner.Contains("\\."))
                    request.FullNameSearch = true;
                try
                {
                    request.Regex = new Regex(inner);
                }
                catch (ArgumentException)
                {
                    request.InvalidRegex = true;
                }
            }
            else if (!string.IsNullOrEmpty(term))
            {
                if (term.Contains('.'))
                    request.FullNameSearch = true;
                keywords.Add(term);
                if (!term.Contains('<') && !term.Contains('`'))
                    request.OmitGenerics = true;
                if (term.Contains('<') || term.Contains('>'))
                    request.IncludesCompilerGenerated = true;
            }

            switch (prefix?.ToUpperInvariant())
            {
                case "@":
                    request.Mode = "@";
                    break;
                case "A":
                case "AF":
                case "AN":
                    request.Mode = "A";
                    break;
                case "N":
                    request.Mode = "N";
                    break;
                case "TM":
                    request.Mode = "TM";
                    break;
                case "T":
                    request.Mode = "T";
                    break;
                case "MD":
                    request.Mode = "MD";
                    break;
                case "M":
                    request.Mode = "M";
                    break;
                case "F":
                    request.Mode = "F";
                    break;
                case "P":
                    request.Mode = "P";
                    break;
                case "E":
                    request.Mode = "E";
                    break;
                case "C":
                    request.Mode = "C";
                    break;
                case "R":
                    request.Mode = "R";
                    break;
            }
        }
        request.Keywords = keywords;
        request.Terms = PrepareTerms(keywords);
        return request;
    }

    static string NormalizeMode(string? mode, string fallback)
    {
        switch ((mode ?? "").Trim().ToLowerInvariant())
        {
            case "tm":
            case "all":
            case "typeandmember":
            case "type and member":
            case "typesandmembers":
                return "TM";
            case "t":
            case "type":
            case "types":
                return "T";
            case "m":
            case "member":
            case "members":
                return "M";
            case "md":
            case "method":
            case "methods":
                return "MD";
            case "f":
            case "field":
            case "fields":
                return "F";
            case "p":
            case "property":
            case "properties":
                return "P";
            case "e":
            case "event":
            case "events":
                return "E";
            case "n":
            case "namespace":
            case "namespaces":
                return "N";
            case "@":
            case "token":
            case "metadata token":
                return "@";
            case "a":
            case "assembly":
            case "assemblies":
                return "A";
            case "r":
            case "resource":
            case "resources":
                return "R";
            case "c":
            case "constant":
            case "literal":
                return "C";
            default:
                return fallback;
        }
    }

    static IEnumerable<string> TokenizeQuoted(string input)
    {
        var sb = new StringBuilder();
        bool inQuotes = false;
        foreach (var c in input)
        {
            if (c == '"')
            {
                inQuotes = !inQuotes;
                sb.Append(c);
            }
            else if (!inQuotes && char.IsWhiteSpace(c))
            {
                if (sb.Length > 0)
                {
                    yield return sb.ToString();
                    sb.Clear();
                }
            }
            else
            {
                sb.Append(c);
            }
        }
        if (sb.Length > 0)
            yield return sb.ToString();
    }

    static List<PreparedTerm> PrepareTerms(List<string> keywords)
    {
        var result = new List<PreparedTerm>();
        foreach (var term in keywords)
        {
            if (string.IsNullOrEmpty(term)) continue;
            switch (term[0])
            {
                case '+':
                    if (term.Length > 1) result.Add(new PreparedTerm { Operator = TermOperator.Contains, Text = term.Substring(1) });
                    break;
                case '-':
                    if (term.Length > 1) result.Add(new PreparedTerm { Operator = TermOperator.NotContains, Text = term.Substring(1) });
                    break;
                case '=':
                    if (term.Length > 1) result.Add(new PreparedTerm { Operator = TermOperator.Exact, Text = term.Substring(1) });
                    break;
                case '~':
                    if (term.Length > 1) result.Add(new PreparedTerm { Operator = TermOperator.Fuzzy, Text = term.Substring(1) });
                    break;
                default:
                    result.Add(new PreparedTerm { Operator = TermOperator.Contains, Text = term });
                    break;
            }
        }
        return result;
    }

    static bool Matches(string name, Request request)
    {
        if (request.Regex != null)
            return request.Regex.IsMatch(name);
        foreach (var term in request.Terms)
        {
            switch (term.Operator)
            {
                case TermOperator.NotContains:
                    if (name.Contains(term.Text, StringComparison.OrdinalIgnoreCase))
                        return false;
                    break;
                case TermOperator.Exact:
                    string baseName = name;
                    int tick = baseName.IndexOf('`');
                    if (tick >= 0) baseName = baseName.Substring(0, tick);
                    int angle = baseName.IndexOf('<');
                    if (angle >= 0) baseName = baseName.Substring(0, angle);
                    if (!string.Equals(baseName, term.Text, StringComparison.OrdinalIgnoreCase))
                        return false;
                    break;
                case TermOperator.Fuzzy:
                    if (!IsNoncontiguousMatch(name, term.Text.ToLowerInvariant()))
                        return false;
                    break;
                default:
                    if (name.IndexOf(term.Text, StringComparison.OrdinalIgnoreCase) < 0)
                        return false;
                    break;
            }
        }
        return true;
    }

    static bool IsNoncontiguousMatch(ReadOnlySpan<char> text, ReadOnlySpan<char> loweredTerm)
    {
        if (text.IsEmpty || loweredTerm.IsEmpty || loweredTerm.Length > text.Length)
            return false;
        int i = 0;
        for (int s = 0; s < loweredTerm.Length;)
        {
            while (i < text.Length)
            {
                if (char.ToLowerInvariant(text[i]) == loweredTerm[s])
                {
                    if (++s == loweredTerm.Length)
                        return true;
                    i++;
                    break;
                }
                i++;
            }
            if (i == text.Length)
                return false;
        }
        return false;
    }

    static int MatchScore(string name, Request request)
    {
        if (request.Regex != null) return 3;
        int best = 5;
        foreach (var term in request.Terms)
        {
            if (term.Operator == TermOperator.NotContains) continue;
            int idx = name.IndexOf(term.Text, StringComparison.OrdinalIgnoreCase);
            if (term.Operator == TermOperator.Exact) best = Math.Min(best, 0);
            else if (idx == 0) best = Math.Min(best, 1);
            else if (idx > 0) best = Math.Min(best, 2);
            else best = Math.Min(best, 3);
        }
        return best;
    }

    // ------------------------------------------------------------------
    // Entry selection and searches
    // ------------------------------------------------------------------

    static List<AssemblyEntry> SelectEntries(string assemblyIds)
    {
        var all = Engine.GetEntriesSnapshot().ToList();
        if (string.IsNullOrWhiteSpace(assemblyIds))
            return all;
        var ids = new HashSet<int>();
        foreach (var part in assemblyIds.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (int.TryParse(part, out var id))
                ids.Add(id);
        }
        if (ids.Count == 0)
            return all;
        return all.Where(e => ids.Contains(e.Id)).ToList();
    }

    static bool InScope(TypeInfo type, Request request)
    {
        if (request.InNamespace != null)
        {
            if (request.InNamespace.Length == 0)
            {
                if (!string.IsNullOrEmpty(type.Namespace)) return false;
            }
            else if (!(type.Namespace ?? "").Contains(request.InNamespace, StringComparison.OrdinalIgnoreCase))
                return false;
        }
        return true;
    }

    static void SearchTypes(AssemblyEntry entry, Request request, Action<JsonObject, int> add)
    {
        foreach (var type in entry.TypeList)
        {
            if (!InScope(type, request)) continue;
            string candidate = BuildTypeSearchName(entry, type, request.FullNameSearch, request.OmitGenerics);
            if (!Matches(candidate, request)) continue;
            var item = InfoBuilder.TypeToJson(type);
            item["kind"] = "type";
            item["resultKind"] = "type";
            item["asmId"] = entry.Id;
            item["parent"] = string.IsNullOrEmpty(type.Namespace) ? "-" : type.Namespace;
            add(item, MatchScore(candidate, request));
        }
    }

    static void SearchMembers(AssemblyEntry entry, Request request, Action<JsonObject, int> add)
    {
        var index = InfoBuilder.GetMemberIndex(entry);
        if (index.Count == 0) return;
        bool wantMethod = request.Mode is "TM" or "M" or "MD";
        bool wantField = request.Mode is "TM" or "M" or "F";
        bool wantProperty = request.Mode is "TM" or "M" or "P";
        bool wantEvent = request.Mode is "TM" or "M" or "E";
        foreach (var sm in index)
        {
            if (sm.Kind == "method" && !wantMethod) continue;
            if (sm.Kind == "field" && !wantField) continue;
            if (sm.Kind == "property" && !wantProperty) continue;
            if (sm.Kind == "event" && !wantEvent) continue;
            if (!InScope(sm.Type, request)) continue;
            string candidate = BuildMemberSearchName(entry, sm, request.FullNameSearch, request.OmitGenerics);
            if (!Matches(candidate, request)) continue;
            var mi = InfoBuilder.ToMemberInfo(sm);
            var item = InfoBuilder.MemberToJson(sm.Type, mi);
            item["asmId"] = entry.Id;
            item["resultKind"] = "member";
            item["parent"] = (sm.Type.FullName.Length > 0 ? sm.Type.FullName : sm.Type.Label);
            item["namespace"] = sm.Type.Namespace;
            add(item, MatchScore(candidate, request));
        }
    }

    static void SearchNamespaces(AssemblyEntry entry, Request request, Action<JsonObject, int> add)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var type in entry.TypeList)
        {
            if (type.IsNested) continue;
            string ns = type.Namespace ?? "";
            if (seen.Add(ns)) counts[ns] = 0;
            counts[ns]++;
        }
        foreach (var ns in seen)
        {
            string display = string.IsNullOrEmpty(ns) ? "-" : ns;
            string candidate = display;
            bool match = request.Regex != null
                ? request.Regex.IsMatch(candidate)
                : Matches(candidate, request);
            if (!match) continue;
            var item = new JsonObject
            {
                ["kind"] = "namespace",
                ["resultKind"] = "namespace",
                ["asmId"] = entry.Id,
                ["token"] = 0,
                ["typeToken"] = 0,
                ["name"] = ns,
                ["label"] = display,
                ["fullName"] = display,
                ["ns"] = ns,
                ["icon"] = "Namespace",
                ["overlays"] = new JsonArray(),
                ["parent"] = entry.DisplayName,
                ["count"] = counts[ns]
            };
            add(item, MatchScore(candidate, request));
        }
    }

    static void SearchResources(AssemblyEntry entry, Request request, Action<JsonObject, int> add)
    {
        if (entry.InfoJson?["resources"] is not JsonArray resources) return;
        foreach (var node in resources)
        {
            if (node is not JsonObject r) continue;
            string name = r["name"]?.GetValue<string>() ?? "";
            if (!Matches(name, request)) continue;
            var item = new JsonObject
            {
                ["kind"] = "resource",
                ["resultKind"] = "resource",
                ["asmId"] = entry.Id,
                ["token"] = r["token"]?.DeepClone() ?? 0,
                ["rid"] = r["rid"]?.DeepClone() ?? 0,
                ["name"] = name,
                ["label"] = name,
                ["icon"] = r["icon"]?.GetValue<string>() ?? "Resource",
                ["overlays"] = new JsonArray(),
                ["parent"] = entry.DisplayName
            };
            add(item, MatchScore(name, request));
        }
    }

    static void SearchToken(List<AssemblyEntry> entries, Request request, Action<JsonObject, int> add)
    {
        if (request.Keywords.Count != 1)
            return;
        string raw = request.Keywords[0].Trim();
        if (raw.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            raw = raw.Substring(2);
        if (!int.TryParse(raw, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int token))
            return;
        int table = (token >> 24) & 0xFF;
        int rid = token & 0x00FFFFFF;
        if (rid <= 0) return;

        foreach (var entry in entries)
        {
            if (entry.InfoJson == null) continue;
            if (table == 0x02)
            {
                // TypeDef
                if (rid > entry.File.Metadata.TypeDefinitions.Count) continue;
                var handle = MetadataTokens.TypeDefinitionHandle(rid);
                int fullToken = MetadataTokens.GetToken(handle);
                if (!entry.TypesByToken.TryGetValue(fullToken, out var type)) continue;
                if (!InScope(type, request)) continue;
                var item = InfoBuilder.TypeToJson(type);
                item["kind"] = "type";
                item["resultKind"] = "type";
                item["asmId"] = entry.Id;
                item["parent"] = string.IsNullOrEmpty(type.Namespace) ? "-" : type.Namespace;
                add(item, 0);
            }
            else if (table is 0x04 or 0x06 or 0x14 or 0x17)
            {
                var index = InfoBuilder.GetMemberIndex(entry);
                foreach (var sm in index)
                {
                    if (sm.Token != token) continue;
                    if (!InScope(sm.Type, request)) continue;
                    var mi = InfoBuilder.ToMemberInfo(sm);
                    var item = InfoBuilder.MemberToJson(sm.Type, mi);
                    item["asmId"] = entry.Id;
                    item["resultKind"] = "member";
                    item["parent"] = sm.Type.FullName;
                    item["namespace"] = sm.Type.Namespace;
                    add(item, 0);
                }
            }
        }
    }

    static JsonObject AssemblyResult(AssemblyEntry entry, string fullName)
    {
        return new JsonObject
        {
            ["kind"] = "assembly",
            ["resultKind"] = "assembly",
            ["asmId"] = entry.Id,
            ["token"] = 0,
            ["name"] = entry.DisplayName,
            ["label"] = entry.DisplayName,
            ["fullName"] = fullName,
            ["icon"] = "Assembly",
            ["overlays"] = new JsonArray(),
            ["parent"] = ""
        };
    }

    // ------------------------------------------------------------------
    // Name construction following CSharpLanguage.GetEntityName
    // ------------------------------------------------------------------

    static string BuildTypeSearchName(AssemblyEntry entry, TypeInfo type, bool fullName, bool omitGenerics)
    {
        var parts = new List<string>();
        TypeInfo? current = type;
        while (current != null)
        {
            string part = current.Name;
            if (!omitGenerics)
            {
                var genericPart = TypeGenericSuffix(entry, current.Rid);
                part += genericPart;
            }
            parts.Add(part);
            if (!fullName || current.DeclaringToken == 0)
                break;
            entry.TypesByToken.TryGetValue(current.DeclaringToken, out current);
        }
        parts.Reverse();
        string name = string.Join(".", parts);
        if (fullName && !string.IsNullOrEmpty(type.Namespace))
            name = type.Namespace + "." + name;
        return name;
    }

    static string TypeGenericSuffix(AssemblyEntry entry, int typeRid)
    {
        try
        {
            var handle = MetadataTokens.TypeDefinitionHandle(typeRid);
            var md = entry.File.Metadata.GetTypeDefinition(handle);
            string metadataName = entry.File.Metadata.GetString(md.Name);
            int ownCount = GetArity(metadataName);
            var genericParams = md.GetGenericParameters();
            if (ownCount <= 0 || genericParams.Count == 0)
                return "";
            var names = new List<string>();
            int first = genericParams.Count - ownCount;
            for (int i = Math.Max(0, first); i < genericParams.Count; i++)
                names.Add(entry.File.Metadata.GetString(entry.File.Metadata.GetGenericParameter(genericParams[i]).Name));
            return names.Count > 0 ? "<" + string.Join(",", names) + ">" : "";
        }
        catch
        {
            return "";
        }
    }

    static int GetArity(string metadataName)
    {
        int tick = metadataName.LastIndexOf('`');
        if (tick > 0 && tick < metadataName.Length - 1 && int.TryParse(metadataName.AsSpan(tick + 1), out var arity))
            return arity;
        return 0;
    }

    static string BuildMemberSearchName(AssemblyEntry entry, SearchMember sm, bool fullName, bool omitGenerics)
    {
        string typeName = BuildTypeSearchName(entry, sm.Type, fullName, omitGenerics);
        string memberName = sm.Name;
        switch (sm.Kind)
        {
            case "method":
                try
                {
                    var handle = (MethodDefinitionHandle)sm.Entity.MetadataToken;
                    var md = entry.File.Metadata.GetMethodDefinition(handle);
                    if (memberName is ".ctor" or ".cctor")
                    {
                        memberName = sm.Type.Name;
                    }
                    else if (memberName == "Finalize")
                    {
                        var flags = md.Attributes;
                        const System.Reflection.MethodAttributes finalizerAttrs =
                            System.Reflection.MethodAttributes.Virtual | System.Reflection.MethodAttributes.Family | System.Reflection.MethodAttributes.HideBySig;
                        if ((flags & finalizerAttrs) == finalizerAttrs)
                            memberName = "~" + sm.Type.Name;
                    }
                    else if (!omitGenerics)
                    {
                        var genericParams = md.GetGenericParameters();
                        if (genericParams.Count > 0)
                        {
                            var names = new List<string>();
                            foreach (var gpHandle in genericParams)
                                names.Add(entry.File.Metadata.GetString(entry.File.Metadata.GetGenericParameter(gpHandle).Name));
                            memberName += "<" + string.Join(",", names) + ">";
                        }
                    }
                }
                catch { }
                break;
        }
        return fullName ? typeName + "." + memberName : memberName;
    }
}
