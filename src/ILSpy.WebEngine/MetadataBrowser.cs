using System.Collections;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Resources;
using System.Text;
using System.Text.Json.Nodes;
using ICSharpCode.ILSpyX.Metadata;

namespace ILSpyWeb;

/// <summary>
/// Metadata browser support: PE header summary, ECMA-335 table list and dumps (through
/// ILSpyX's MetadataTableDumper), plus embedded resource decoding.
/// </summary>
public static class MetadataBrowser
{
    // Same tables as ILSpyX's MetadataTableDumper (Cor tables + portable PDB tables).
    static readonly TableIndex[] supportedTables =
    {
        TableIndex.Module, TableIndex.TypeRef, TableIndex.TypeDef, TableIndex.FieldPtr,
        TableIndex.Field, TableIndex.MethodPtr, TableIndex.MethodDef, TableIndex.ParamPtr,
        TableIndex.Param, TableIndex.InterfaceImpl, TableIndex.MemberRef, TableIndex.Constant,
        TableIndex.CustomAttribute, TableIndex.FieldMarshal, TableIndex.DeclSecurity,
        TableIndex.ClassLayout, TableIndex.FieldLayout, TableIndex.StandAloneSig,
        TableIndex.EventMap, TableIndex.EventPtr, TableIndex.Event, TableIndex.PropertyMap,
        TableIndex.PropertyPtr, TableIndex.Property, TableIndex.MethodSemantics,
        TableIndex.MethodImpl, TableIndex.ModuleRef, TableIndex.TypeSpec, TableIndex.ImplMap,
        TableIndex.FieldRva, TableIndex.Assembly, TableIndex.AssemblyRef, TableIndex.File,
        TableIndex.ExportedType, TableIndex.ManifestResource, TableIndex.NestedClass,
        TableIndex.GenericParam, TableIndex.MethodSpec, TableIndex.GenericParamConstraint,
        TableIndex.Document, TableIndex.MethodDebugInformation, TableIndex.LocalScope,
        TableIndex.LocalVariable, TableIndex.LocalConstant, TableIndex.ImportScope,
        TableIndex.StateMachineMethod, TableIndex.CustomDebugInformation,
    };

