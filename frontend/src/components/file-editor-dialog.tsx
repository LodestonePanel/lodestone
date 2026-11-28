"use client";

import { DownloadIcon, Loader2Icon, SaveIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, filesUrl } from "@/lib/files";
import type { FileContentResponse } from "@/lib/types";

type FileEditorDialogProps = {
  serverId: number;
  /** File being edited, or `null` when closed. */
  path: string | null;
  onClose: () => void;
  onSaved: () => void;
  onDownload: (path: string) => void;
};

type LoadState =
  | { state: "loading" }
  | { state: "error"; message: string; canDownload: boolean }
  | { state: "ready" };

export function FileEditorDialog({
  serverId,
  path,
  onClose,
  onSaved,
  onDownload,
}: FileEditorDialogProps) {
  const [load, setLoad] = useState<LoadState>({ state: "loading" });
  const [original, setOriginal] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const dirty = load.state === "ready" && content !== original;

  useEffect(() => {
    if (path === null) {
      return;
    }
    const controller = new AbortController();
    setLoad({ state: "loading" });
    setOriginal("");
    setContent("");

    (async () => {
      try {
        const response = await fetch(filesUrl(serverId, "/content", { path }), {
          signal: controller.signal,
        });
        if (!response.ok) {
          setLoad({
            state: "error",
            message: await errorMessage(response, "Could not open the file."),
            canDownload: response.status === 413 || response.status === 415,
          });
          return;
        }
        const data = (await response.json()) as FileContentResponse;
        setOriginal(data.content);
        setContent(data.content);
        setLoad({ state: "ready" });
      } catch (cause) {
        if (!controller.signal.aborted) {
          setLoad({
            state: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "Could not open the file.",
            canDownload: false,
          });
        }
      }
    })();

    return () => controller.abort();
  }, [serverId, path]);

  async function save() {
    if (path === null || !dirty || saving) {
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(
        filesUrl(serverId, "/content", { path, overwrite: "true" }),
        { method: "PUT", body: content },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, "Could not save."));
      }
      setOriginal(content);
      toast.success(`Saved ${path.split("/").pop()}`);
      onSaved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  function requestClose() {
    if (dirty) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!event.metaKey && !event.ctrlKey) {
      return;
    }
    if (event.key.toLowerCase() === "s" || event.key === "Enter") {
      event.preventDefault();
      void save();
    }
  }

  const lineCount = content.split("\n").length;

  return (
    <>
      <Dialog
        open={path !== null}
        onOpenChange={(open) => {
          if (!open) {
            requestClose();
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[100dvh] max-w-full flex-col gap-0 rounded-none p-0 sm:h-[85vh] sm:max-w-5xl sm:rounded-xl"
        >
          <DialogHeader className="flex-row items-center gap-3 border-b px-4 py-3">
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate">
                {path?.split("/").pop()}
              </DialogTitle>
              <DialogDescription className="truncate">
                {dirty ? "Unsaved changes" : `/${path ?? ""}`}
              </DialogDescription>
            </div>
            <Button variant="outline" onClick={requestClose}>
              Close
            </Button>
            <Button
              onClick={save}
              disabled={!dirty || saving}
              aria-keyshortcuts="Control+S Meta+S"
            >
              {saving ? (
                <Loader2Icon
                  className="animate-spin"
                  data-icon="inline-start"
                />
              ) : (
                <SaveIcon data-icon="inline-start" />
              )}
              Save
            </Button>
          </DialogHeader>

          <div className="relative min-h-0 flex-1 bg-background">
            {load.state === "loading" && (
              <div className="grid h-full place-items-center text-sm text-muted-foreground">
                <Loader2Icon className="size-5 animate-spin" />
              </div>
            )}
            {load.state === "error" && (
              <div className="grid h-full place-items-center p-6 text-center">
                <div className="max-w-sm">
                  <p>{load.message}</p>
                  {load.canDownload && path && (
                    <Button
                      variant="secondary"
                      className="mt-4"
                      onClick={() => onDownload(path)}
                    >
                      <DownloadIcon data-icon="inline-start" />
                      Download instead
                    </Button>
                  )}
                </div>
              </div>
            )}
            {load.state === "ready" && (
              <div className="flex h-full overflow-auto font-mono text-base leading-6 sm:text-[0.8rem]">
                <div
                  aria-hidden
                  className="sticky left-0 min-h-full shrink-0 whitespace-pre select-none border-r bg-muted py-3 pr-3 pl-4 text-right text-muted-foreground tabular-nums"
                >
                  {Array.from(
                    { length: lineCount },
                    (_, line) => line + 1,
                  ).join("\n")}
                </div>
                <textarea
                  name="content"
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  onKeyDown={handleKeyDown}
                  aria-label={`Contents of ${path}`}
                  aria-keyshortcuts="Control+S Meta+S Control+Enter Meta+Enter"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  wrap="off"
                  rows={lineCount}
                  className="min-h-full flex-1 resize-none overflow-hidden bg-transparent py-3 pr-4 pl-3 outline-none"
                />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your edits to {path?.split("/").pop()} have not been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
