"use client";

import { ArrowLeft, ChevronRight, FileText, Folder, Loader2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { FileEditor } from "@/components/file-editor";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { getServer, getServerFileContent, getServerFiles, saveServerFileContent } from "@/lib/api";
import type { Server } from "@/lib/types";
import { notifyError, notifySuccess } from "@/lib/toast";

export const dynamic = "force-dynamic";

type FileEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
};

function breadcrumbParts(path: string): { name: string; path: string }[] {
  const parts: { name: string; path: string }[] = [];
  let current = "";
  for (const part of path.split("/")) {
    if (part === "") continue;
    current = current ? `${current}/${part}` : `/${part}`;
    parts.push({ name: part, path: current });
  }
  return parts;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

export default function FilesPage() {
  const { user } = useAuth();
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentPath, setCurrentPath] = useState("/data");
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editingPath, setEditingPath] = useState("");
  const [editingContent, setEditingContent] = useState("");

  useEffect(() => {
    let active = true;
    getServer(id)
      .then((data) => {
        if (active) setServer(data);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const loadFiles = useCallback(
    async (path: string) => {
      setFilesLoading(true);
      try {
        setFiles(await getServerFiles(id, path));
      } catch (cause) {
        setFiles([]);
        notifyError(
          cause instanceof Error ? cause.message : "Could not list files.",
          "Load failed",
        );
      } finally {
        setFilesLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    void loadFiles(currentPath);
  }, [currentPath, loadFiles]);

  const openFile = useCallback(
    async (path: string) => {
      setOpeningPath(path);
      try {
        const data = await getServerFileContent(id, path);
        setEditingPath(path);
        setEditingContent(data.content);
        setEditOpen(true);
      } catch (cause) {
        notifyError(
          cause instanceof Error ? cause.message : "Could not read the file.",
          "Open failed",
        );
      } finally {
        setOpeningPath(null);
      }
    },
    [id],
  );

  if (loading) {
    return (
      <main
        data-server-layout
        className="flex h-[calc(100dvh-3rem)] min-h-[32rem] items-center justify-center"
      >
        <span className="size-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent motion-reduce:animate-none" />
      </main>
    );
  }

  if (notFound || !server) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
        <div className="py-12 text-center">
          <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
            Server not found
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            The server <code className="font-mono">{id}</code> does not exist.
          </p>
        </div>
      </div>
    );
  }

  const canWrite = user?.role === "admin";
  const crumbs = breadcrumbParts(currentPath);

  return (
    <main data-server-layout className="flex h-[calc(100dvh-3rem)] min-h-[32rem] flex-col">
      <div className="flex min-h-0 flex-1">
        <ServerSidebar server={server} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b bg-background/95 md:hidden">
            <ServerTabs />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="flex min-h-full flex-col p-4 sm:p-6">
              <div>
                <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">Files</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {canWrite
                    ? "Server files — click a file to edit it."
                    : "Server files — read-only for your role."}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {crumbs.map((part, index) => (
                  <span key={part.path} className="flex items-center gap-1.5">
                    {index > 0 && <ChevronRight className="size-3" />}
                    <button
                      type="button"
                      onClick={() => setCurrentPath(part.path)}
                      className="text-primary hover:underline"
                    >
                      {part.name}
                    </button>
                  </span>
                ))}
                {filesLoading && <Loader2 className="ml-1 size-3 animate-spin" />}
              </div>

              <Separator className="mt-3" />

              <div className="mt-4 overflow-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="pb-3 pr-4">Name</th>
                      <th className="pb-3 pr-4 text-right">Type</th>
                      <th className="pb-3 pr-4 text-right">Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((file) => {
                      const clickable = file.isDirectory || canWrite;
                      return (
                        <tr
                          key={file.path}
                          onClick={() => {
                            if (file.isDirectory) {
                              setCurrentPath(file.path);
                            } else if (canWrite) {
                              void openFile(file.path);
                            }
                          }}
                          className={`transition-colors ${
                            clickable ? "cursor-pointer hover:bg-accent/50" : "opacity-70"
                          }`}
                        >
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2">
                              {file.isDirectory ? (
                                <Folder className="size-4 text-muted-foreground" />
                              ) : (
                                <FileText className="size-4 text-muted-foreground" />
                              )}
                              <span className="max-w-xs truncate font-mono text-sm">
                                {file.name}
                              </span>
                              {openingPath === file.path && (
                                <Loader2 className="size-3 animate-spin text-muted-foreground" />
                              )}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right">
                            <span className="font-mono text-xs text-muted-foreground">
                              {file.isDirectory ? "dir" : "file"}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-right">
                            <span className="font-mono text-xs text-muted-foreground">
                              {file.isDirectory ? "—" : formatSize(file.size)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {files.length === 0 && !filesLoading && (
                      <tr>
                        <td colSpan={3} className="py-8 text-center text-muted-foreground">
                          No files found
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      <FileEditor
        key={editingPath}
        open={editOpen}
        onOpenChange={setEditOpen}
        path={editingPath}
        content={editingContent}
        onSave={async (content) => {
          await saveServerFileContent(id, editingPath, content);
          notifySuccess("File saved.", "Saved");
        }}
      />
    </main>
  );
}
