import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
} from "@codemirror/language";
import { linter, lintGutter, lintKeymap } from "@codemirror/lint";
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { diagnosticsFor } from "./diagnostics";
import { languageForPath } from "./languages";
import { type EditorThemeMode, graniteTheme } from "./theme";

/** Lets the app switch light/dark themes without rebuilding editor states. */
export const themeCompartment = new Compartment();

export type EditorOptions = {
  path: string;
  content: string;
  theme: EditorThemeMode;
  /** Called for Mod+S / Mod+Enter. */
  onSave: () => void;
  /** Called whenever the document changes. */
  onChange: (content: string) => void;
};

/** All CodeMirror features Granite editors share. */
export function createEditorExtensions(options: EditorOptions): Extension[] {
  const { path, content, theme, onSave, onChange } = options;
  const save = () => {
    onSave();
    return true;
  };

  return [
    EditorState.allowMultipleSelections.of(true),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    crosshairCursor(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    indentOnInput(),
    foldGutter(),
    search({ top: true }),
    highlightSelectionMatches(),
    linter((view) => diagnosticsFor(path, view.state.doc.toString()), {
      delay: 300,
    }),
    lintGutter(),
    EditorView.contentAttributes.of({
      "aria-label": `Contents of ${path.split("/").pop() ?? path}`,
      spellcheck: "false",
      autocapitalize: "off",
      autocorrect: "off",
    }),
    keymap.of([
      { key: "Mod-s", run: save, preventDefault: true },
      { key: "Mod-Enter", run: save, preventDefault: true },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(update.state.doc.toString());
    }),
    themeCompartment.of(graniteTheme(theme)),
    ...languageForPath(path, content).extensions,
  ];
}

/** Build a fresh editor state for one file. */
export function createEditorState(doc: string, extensions: Extension[]) {
  return EditorState.create({ doc, extensions });
}