    public static string GetMetadata(AssemblyEntry entry)
    {
        var root = new JsonObject
        {
            ["ok"] = true,
            ["id"] = entry.Id,
            ["fileName"] = entry.FileName,
            ["fileSize"] = entry.Bytes.Length
        };
        try
        {
            var pe = entry.File;
            var metadata = pe.Metadata;
            var headers = pe.Reader.PEHeaders;
            var coff = headers.CoffHeader;
            var peHeader = headers.PEHeader;
            var cor = headers.CorHeader;

            var peObj = new JsonObject
            {
                ["machine"] = coff.Machine.ToString(),
                ["machineDisplay"] = PeHelpers.GetMachineLabel(coff.Machine),
                ["characteristics"] = coff.Characteristics.ToString(),
                ["characteristicsHex"] = "0x" + ((int)coff.Characteristics).ToString("X4"),
                ["timeDateStamp"] = "0x" + unchecked((uint)coff.TimeDateStamp).ToString("X8"),
                ["numberOfSections"] = coff.NumberOfSections,
                ["sizeOfOptionalHeader"] = coff.SizeOfOptionalHeader,
                ["coffHeaderStartOffset"] = headers.CoffHeaderStartOffset,
                ["peHeaderStartOffset"] = headers.PEHeaderStartOffset,
                ["corHeaderStartOffset"] = headers.CorHeaderStartOffset,
                ["isCoffOnly"] = headers.IsCoffOnly
            };

            var dos = new JsonObject();
            try
            {
                var raw = entry.Bytes;
                if (raw.Length >= 64 && raw[0] == (byte)'M' && raw[1] == (byte)'Z')
                {
                    dos["magic"] = "MZ";
                    dos["bytesOnLastPage"] = ReadU16(raw, 2);
                    dos["pagesInFile"] = ReadU16(raw, 4);
                    dos["relocations"] = ReadU16(raw, 6);
                    dos["headerSizeInParagraphs"] = ReadU16(raw, 8);
                    dos["minExtraParagraphs"] = ReadU16(raw, 10);
                    dos["maxExtraParagraphs"] = ReadU16(raw, 12);
                    dos["initialSS"] = "0x" + ReadU16(raw, 14).ToString("X4");
                    dos["initialSP"] = "0x" + ReadU16(raw, 16).ToString("X4");
                    dos["checksum"] = "0x" + ReadU16(raw, 18).ToString("X4");
                    dos["initialIP"] = "0x" + ReadU16(raw, 20).ToString("X4");
                    dos["initialCS"] = "0x" + ReadU16(raw, 22).ToString("X4");
                    dos["relocationTableOffset"] = "0x" + ReadU16(raw, 24).ToString("X4");
                    dos["overlayNumber"] = ReadU16(raw, 26);
                    dos["oemId"] = ReadU16(raw, 36);
                    dos["oemInfo"] = ReadU16(raw, 38);
                    dos["peHeaderOffset"] = "0x" + ReadU32(raw, 60).ToString("X8");
                }
                else
                {
                    dos["magic"] = "none";
                }
            }
            catch { }
            peObj["dos"] = dos;

            if (peHeader != null)
            {
                peObj["magic"] = peHeader.Magic.ToString();
                peObj["linkerVersion"] = peHeader.MajorLinkerVersion + "." + peHeader.MinorLinkerVersion;
                peObj["imageBase"] = "0x" + peHeader.ImageBase.ToString("X");
                peObj["sectionAlignment"] = "0x" + peHeader.SectionAlignment.ToString("X");
                peObj["fileAlignment"] = "0x" + peHeader.FileAlignment.ToString("X");
                peObj["entryPointRva"] = "0x" + peHeader.AddressOfEntryPoint.ToString("X8");
                peObj["sizeOfImage"] = peHeader.SizeOfImage;
                peObj["sizeOfHeaders"] = peHeader.SizeOfHeaders;
                peObj["subsystem"] = peHeader.Subsystem.ToString();
                peObj["dllCharacteristics"] = peHeader.DllCharacteristics.ToString();
                peObj["dllCharacteristicsHex"] = "0x" + ((int)peHeader.DllCharacteristics).ToString("X4");
                peObj["checksum"] = "0x" + peHeader.CheckSum.ToString("X8");
            }

            var sections = new JsonArray();
            try
            {
                foreach (var s in headers.SectionHeaders)
                {
                    sections.Add(new JsonObject
                    {
                        ["name"] = s.Name ?? "",
                        ["virtualAddress"] = "0x" + s.VirtualAddress.ToString("X8"),
                        ["virtualSize"] = s.VirtualSize,
                        ["rawSize"] = s.SizeOfRawData,
                        ["rawPointer"] = "0x" + s.PointerToRawData.ToString("X8"),
                        ["characteristics"] = "0x" + ((int)s.SectionCharacteristics).ToString("X8")
                    });
                }
            }
            catch { }
            peObj["sections"] = sections;

            var dirs = new JsonArray();
            try
            {
                if (peHeader != null)
                {
                    void AddDir(int index, DirectoryEntry d)
                    {
                        dirs.Add(new JsonObject
                        {
                            ["index"] = index,
                            ["name"] = DirectoryName(index),
                            ["virtualAddress"] = "0x" + d.RelativeVirtualAddress.ToString("X8"),
                            ["size"] = d.Size
                        });
                    }
                    AddDir(0, peHeader.ExportTableDirectory);
                    AddDir(1, peHeader.ImportTableDirectory);
                    AddDir(2, peHeader.ResourceTableDirectory);
                    AddDir(3, peHeader.ExceptionTableDirectory);
                    AddDir(4, peHeader.CertificateTableDirectory);
                    AddDir(5, peHeader.BaseRelocationTableDirectory);
                    AddDir(6, peHeader.DebugTableDirectory);
                    AddDir(7, default);
                    AddDir(8, peHeader.GlobalPointerTableDirectory);
                    AddDir(9, peHeader.ThreadLocalStorageTableDirectory);
                    AddDir(10, peHeader.LoadConfigTableDirectory);
                    AddDir(11, peHeader.BoundImportTableDirectory);
                    AddDir(12, peHeader.ImportAddressTableDirectory);
                    AddDir(13, peHeader.DelayImportTableDirectory);
                    AddDir(14, peHeader.CorHeaderTableDirectory);
                    AddDir(15, default);
                }
            }
            catch { }
            peObj["dataDirectories"] = dirs;

            if (cor != null)
            {
                var cli = new JsonObject
                {
                    ["flags"] = cor.Flags.ToString(),
                    ["flagsHex"] = "0x" + ((int)cor.Flags).ToString("X8"),
                    ["entryPointToken"] = "0x" + cor.EntryPointTokenOrRelativeVirtualAddress.ToString("X8"),
                    ["majorRuntimeVersion"] = cor.MajorRuntimeVersion,
                    ["minorRuntimeVersion"] = cor.MinorRuntimeVersion,
                    ["metadataDirectoryRva"] = "0x" + cor.MetadataDirectory.RelativeVirtualAddress.ToString("X8"),
                    ["metadataDirectorySize"] = cor.MetadataDirectory.Size,
                    ["resourcesDirectoryRva"] = "0x" + cor.ResourcesDirectory.RelativeVirtualAddress.ToString("X8"),
                    ["resourcesDirectorySize"] = cor.ResourcesDirectory.Size,
                    ["strongNameSignatureRva"] = "0x" + cor.StrongNameSignatureDirectory.RelativeVirtualAddress.ToString("X8"),
                    ["strongNameSignatureSize"] = cor.StrongNameSignatureDirectory.Size,
                    ["ilOnly"] = (cor.Flags & CorFlags.ILOnly) != 0,
                    ["requires32Bit"] = (cor.Flags & CorFlags.Requires32Bit) != 0,
                    ["prefers32Bit"] = (cor.Flags & CorFlags.Prefers32Bit) != 0,
                    ["strongNameSigned"] = (cor.Flags & CorFlags.StrongNameSigned) != 0
                };
                peObj["cli"] = cli;
            }

            peObj["metadataVersion"] = SafeGet(() => metadata.MetadataVersion);
            peObj["metadataKind"] = SafeGet(() => metadata.MetadataKind.ToString());
            peObj["metadataStartOffset"] = pe.Reader.PEHeaders.MetadataStartOffset;
            peObj["metadataSize"] = pe.Reader.PEHeaders.MetadataSize;
            peObj["isAssembly"] = SafeGetBool(() => metadata.IsAssembly);
            peObj["mvid"] = SafeGet(() => metadata.GetGuid(metadata.GetModuleDefinition().Mvid).ToString());

            var debug = new JsonArray();
            try
            {
                foreach (var d in pe.Reader.ReadDebugDirectory())
                {
                    debug.Add(new JsonObject
                    {
                        ["type"] = d.Type.ToString(),
                        ["majorVersion"] = d.MajorVersion,
                        ["minorVersion"] = d.MinorVersion,
                        ["stamp"] = "0x" + d.Stamp.ToString("X8"),
                        ["dataSize"] = d.DataSize,
                        ["dataRva"] = "0x" + d.DataRelativeVirtualAddress.ToString("X8")
                    });
                }
            }
            catch { }
            peObj["debugDirectory"] = debug;

            root["pe"] = peObj;

            var tables = new JsonArray();
            foreach (var table in supportedTables)
            {
                int rows = 0;
                try { rows = metadata.GetTableRowCount(table); } catch { rows = 0; }
                int number = (int)table;
                tables.Add(new JsonObject
                {
                    ["name"] = table.ToString(),
                    ["number"] = number,
                    ["hex"] = "0x" + number.ToString("X2"),
                    ["rows"] = rows,
                    ["tokenPrefix"] = "0x" + (number << 24).ToString("X8"),
                    ["isDebug"] = MetadataTableDumper.IsDebugTable(table)
                });
            }
            root["tables"] = tables;

            var heaps = new JsonArray();
            foreach (var (name, index) in new[]
            {
                ("#Strings", HeapIndex.String),
                ("#US", HeapIndex.UserString),
                ("#Blob", HeapIndex.Blob),
                ("#GUID", HeapIndex.Guid)
            })
            {
                long size = -1;
                try { size = metadata.GetHeapSize(index); } catch { }
                heaps.Add(new JsonObject { ["name"] = name, ["size"] = size });
            }
            root["heaps"] = heaps;
        }
        catch (Exception ex)
        {
            root["ok"] = false;
            root["error"] = ex.GetType().Name + ": " + ex.Message;
        }
        return root.ToJsonString();
    }

