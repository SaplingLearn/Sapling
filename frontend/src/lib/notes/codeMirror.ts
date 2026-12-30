"use client";
/**
 * The editor inside a note's code block: CodeMirror 6, set up the way a
 * student's own code editor is. Loaded only when a note has a code block
 * (`codeEditors.ts`), and each language only when a block is written in it.
 *
 * Left out on purpose, because this is a note and not a project: completion
 * popups, which take Enter for themselves, and a search panel, which takes the
 * browser's own Ctrl+F.
 */
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap, history, historyKeymap, indentLess, indentMore, redo, undo,
} from "@codemirror/commands";
import {
  bracketMatching, HighlightStyle, indentOnInput, indentUnit, StreamLanguage, syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, countColumn, EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import {
  crosshairCursor, drawSelection, dropCursor, EditorView, highlightActiveLine,
  highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder,
  rectangularSelection, type Command,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

/** A grammar, fetched when it is first needed, by the id in `CODE_LANGS`. */
const GRAMMARS: Record<string, () => Promise<Extension>> = {
  python: () => import("@codemirror/lang-python").then(m => m.python()),
  java: () => import("@codemirror/lang-java").then(m => m.java()),
  javascript: () => import("@codemirror/lang-javascript").then(m => m.javascript({ jsx: true })),
  typescript: () => import("@codemirror/lang-javascript").then(m => m.javascript({ typescript: true })),
  c: () => import("@codemirror/lang-cpp").then(m => m.cpp()),
  cpp: () => import("@codemirror/lang-cpp").then(m => m.cpp()),
  csharp: () => import("@codemirror/legacy-modes/mode/clike").then(m => StreamLanguage.define(m.csharp)),
  go: () => import("@codemirror/lang-go").then(m => m.go()),
  rust: () => import("@codemirror/lang-rust").then(m => m.rust()),
  sql: () => import("@codemirror/lang-sql").then(m => m.sql()),
  bash: () => import("@codemirror/legacy-modes/mode/shell").then(m => StreamLanguage.define(m.shell)),
  html: () => import("@codemirror/lang-html").then(m => m.html()),
  css: () => import("@codemirror/lang-css").then(m => m.css()),
  json: () => import("@codemirror/lang-json").then(m => m.json()),
};

/** One level of indentation, as each language's own style guide has it. */
const TWO_SPACES = new Set(["javascript", "typescript", "html", "css", "json", "bash", "sql"]);
const unitFor = (lang: string) =>
  lang === "go" ? "\t" : " ".repeat(TWO_SPACES.has(lang) ? 2 : 4);

const COLOURS = HighlightStyle.define([
  { tag: [t.comment, t.meta, t.documentMeta], color: "var(--code-comment)", fontStyle: "italic" },
  { tag: [t.keyword, t.modifier, t.self, t.operatorKeyword], color: "var(--code-keyword)" },
  { tag: [t.string, t.special(t.string), t.character, t.attributeValue], color: "var(--code-string)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.escape, t.regexp, t.unit, t.color], color: "var(--code-number)" },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)),
      t.standard(t.variableName), t.macroName],
    color: "var(--code-function)",
  },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: "var(--code-type)" },
  { tag: [t.propertyName, t.attributeName, t.labelName], color: "var(--code-property)" },
  { tag: [t.tagName, t.invalid], color: "var(--code-tag)" },
]);

const THEME = EditorView.theme({
  "&": { color: "var(--code-fg)", backgroundColor: "transparent", fontSize: "var(--fs-base)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-code)", lineHeight: "1.6" },
  ".cm-content": { padding: "var(--sp-3) 0 var(--sp-7)", caretColor: "var(--code-fg)" },
  ".cm-line": { padding: "0 var(--sp-8) 0 var(--sp-5)" },
  ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid var(--code-fg)" },
  ".cm-gutters": { backgroundColor: "var(--code-bg)", color: "var(--code-gutter)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "var(--sp-14)", padding: "0 var(--sp-5) 0 var(--sp-4)" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine, &.cm-focused .cm-activeLineGutter": { backgroundColor: "var(--code-line)" },
  "&.cm-focused .cm-activeLineGutter": { color: "var(--code-fg)" },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "var(--code-selection)",
  },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--code-selection)", outline: "1px solid var(--code-gutter)" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent", color: "var(--code-tag)" },
  ".cm-placeholder": { color: "var(--code-gutter)" },
}, { dark: true });

