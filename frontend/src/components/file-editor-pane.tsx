"use client";

import { Check, Loader2 } from "lucide-react";
import { useCallback, useState } from "react";
import { cn } from "cn";

import { type FileLanguage, FileCodeEditor } from "@/components/file-code-editor";

import { Button } from "@/components/ui/button";
import { notifyError, notifySuccess } from "@/lib/toast";

export function FileEditorPane({
  path,
  content,
  onSave,
}: {
  path: string;
  content: string;
  onSave: (content: string) => Promise<void>;
}) {
  const [value, setValue] = useState(content);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const language = languageForPath(path);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave(value);
      notifySuccess("File saved.", "Saved");
      setSaved(true);
      setTimeout(() => setSaved(false), 600);
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not save the file.",
        "Save failed",
      );
    } finally {
      setSaving(false);
    }
  }, [onSave, value]);

  const fileName = path.split("/").pop() ?? path;

  return (
    <div className="min-h-0 flex-1 flex-col border-t bg-background">
      <div className="shrink-0 border-b px-3 py-2 flex items-center justify-between text-xs">
        <span className="truncate font-mono text-muted-foreground">{path}</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-muted-foreground/70">{fileName}</span>
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            size="sm"
            className={cn(
              "transition-colors duration-200 hover:scale-105 active:scale-95",
              saved ? "bg-emerald-500 text-emerald-950" : "",
            )}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
            ) : saved ? (
              <Check className="size-3.5" />
            ) : null}
            Save
          </Button>
        </div>
      </div>
      <FileCodeEditor value={value} onChange={setValue} language={language} />
    </div>
  );
}

function languageForPath(path: string): FileLanguage {
  const lower = path.toLowerCase();
  const name = lower.split("/").pop() ?? lower;
  if (name === "server.properties" || name.endsWith(".properties")) return "properties";
  if (name.endsWith(".toml")) return "toml";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".yaml") || name.endsWith(".yml")) return "yaml";
  if (name === "dockerfile" || name.endsWith(".dockerfile")) return "dockerfile";
  if (name.endsWith(".sh")) return "shell";
  if (name.endsWith(".sk")) return "skript";
  return "plaintext";
}
