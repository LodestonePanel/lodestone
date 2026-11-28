import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export type EditorHandle = {
  view: EditorView;
  getState: () => EditorState;
  setState: (state: EditorState) => void;
  focus: () => void;
  destroy: () => void;
};

/**
 * Mount a single CodeMirror view that can swap complete EditorState objects.
 * Keeping one view per workspace means switching tabs preserves each file's
 * cursor, selections, undo history and open panels.
 */
export function mountEditor(
  parent: HTMLElement,
  state: EditorState,
): EditorHandle {
  let current = state;
  const view = new EditorView({ state, parent });

  return {
    view,
    getState: () => current,
    setState(next) {
      current = next;
      view.setState(next);
    },
    focus() {
      view.focus();
    },
    destroy() {
      view.destroy();
    },
  };
}
