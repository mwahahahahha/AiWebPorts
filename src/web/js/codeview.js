// CodeMirror 6 based read-only code view with C# and IL syntax highlighting.
// Colors come from CSS variables that mirror ILSpy's light/dark syntax palettes.
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, drawSelection, dropCursor
} from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import {
  HighlightStyle, syntaxHighlighting, StreamLanguage, bracketMatching, foldGutter,
  foldKeymap, foldService, indentOnInput, codeFolding
} from '@codemirror/language';
import { search, openSearchPanel, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { csharp } from '@replit/codemirror-lang-csharp';
import { copyText } from './util.js';

// ---------------------------------------------------------------------------
// Syntax colors (CSS variables defined in styles.css for light and dark)
// ---------------------------------------------------------------------------

const ilspyHighlightStyle = HighlightStyle.define([
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: 'var(--syn-comment)' },
  { tag: [tags.keyword, tags.definitionKeyword, tags.moduleKeyword, tags.operatorKeyword, tags.modifier], color: 'var(--syn-keyword)', fontWeight: 'var(--syn-weight-keyword)' },
  { tag: [tags.controlKeyword, tags.controlOperator], color: 'var(--syn-control)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--syn-bool)' },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.typeOperator], color: 'var(--syn-type)' },
  { tag: [tags.standard(tags.typeName)], color: 'var(--syn-type)' },
  { tag: [tags.number, tags.integer, tags.float], color: 'var(--syn-number)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.escape], color: 'var(--syn-string)' },
  { tag: [tags.character], color: 'var(--syn-char)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--syn-method)', fontWeight: 'var(--syn-weight-method)' },
  { tag: [tags.definition(tags.function(tags.variableName)), tags.definition(tags.function(tags.propertyName))], color: 'var(--syn-method)', fontWeight: 'var(--syn-weight-method)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--syn-field)' },
  { tag: [tags.variableName, tags.definition(tags.variableName)], color: 'var(--syn-variable)' },
  { tag: [tags.labelName], color: 'var(--syn-label)' },
  { tag: [tags.annotation, tags.meta, tags.processingInstruction], color: 'var(--syn-attr)' },
  { tag: [tags.operator, tags.punctuation, tags.bracket, tags.separator, tags.derefOperator], color: 'var(--syn-punct)' },
  { tag: tags.invalid, color: 'var(--syn-invalid)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.link, textDecoration: 'underline' }
]);

// ---------------------------------------------------------------------------
// IL (ilasm-style disassembly) stream language
// ---------------------------------------------------------------------------

const IL_KEYWORDS = new Set(`
add add.ovf add.ovf.un and arglist beq beq.s bge bge.s bge.un bge.un.s bgt bgt.s bgt.un bgt.un.s
ble ble.s ble.un ble.un.s blt blt.s blt.un blt.un.s bne.un bne.un.s box br br.s brfalse brfalse.s
brtrue brtrue.s break call calli callvirt castclass ceq cgt cgt.un ckfinite clt clt.un constrained
conv.i conv.i1 conv.i2 conv.i4 conv.i8 conv.ovf.i conv.ovf.i.un conv.ovf.i1 conv.ovf.i1.un conv.ovf.i2
conv.ovf.i2.un conv.ovf.i4 conv.ovf.i4.un conv.ovf.i8 conv.ovf.i8.un conv.ovf.u conv.ovf.u.un
conv.ovf.u1 conv.ovf.u1.un conv.ovf.u2 conv.ovf.u2.un conv.ovf.u4 conv.ovf.u4.un conv.ovf.u8 conv.ovf.u8.un
conv.r.un conv.r4 conv.r8 conv.u conv.u1 conv.u2 conv.u4 conv.u8 cpblk cpobj div div.un dup endfilter
endfinally initblk initobj isinst jmp ldarg ldarg.0 ldarg.1 ldarg.2 ldarg.3 ldarg.s ldarga ldarga.s
ldc.i4 ldc.i4.0 ldc.i4.1 ldc.i4.2 ldc.i4.3 ldc.i4.4 ldc.i4.5 ldc.i4.6 ldc.i4.7 ldc.i4.8 ldc.i4.M1
ldc.i4.s ldc.i8 ldc.r4 ldc.r8 ldelem ldelem.i ldelem.i1 ldelem.i2 ldelem.i4 ldelem.i8 ldelem.r4
ldelem.r8 ldelem.ref ldelema ldfld ldflda ldftn ldind.i ldind.i1 ldind.i2 ldind.i4 ldind.i8 ldind.r4
ldind.r8 ldind.ref ldind.u1 ldind.u2 ldind.u4 ldlen ldloc ldloc.0 ldloc.1 ldloc.2 ldloc.3 ldloc.s
ldloca ldloca.s ldnull ldobj ldsfld ldsflda ldstr ldtoken ldvirtftn leave leave.s localloc mkrefany mul
mul.ovf mul.ovf.un neg newarr newobj nop not or pop refanytype refanyval rem rem.un ret rethrow shl shr
shr.un sizeof starg starg.s stelem stelem.i stelem.i1 stelem.i2 stelem.i4 stelem.i8 stelem.r4 stelem.r8
stelem.ref stfld stind.i stind.i1 stind.i2 stind.i4 stind.i8 stind.r4 stind.r8 stind.ref stloc stloc.0
stloc.1 stloc.2 stloc.3 stloc.s stobj sub sub.ovf sub.ovf.un switch tail. throw unbox unbox.any volatile.
xor
`.trim().split(/\s+/));

