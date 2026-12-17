using System.Globalization;
using System.Text.Json;
using ICSharpCode.Decompiler;
using CSharpLanguageVersion = ICSharpCode.Decompiler.CSharp.LanguageVersion;

namespace ILSpyWeb;

/// <summary>
/// Turns the options JSON sent by the browser into real ILSpy DecompilerSettings.
/// Unknown fields are ignored so the UI and engine can evolve independently.
/// </summary>
public static class SettingsFactory
{
    public static DecompilerSettings Create(string? optionsJson)
    {
        DecompilerSettings settings;
        try
        {
            using var doc = string.IsNullOrWhiteSpace(optionsJson)
                ? JsonDocument.Parse("{}")
                : JsonDocument.Parse(optionsJson);
            var root = doc.RootElement;

            settings = new DecompilerSettings(ParseLanguageVersion(GetString(root, "csharpVersion")));

            ApplyBool(root, "showXmlDocumentation", v => settings.ShowXmlDocumentation = v);
            ApplyBool(root, "foldBraces", v => settings.FoldBraces = v);
            ApplyBool(root, "expandMemberDefinitions", v => settings.ExpandMemberDefinitions = v);
            ApplyBool(root, "alwaysShowEnumMemberValues", v => settings.AlwaysShowEnumMemberValues = v);
            ApplyBool(root, "showDebugInfo", v => settings.ShowDebugInfo = v);
            ApplyBool(root, "expandUsingDeclarations", v => settings.ExpandUsingDeclarations = v);
            ApplyBool(root, "decompileAnonymousMethodsLambdas", v => settings.AnonymousMethods = v);
            ApplyBool(root, "decompileAsyncMethods", v => settings.AsyncAwait = v);
            ApplyBool(root, "decompileEnumeratorsYieldReturn", v => settings.YieldReturn = v);
            ApplyBool(root, "decompileExpressionTrees", v => settings.ExpressionTrees = v);
            ApplyBool(root, "decompileAutomaticProperties", v => settings.AutomaticProperties = v);
            ApplyBool(root, "decompileAutomaticEvents", v => settings.AutomaticEvents = v);
            ApplyBool(root, "removeDeadCode", v => settings.RemoveDeadCode = v);
            ApplyBool(root, "removeDeadStores", v => settings.RemoveDeadStores = v);
            ApplyBool(root, "useSdkStyleProjectFormat", v => settings.UseSdkStyleProjectFormat = v);
            ApplyBool(root, "useNestedDirectoriesForNamespaces", v => settings.UseNestedDirectoriesForNamespaces = v);
        }
        catch (JsonException)
        {
            settings = new DecompilerSettings();
        }
        return settings;
    }

    static CSharpLanguageVersion ParseLanguageVersion(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return CSharpLanguageVersion.Latest;
        // The UI sends the enum key (for example "CSharp14_0" or "Latest"); accept
        // "14.0" and "14" as well so hand-written option JSON is convenient.
        if (Enum.TryParse<CSharpLanguageVersion>(value, ignoreCase: true, out var parsed))
            return parsed;
        var normalized = value.Trim().TrimStart('C', 'c', '#', ' ');
        normalized = normalized.Replace(".", "_").Replace(" ", "");
        if (!normalized.Contains('_'))
        {
            // C# 7.3 -> CSharp7_3, C# 8.0 -> CSharp8_0, C# 14.0 -> CSharp14_0
            if (decimal.TryParse(value.Replace("C#", "").Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var num))
            {
                var s = num.ToString("0.0#", CultureInfo.InvariantCulture).Replace('.', '_');
                normalized = "CSharp" + s;
            }
        }
        if (Enum.TryParse<CSharpLanguageVersion>("CSharp" + normalized, ignoreCase: true, out parsed))
            return parsed;
        if (Enum.TryParse<CSharpLanguageVersion>(normalized, ignoreCase: true, out parsed))
            return parsed;
        return CSharpLanguageVersion.Latest;
    }

    static string? GetString(JsonElement root, string name)
        => root.ValueKind == JsonValueKind.Object && root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String
            ? el.GetString()
            : null;

    static bool TryGetBool(JsonElement root, string name, out bool value)
    {
        value = false;
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty(name, out var el))
            return false;
        if (el.ValueKind == JsonValueKind.True) { value = true; return true; }
        if (el.ValueKind == JsonValueKind.False) { value = false; return true; }
        return false;
    }

    static void ApplyBool(JsonElement root, string name, Action<bool> setter)
    {
        if (TryGetBool(root, name, out var v))
            setter(v);
    }
}