    static ushort ReadU16(byte[] data, int offset)
        => (ushort)(data[offset] | (data[offset + 1] << 8));

    static uint ReadU32(byte[] data, int offset)
        => (uint)(data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24));

    static string DirectoryName(int index) => index switch
    {
        0 => "Export",
        1 => "Import",
        2 => "Resource",
        3 => "Exception",
        4 => "Certificate",
        5 => "BaseRelocation",
        6 => "Debug",
        7 => "Architecture",
        8 => "GlobalPointer",
        9 => "TLS",
        10 => "LoadConfig",
        11 => "BoundImport",
        12 => "IAT",
        13 => "DelayImport",
        14 => "ClrRuntimeHeader",
        15 => "Reserved",
        _ => "Directory" + index
    };

    public static string DumpMetadataTable(AssemblyEntry entry, string tableName)
    {
        try
        {
            if (!MetadataTableDumper.TryParseTableName(tableName ?? "", out var table))
            {
                return new JsonObject
                {
                    ["error"] = "Unsupported metadata table: " + tableName
                }.ToJsonString();
            }
            using var sw = new StringWriter();
            MetadataTableDumper.DumpTable(entry.File, sw, table, asJson: true);
            return sw.ToString();
        }
        catch (MetadataTableDumper.NoPortableDebugMetadataException ex)
        {
            return new JsonObject { ["error"] = ex.Message }.ToJsonString();
        }
        catch (Exception ex)
        {
            return new JsonObject { ["error"] = ex.GetType().Name + ": " + ex.Message }.ToJsonString();
        }
    }

    // ------------------------------------------------------------------
    // Resources
    // ------------------------------------------------------------------

    public static bool TryGetResource(AssemblyEntry entry, int token, out string name, out byte[]? bytes, out string? error)
    {
        name = "";
        bytes = null;
        error = null;
        try
        {
            int rid = token & 0x00FFFFFF;
            if (rid < 1 || rid > entry.File.Resources.Length)
            {
                error = "Resource token 0x" + token.ToString("X8") + " was not found.";
                return false;
            }
            var res = entry.File.Resources[rid - 1];
            name = res.Name;
            using var stream = res.TryOpenStream();
            if (stream == null)
            {
                error = "The resource is not embedded in this file (" + res.ResourceType + ").";
                return false;
            }
            using var ms = new MemoryStream();
            stream.CopyTo(ms);
            bytes = ms.ToArray();
            return true;
        }
        catch (Exception ex)
        {
            error = ex.GetType().Name + ": " + ex.Message;
            return false;
        }
    }

    public static string GetResourceText(AssemblyEntry entry, int token)
    {
        if (!TryGetResource(entry, token, out var name, out var bytes, out var error) || bytes == null)
            return "// " + (error ?? "Resource could not be read.");

        var sb = new StringBuilder();
        if (name.EndsWith(".resources", StringComparison.OrdinalIgnoreCase))
        {
            return DecodeResourcesFile(name, bytes);
        }

        if (TryDecodeText(bytes, out var text))
        {
            return text;
        }

        sb.AppendLine("// Binary resource: " + name + " (" + bytes.Length.ToString("N0") + " bytes)");
        sb.AppendLine("// Use the Download button to save the original bytes.");
        return sb.ToString();
    }

    static string DecodeResourcesFile(string name, byte[] bytes)
    {
        var sb = new StringBuilder();
        sb.AppendLine("// .resources container: " + name + " (" + bytes.Length.ToString("N0") + " bytes)");
        try
        {
            using var ms = new MemoryStream(bytes);
            using var reader = new ResourceReader(ms);
            var enumerator = reader.GetEnumerator();
            int count = 0;
            while (true)
            {
                bool moved;
                try { moved = enumerator.MoveNext(); }
                catch (Exception ex)
                {
                    sb.AppendLine("// Stopped while reading entries: " + ex.GetType().Name + ": " + ex.Message);
                    break;
                }
                if (!moved) break;
                count++;
                string key = Convert.ToString(enumerator.Key) ?? "";
                object? value = null;
                try { value = enumerator.Value; } catch (Exception ex) { sb.AppendLine("// [" + key + "] <unreadable: " + ex.Message + ">"); continue; }
                sb.AppendLine();
                sb.AppendLine("// [" + key + "] " + (value == null ? "null" : value.GetType().FullName));
                switch (value)
                {
                    case null:
                        break;
                    case string s:
                        sb.AppendLine(s.Length > 20000 ? s.Substring(0, 20000) + "\n// ... (truncated)" : s);
                        break;
                    case byte[] b:
                        sb.AppendLine("// byte[] (" + b.Length.ToString("N0") + " bytes) " + PreviewBytes(b, 48));
                        break;
                    case Stream s:
                        sb.AppendLine("// Stream (" + (s.CanSeek ? s.Length.ToString("N0") + " bytes" : "non-seekable") + ")");
                        break;
                    default:
                        try
                        {
                            string valueText = Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? "";
                            sb.AppendLine(valueText.Length > 4000 ? valueText.Substring(0, 4000) + "..." : valueText);
                        }
                        catch
                        {
                            sb.AppendLine("// (value cannot be shown)");
                        }
                        break;
                }
            }
            if (count == 0)
                sb.AppendLine("// No entries were found in this .resources container.");
        }
        catch (Exception ex)
        {
            sb.AppendLine("// Could not decode this .resources container: " + ex.GetType().Name + ": " + ex.Message);
            sb.AppendLine("// Use the Download button to save the original bytes.");
        }
        return sb.ToString();
    }

    static string PreviewBytes(byte[] bytes, int max)
    {
        int n = Math.Min(bytes.Length, max);
        var sb = new StringBuilder();
        for (int i = 0; i < n; i++)
            sb.Append(bytes[i].ToString("x2"));
        if (bytes.Length > n) sb.Append("...");
        return sb.ToString();
    }

    static bool TryDecodeText(byte[] bytes, out string text)
    {
        text = "";
        if (bytes.Length == 0)
            return false;
        try
        {
            var encoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
            int offset = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF ? 3 : 0;
            string decoded = encoding.GetString(bytes, offset, bytes.Length - offset);
            int suspicious = 0;
            foreach (char c in decoded)
            {
                if (c == '\0') { suspicious = int.MaxValue; break; }
                if (char.IsControl(c) && c != '\r' && c != '\n' && c != '\t') suspicious++;
            }
            if (suspicious > Math.Max(2, decoded.Length / 100))
                return false;
            text = decoded;
            return true;
        }
        catch
        {
            return false;
        }
    }

    static string SafeGet(Func<string> f) { try { return f() ?? ""; } catch { return ""; } }
    static bool SafeGetBool(Func<bool> f) { try { return f(); } catch { return false; } }
}
