"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

import { useAuth } from "@/components/auth-provider";
import { CollapsibleConsole } from "@/components/collapsible-console";
import { ServerLiveProvider } from "@/components/server-live";
import { FileEditorPane } from "@/components/file-editor-pane";
import { FileExplorer } from "@/components/file-explorer";
import { FileTabs } from "@/components/file-tabs";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import {
  getServer,
  getServerFileContent,
  getServerFiles,
  saveServerFileContent,
  type ServerFileEntry,
} from "@/lib/api";
import type { Server } from "@/lib/types";
import { notifyError, notifySuccess } from "@/lib/toast";

export const dynamic = "force-dynamic";

type OpenFile = {
  path: string;
  content: string;
};

export default function FilesPage() {
  const { user } = useAuth();
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentPath, setCurrentPath] = useState("/data");
  const [files, setFiles] = useState<ServerFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const [activePath, setActivePath] = useState("");
  const [consoleOpen, setConsoleOpen] = useState(true);
  const consoleRef = useRef<PanelImperativeHandle | null>(null);

  const canWrite = user?.role === "admin";

  const toggleConsole = () => {
    const panel = consoleRef.current;
    if (!panel) return;
    const willExpand = panel.isCollapsed();
    if (willExpand) {
      panel.expand();
    } else {
      panel.collapse();
    }
    setConsoleOpen(willExpand);
  };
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
      if (!canWrite) return;
      try {
        const data = await getServerFileContent(id, path);
        setOpenFiles((previous) => {
          if (previous.some((file) => file.path === path)) return previous;
          return [...previous, { path, content: data.content }];
        });
        setActivePath(path);
      } catch (cause) {
        notifyError(
          cause instanceof Error ? cause.message : "Could not read the file.",
          "Open failed",
        );
      }
    },
    [id, canWrite],
  );

  const saveFile = useCallback(
    async (path: string, content: string) => {
      try {
        await saveServerFileContent(id, path, content);
        setOpenFiles((previous) =>
          previous.map((file) => (file.path === path ? { ...file, content } : file)),
        );
        notifySuccess("File saved.", "Saved");
      } catch (cause) {
        notifyError(
          cause instanceof Error ? cause.message : "Could not save the file.",
          "Save failed",
        );
      }
    },
    [id],
  );

  const closeTab = useCallback(
    (path: string) => {
      setOpenFiles((previous) => {
        const next = previous.filter((file) => file.path !== path);
        if (next.length === 0) {
          setActivePath("");
        } else if (activePath === path) {
          setActivePath(next[next.length - 1].path);
        }
        return next;
      });
    },
    [activePath],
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

  const activeFile = openFiles.find((file) => file.path === activePath);

  return (
    <ServerLiveProvider initialServer={server}>
      <main data-server-layout className="flex h-[calc(100dvh-3rem)] min-h-[32rem] flex-col">
        <div className="flex min-h-0 flex-1">
          <ServerSidebar server={server} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 border-b bg-background/95 md:hidden">
              <ServerTabs />
            </div>
            <div className="min-h-0 flex-1 overflow-hidden flex-col">
              <div className="shrink-0 flex items-center gap-2 border-b px-4 sm:p-3 animate-in fade-in slide-in-from-top-2 duration-300">
                <h1 className="text-sm font-medium">Files</h1>
                <span className="ml-auto text-xs font-mono text-muted-foreground">
                  {canWrite ? "Editable" : "Read-only"}
                </span>
              </div>
              <Separator className="my-0" />

              {activeFile ? (
                <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
                  <ResizablePanel defaultSize="85%" minSize={20}>
                    <ResizablePanelGroup orientation="horizontal" className="h-full">
                      <ResizablePanel defaultSize="30%" minSize={15} maxSize={50}>
                        <FileExplorer
                          currentPath={currentPath}
                          setCurrentPath={setCurrentPath}
                          onOpenFile={openFile}
                          files={files}
                          filesLoading={filesLoading}
                          activePath={activePath}
                        />
                      </ResizablePanel>
                      <ResizableHandle />
                      <ResizablePanel defaultSize="70%" minSize={20}>
                        <FileTabs
                          openFiles={openFiles}
                          activePath={activePath}
                          onActivate={setActivePath}
                          onClose={closeTab}
                        />
                        <div className="min-h-0 flex-1">
                          <FileEditorPane
                            path={activeFile.path}
                            content={activeFile.content}
                            onSave={(content) => saveFile(activeFile.path, content)}
                          />
                        </div>
                      </ResizablePanel>
                    </ResizablePanelGroup>
                  </ResizablePanel>
                  <ResizableHandle />
                  <ResizablePanel
                    defaultSize="15%"
                    collapsible
                    minSize={0}
                    maxSize={50}
                    panelRef={consoleRef}
                    onResize={(size) => {
                      setConsoleOpen(size.asPercentage > 0);
                    }}
                  >
                    <CollapsibleConsole open={consoleOpen} onToggle={toggleConsole} />
                  </ResizablePanel>
                </ResizablePanelGroup>
              ) : (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <FileExplorer
                    currentPath={currentPath}
                    setCurrentPath={setCurrentPath}
                    onOpenFile={openFile}
                    files={files}
                    filesLoading={filesLoading}
                    activePath={activePath}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </ServerLiveProvider>
  );
}