const IL_DIRECTIVES = new Set([
  '.assembly', '.module', '.class', '.method', '.field', '.property', '.event', '.data', '.methodspec',
  '.locals', '.maxstack', '.entrypoint', '.custom', '.namespace', '.publickey', '.publickeytoken', '.hash',
  '.ver', '.subsystem', '.corflags', '.typedef', '.typeref', '.methodref', '.fieldref', '.memberref',
  '.typespec', '.signature', '.line', '.language', '.try', '.handler', '.try', '.catch', '.finally',
  '.filter', '.fault', '.export', '.file', '.manifestres', '.mresource', '.assembly extern', '.override',
  '.param', '.pack', '.size', '.zero', '.float32', '.float64', '.int8', '.int16', '.int32', '.int64'
]);

const ilLanguage = StreamLanguage.define({
  name: 'il',
  startState() {
    return { inBlockComment: false };
  },
  token(stream, state) {
    if (state.inBlockComment) {
      if (stream.skipTo('*/')) {
        stream.match('*/');
        state.inBlockComment = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.inBlockComment = true;
      return 'comment';
    }
    if (stream.match('"')) {
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') { stream.next(); continue; }
        if (ch === '"') break;
      }
      return 'string';
    }
    if (stream.match("'")) {
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') { stream.next(); continue; }
        if (ch === "'") break;
      }
      return 'string';
    }
    if (stream.match(/^IL_[0-9a-fA-F]{4}\b/)) return 'labelName';
    if (stream.match(/^[+-]?0x[0-9a-fA-F]+/)) return 'number';
    if (stream.match(/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return 'number';
    if (stream.match(/^\.[A-Za-z_][A-Za-z0-9_.]*/)) return 'keyword';
    if (stream.match(/^[A-Za-z_$@<>][A-Za-z0-9_$`@<>.#/|-]*/)) {
      const word = stream.current();
      if (IL_KEYWORDS.has(word) || IL_DIRECTIVES.has(word)) return 'keyword';
      if (/^(class|valuetype|native|interface|enum|struct|delegate|object|string|int8|int16|int32|int64|uint8|uint16|uint32|uint64|float32|float64|bool|char|typedref|void|unsigned|private|public|protected|static|abstract|virtual|sealed|hidebysig|specialname|rtspecialname|instance|explicit|ansi|auto|beforefieldinit|serializable|nested|famorassem|famandassem|assembly|family|final|initonly|literal|sequential|pinvokeimpl|marshall|cil|managed|unmanaged|forwarder|preservesig|runtime|synchronized|noinlining|aggressiveinlining|nooptimization|internalcall|default|modreq|modopt)$/.test(word)) return 'keyword';
      if (/^(System\.[A-Za-z0-9_.`]+|\[[^\]]+\][A-Za-z0-9_.`]+|[A-Z][A-Za-z0-9_`]*)$/.test(word) && stream.peek() === '(') return 'function';
      return 'variable';
    }
    if (stream.match(/^[{}()[\]:,;=]/)) return 'punctuation';
    stream.next();
    return null;
  },
  languageData: {
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } }
  },
  tokenTable: {
    keyword: tags.keyword,
    comment: tags.comment,
    string: tags.string,
    number: tags.number,
    labelName: tags.labelName,
    function: tags.function(tags.variableName),
    variable: tags.variableName,
    punctuation: tags.punctuation
  }
});