/** Spaces up to the next stop, or one level deeper for the selected lines. */
const tab: Command = view => {
  const { state } = view;
  if (state.readOnly) return false;
  if (state.selection.ranges.some(r => !r.empty)) return indentMore(view);
  const unit = state.facet(indentUnit);
  view.dispatch(state.update(state.changeByRange(({ head }) => {
    const line = state.doc.lineAt(head);
    const column = countColumn(line.text, state.tabSize, head - line.from);
    const insert = unit === "\t" ? unit : " ".repeat(unit.length - (column % unit.length));
    return { changes: { from: head, insert }, range: EditorSelection.cursor(head + insert.length) };
  }), { scrollIntoView: true, userEvent: "input.indent" }));
  return true;
};

export type Edge = "before" | "after";

/** Hand the caret to the note when an arrow would run off the end of the code. */
function leaving(edge: Edge, unit: "line" | "char", onLeave: (edge: Edge) => void): Command {
  return ({ state }) => {
    const { main, ranges } = state.selection;
    if (!main.empty || ranges.length > 1) return false;
    const line = state.doc.lineAt(main.head);
    const limit = edge === "before" ? 0 : state.doc.length;
    const at = unit === "char" ? main.head : edge === "before" ? line.from : line.to;
    if (at !== limit) return false;
    onLeave(edge);
    return true;
  };
}

export interface CodeViewInput {
  parent: HTMLElement;
  code: string;
  readOnly: boolean;
  onChange: (code: string) => void;
  onLeave: (edge: Edge) => void;
  /** Backspace in a block with nothing in it. */
  onDiscard: () => void;
}

export interface CodeView {
  /** `name` is what a screen reader calls it. */
  setLanguage: (lang: string, name: string) => void;
  setReadOnly: (on: boolean) => void;
  focus: (edge?: Edge) => void;
  history: (back: boolean) => void;
  destroy: () => void;
}

const locked = (on: boolean): Extension => [EditorState.readOnly.of(on), EditorView.editable.of(!on)];

const spoken = (name: string): Extension => EditorView.contentAttributes.of({
  "aria-label": `Code, ${name}`,
  "aria-description": "Tab indents. Press Escape, then Tab, to move on.",
});

export function createCodeView(input: CodeViewInput): CodeView {
  const { parent, code, readOnly, onChange, onLeave, onDiscard } = input;
  const grammar = new Compartment();
  const indent = new Compartment();
  const lock = new Compartment();
  const label = new Compartment();
  let language = "";

  const discard: Command = ({ state }) => {
    if (state.readOnly || state.doc.length) return false;
    onDiscard();
    return true;
  };

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: code,
      extensions: [
        Prec.high(keymap.of([
          { key: "ArrowUp", run: leaving("before", "line", onLeave) },
          { key: "ArrowLeft", run: leaving("before", "char", onLeave) },
          { key: "ArrowDown", run: leaving("after", "line", onLeave) },
          { key: "ArrowRight", run: leaving("after", "char", onLeave) },
          { key: "Backspace", run: discard },
          { key: "Tab", run: tab, shift: indentLess },
        ])),
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(),
        highlightSpecialChars(), history(), drawSelection(), dropCursor(),
        EditorState.allowMultipleSelections.of(true), rectangularSelection(), crosshairCursor(),
        indentOnInput(), bracketMatching(), closeBrackets(),
        syntaxHighlighting(COLOURS), THEME,
        placeholder("Type or paste code"),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
        grammar.of([]), indent.of(indentUnit.of(unitFor(""))), lock.of(locked(readOnly)),
        label.of(spoken("plain text")),
        EditorState.tabSize.of(4),
        EditorView.updateListener.of(u => { if (u.docChanged) onChange(u.state.doc.toString()); }),
      ],
    }),
  });

  return {
    setLanguage(lang, name) {
      view.dispatch({ effects: label.reconfigure(spoken(name)) });
      if (lang === language) return;
      language = lang;
      view.dispatch({ effects: indent.reconfigure(indentUnit.of(unitFor(lang))) });
      const put = (extension: Extension) => {
        // A later choice may have been made while this one was loading.
        if (language === lang) view.dispatch({ effects: grammar.reconfigure(extension) });
      };
      const load = GRAMMARS[lang];
      if (!load) put([]);
      else load().then(put, err => console.error("code colours failed to load", err));
    },
    setReadOnly(on) {
      if (view.state.readOnly !== on) view.dispatch({ effects: lock.reconfigure(locked(on)) });
    },
    focus(edge) {
      view.focus();
      if (edge) {
        view.dispatch({
          selection: { anchor: edge === "before" ? 0 : view.state.doc.length },
          scrollIntoView: true,
        });
      }
    },
    history(back) { (back ? undo : redo)(view); },
    destroy() { view.destroy(); },
  };
}
