export { diagnosticsFor, registerJsonSchema } from "./diagnostics";
export {
  createEditorExtensions,
  createEditorState,
  type EditorOptions,
  themeCompartment,
} from "./extensions";
export {
  type EditorLanguage,
  type LanguageMatch,
  languageForPath,
} from "./languages";
export { type EditorHandle, mountEditor } from "./mount";
export { type EditorThemeMode, graniteTheme } from "./theme";