// ---------------------------------------------------------------------------
// Simple brace-based folding for C# and IL
// ---------------------------------------------------------------------------

function findBraceFold(state, lineStart, lineEnd) {
  const openLine = state.doc.lineAt(lineStart);
  const trimmed = openLine.text.trimEnd();
  if (!trimmed.endsWith('{')) return null;
  const text = state.doc.sliceString(openLine.from, state.doc.length);
  let depth = 0;
  let i = 0;
  let lineComment = false;
  let blockComment = false;
  let string = false;
  let verbatim = false;
  let character = false;
  let escape = false;
  for (; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (string) {
      if (escape) { escape = false; continue; }
      if (ch === '\\' && !verbatim) { escape = true; continue; }
      if (ch === '"') {
        if (verbatim && next === '"') { i++; continue; }
        string = false;
      }
      continue;
    }
    if (character) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === "'") character = false;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"') {
      const prevChars = text.slice(Math.max(0, i - 2), i);
      verbatim = prevChars === '@"' || text[i - 1] === '@';
      string = true;
      continue;
    }
    if (ch === "'") { character = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const closePos = openLine.from + i;
        const closeLine = state.doc.lineAt(closePos);
        if (closeLine.number > openLine.number) {
          return { from: openLine.to, to: closeLine.to };
        }
        return null;
      }
    }
  }
  return null;
}

const braceFoldService = foldService.of((state, lineStart) => findBraceFold(state, lineStart, 0));

// ---------------------------------------------------------------------------
// Theme / setup
// ---------------------------------------------------------------------------

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--editor-bg)',
    color: 'var(--editor-fg)',
    fontSize: 'var(--editor-font-size, 13px)'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--editor-font)',
    lineHeight: '1.5',
    overflow: 'auto',
    backgroundColor: 'var(--editor-bg)'
  },
  '.cm-content': {
    padding: '5px 0 28px 0',
    caretColor: 'var(--editor-fg)'
  },
  '.cm-line': { padding: '0 12px 0 5px' },
  '.cm-gutters': {
    backgroundColor: 'var(--editor-bg)',
    color: 'var(--editor-gutter-fg)',
    border: 'none',
    borderRight: '1px solid var(--editor-gutter-border)'
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 8px 0 10px',
    minWidth: '34px',
    cursor: 'default'
  },
  '.cm-activeLine': { backgroundColor: 'var(--editor-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--editor-active-line)', color: 'var(--editor-fg)' },
  '.cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--editor-selection) !important'
  },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--editor-selection) !important'
  },
  '.cm-selectionMatch': { backgroundColor: 'var(--editor-match)' },
  '.cm-foldGutter .cm-gutterElement': {
    color: 'var(--editor-gutter-fg)',
    padding: '0 2px',
    cursor: 'pointer',
    minWidth: '12px'
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--editor-fold-bg)',
    border: '1px solid var(--editor-gutter-border)',
    color: 'var(--editor-fg)',
    padding: '0 5px',
    margin: '0 2px',
    borderRadius: '2px'
  },
  '.cm-searchMatch': {
    backgroundColor: 'var(--search-match-bg)',
    outline: '1px solid var(--search-match-border)'
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'var(--search-match-active)'
  },
  '.cm-panels': {
    backgroundColor: 'var(--pane-bg)',
    color: 'var(--text)',
    borderColor: 'var(--border)'
  },
  '.cm-panel.cm-search': {
    padding: '5px 8px',
    fontFamily: 'var(--ui-font)',
    fontSize: '12px'
  },
  '.cm-panel.cm-search label': {
    fontSize: '12px',
    color: 'var(--text)',
    marginRight: '6px',
    whiteSpace: 'nowrap'
  },
  '.cm-panel.cm-search .cm-textfield': {
    fontFamily: 'var(--ui-font)',
    fontSize: '12px',
    color: 'var(--text)',
    backgroundColor: 'var(--input-bg)',
    border: '1px solid var(--input-border)',
    borderRadius: '2px',
    padding: '2px 5px',
    marginRight: '4px'
  },
  '.cm-panel.cm-search .cm-button': {
    fontFamily: 'var(--ui-font)',
    fontSize: '12px',
    color: 'var(--text)',
    backgroundImage: 'none',
    backgroundColor: 'var(--button-bg)',
    border: '1px solid var(--input-border)',
    borderRadius: '2px',
    padding: '2px 8px',
    marginRight: '4px',
    cursor: 'pointer'
  },
  '.cm-panel.cm-search button[name="close"]': {
    color: 'var(--text)',
    fontSize: '16px',
    padding: '0 6px',
    cursor: 'pointer',
    background: 'transparent',
    border: 'none'
  }
});

