"use client";

import { type EditorHandle, mountEditor } from "@granite/editor";
import { useEffect, useRef } from "react";
import { useFileEditor } from "@/components/file-editor-provider";

/**
 * Thin React wrapper around one CodeMirror view. The provider owns the
 * per-file EditorState objects; this component only swaps them in and out.
 */
export function CodeEditor({ path }: { path: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<EditorHandle | null>(null);
  const { files } = useFileEditor();
  const state = files[path]?.editorState;

  useEffect(() => {
    if (!hostRef.current || !state) return;
    if (handleRef.current) {
      handleRef.current.setState(state);
    } else {
      handleRef.current = mountEditor(hostRef.current, state);
    }
  }, [state]);

  useEffect(() => {
    return () => {
      handleRef.current?.destroy();
      handleRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="h-full min-h-0 overflow-hidden" />;
}
