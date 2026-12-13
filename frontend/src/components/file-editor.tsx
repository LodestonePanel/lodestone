"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { useCallback, useState } from "react";

import type { FileLanguage } from "@/components/file-code-editor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Monaco touches `window` during module evaluation, so it has to stay behind
// a client-only dynamic import.
const FileCodeEditor = dynamic(
  () => import("@/components/file-code-editor").then((module) => module.FileCodeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[65vh] items-center justify-center text-sm text-muted-foreground">
        Loading editor…
      </div>
    ),
  },
);

function languageForPath(path: string): FileLanguage {
  const lower = path.toLowerCase();
  const name = lower.split("/").pop() ?? lower;
  if (name === "server.properties" || name.endsWith(".properties")) return "properties";
  if (name.endsWith(".toml")) return "toml";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".yaml") || name.endsWith(".yml")) return "yaml";
  if (name === "dockerfile" || name.endsWith(".dockerfile")) return "dockerfile";
  if (name.endsWith(".sh")) return "shell";
  return "plaintext";
}

export function FileEditor({
  open,
  onOpenChange,
  path,
  content,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  path: string;
  content: string;
  onSave: (content: string) => Promise<void>;
}) {
  const [value, setValue] = useState(content);
  const [saving, setSaving] = useState(false);
  const language = languageForPath(path);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave(value);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }, [value, onSave, onOpenChange]);

  const fileName = path.split("/").pop() ?? path;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[90vw] max-h-[90vh] p-0">
        <DialogHeader>
          <DialogTitle>Edit {fileName}</DialogTitle>
          <DialogDescription>{path}</DialogDescription>
        </DialogHeader>
        <FileCodeEditor value={value} onChange={setValue} language={language} />
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <Button type="button" onClick={() => void handleSave()} disabled={saving}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