function baseExtensions(wrapCompartment = null) {
  return [
    ...(wrapCompartment ? [wrapCompartment.of([])] : []),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    foldGutter({ openText: '▾', closedText: '▸' }),
    codeFolding(),
    braceFoldService,
    drawSelection(),
    dropCursor(),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightSelectionMatches({ minSelectionLength: 2 }),
    search({ top: true }),
    syntaxHighlighting(ilspyHighlightStyle),
    editorTheme,
    EditorView.contentAttributes.of({ 'aria-label': 'Decompiled code', spellcheck: 'false', autocapitalize: 'off' }),
    keymap.of([...defaultKeymap, ...searchKeymap, ...foldKeymap])
  ];
}

function languageExtension(language) {
  if (language === 'CSharp') return [csharp()];
  if (language === 'IL') return [ilLanguage];
  return [];
}

export class CodeView {
  constructor(hostEl, options = {}) {
    this.host = hostEl;
    this.wrapCompartment = new Compartment();
    this.wordWrap = !!options.wordWrap;
    this.onCursor = options.onCursor || null;
    const extensions = [
      ...baseExtensions(this.wrapCompartment),
      EditorView.updateListener.of(update => {
        if (update.selectionSet || update.docChanged || update.focusChanged) this.emitCursor();
      })
    ];
    this.view = new EditorView({
      state: EditorState.create({ doc: '', extensions }),
      parent: hostEl
    });
    this.applyWrap(this.wordWrap);
  }

  emitCursor() {
    if (!this.onCursor) return;
    try {
      const state = this.view.state;
      const sel = state.selection.main;
      const line = state.doc.lineAt(sel.head);
      this.onCursor({ line: line.number, column: sel.head - line.from + 1, selected: sel.to - sel.from });
    } catch { /* ignore */ }
  }

  wrapExtension(enabled) {
    return enabled ? EditorView.lineWrapping : [];
  }

  applyWrap(enabled) {
    this.view.dispatch({ effects: this.wrapCompartment.reconfigure(this.wrapExtension(enabled)) });
  }

  setWordWrap(enabled) {
    this.wordWrap = !!enabled;
    this.applyWrap(this.wordWrap);
    this.view.requestMeasure();
  }

  createState(doc, language = 'CSharp') {
    return EditorState.create({
      doc: String(doc ?? ''),
      extensions: [
        ...baseExtensions(),
        this.wrapCompartment.of(this.wrapExtension(this.wordWrap)),
        ...languageExtension(language)
      ]
    });
  }

  /** Shows a stored EditorState at the given scroll offset. */
  showState(state, scrollTop = 0) {
    this.view.setState(state);
    // Stored states may have been created with a different word-wrap setting.
    this.applyWrap(this.wordWrap);
    this.view.scrollDOM.scrollTop = scrollTop || 0;
    this.emitCursor();
  }

  getState() {
    return this.view.state;
  }

  getScrollTop() {
    return this.view.scrollDOM.scrollTop;
  }

  setScrollTop(top) {
    this.view.scrollDOM.scrollTop = top || 0;
  }

  getText() {
    return this.view.state.doc.toString();
  }

  focus() {
    this.view.focus();
  }

  openSearch() {
    openSearchPanel(this.view);
  }

  async copyAllOrSelection() {
    const state = this.view.state;
    const sel = state.selection.main;
    const text = sel.empty ? state.doc.toString() : state.sliceDoc(sel.from, sel.to);
    return (await copyText(text)) ? text.length : 0;
  }

  refresh() {
    this.view.requestMeasure();
    this.emitCursor();
  }
}

export function createCodeView(hostEl, options = {}) {
  return new CodeView(hostEl, options);
}
