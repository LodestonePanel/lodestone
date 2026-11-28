"use client";

import { useEffect } from "react";
import { useFileEditor } from "@/components/file-editor-provider";
import { FileEditorWorkspace } from "@/components/file-editor-workspace";

/** Connects the URL's active file to the session provider without storing tabs in the URL. */
export function FileEditorRoute({
  serverId,
  path,
}: {
  serverId: number;
  path: string;
}) {
  const { setActivePath } = useFileEditor();

  useEffect(() => {
    setActivePath(path);
  }, [path, setActivePath]);

  return <FileEditorWorkspace serverId={serverId} path={path} />;
}
