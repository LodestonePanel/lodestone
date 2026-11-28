"use client";

import {
  createEditorExtensions,
  createEditorState,
  graniteTheme,
  themeCompartment,
} from "@granite/editor";
import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useTheme } from "@/components/theme-provider";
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
import { editorBase, fileHref, fileName } from "@/lib/editor";
import { errorMessage, filesUrl } from "@/lib/files";
import type { FileContentResponse, Permission } from "@/lib/types";

type FileStatus = "loading" | "ready" | "saving" | "error";

type EditorState = ReturnType<typeof createEditorState>;

export type OpenFile = {
  path: string;
  content: string;
  baseline: string;
  status: FileStatus;
  error: { message: string; canDownload: boolean } | null;
  dirty: boolean;
  /** Kept in React state so editor components re-render when a buffer arrives. */
  editorState?: EditorState;
};

type PendingNavigation = { paths: string[]; action: () => void };
type Conflict = { path: string; remote: string };

type FileEditorValue = {
  tabs: string[];
  activePath: string | null;
  files: Record<string, OpenFile>;
  theme: "light" | "dark";
  canWrite: boolean;
  openFile: (path: string) => void;
  switchTab: (path: string) => void;
  closeTab: (path: string) => void;
  setActivePath: (path: string | null) => void;
  save: (path: string) => void;
  retry: (path: string) => void;
  updateContent: (path: string, content: string) => void;
  download: (path: string) => void;
};

const FileEditorContext = createContext<FileEditorValue | null>(null);

export function useFileEditor() {
  const context = useContext(FileEditorContext);
  if (!context) {
    throw new Error("useFileEditor must be used inside FileEditorProvider.");
  }
  return context;
}

export function FileEditorProvider({
  serverId,
  permissions,
  children,
}: {
  serverId: number;
  permissions?: Permission[];
  children: ReactNode;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const canWrite = !permissions || permissions.includes("file_write");

  const [tabs, setTabs] = useState<string[]>([]);
  const [activePath, setActivePathState] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, OpenFile>>({});
  const [pending, setPending] = useState<PendingNavigation | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const tabsRef = useRef(tabs);
  const activeRef = useRef(activePath);
  const filesRef = useRef(files);
  const statesRef = useRef(new Map<string, EditorState>());
  const loadingRef = useRef(new Set<string>());
  const controllersRef = useRef(new Map<string, AbortController>());
  const saveRef = useRef<(path: string) => Promise<boolean>>(async () => false);
  const updateContentRef = useRef<(path: string, content: string) => void>(
    () => {},
  );

  const commitTabs = useCallback((change: (draft: string[]) => void) => {
    const draft = [...tabsRef.current];
    change(draft);
    tabsRef.current = draft;
    setTabs(draft);
  }, []);

  const commitFiles = useCallback(
    (change: (draft: Record<string, OpenFile>) => void) => {
      // Clone each file entry so React Compiler sees new object references
      // whenever a property changes (mutating in place serves stale JSX).
      const draft: Record<string, OpenFile> = Object.fromEntries(
        Object.entries(filesRef.current).map(([key, value]) => [
          key,
          { ...value },
        ]),
      );
      change(draft);
      filesRef.current = draft;
      setFiles(draft);
    },
    [],
  );

  const createState = useCallback(
    (path: string, doc: string) =>
      createEditorState(
        doc,
        createEditorExtensions({
          path,
          content: doc,
          theme,
          onSave: () => void saveRef.current(path),
          onChange: (content) => updateContentRef.current(path, content),
        }),
      ),
    [theme],
  );

  const download = useCallback(
    (path: string) => {
      const link = document.createElement("a");
      link.href = filesUrl(serverId, "/download", { path });
      link.download = "";
      document.body.append(link);
      link.click();
      link.remove();
    },
    [serverId],
  );

  const save = useCallback(
    async (path: string, force = false): Promise<boolean> => {
      const file = filesRef.current[path];
      if (!file || !file.dirty || file.status === "saving" || !canWrite) {
        return false;
      }

      // The API has no conditional writes, so check for a newer server copy
      // first and let the user decide before replacing it.
      if (!force) {
        try {
          const response = await fetch(
            filesUrl(serverId, "/content", { path }),
            {
              cache: "no-store",
            },
          );
          if (response.ok) {
            const remote = ((await response.json()) as FileContentResponse)
              .content;
            if (remote !== file.baseline && remote !== file.content) {
              setConflict({ path, remote });
              return false;
            }
          }
        } catch {
          // A failed check must not prevent saving; the PUT itself is atomic.
        }
      }

      commitFiles((draft) => {
        const current = draft[path];
        if (current) {
          current.status = "saving";
          current.error = null;
        }
      });

      try {
        const response = await fetch(
          filesUrl(serverId, "/content", { path, overwrite: "true" }),
          { method: "PUT", body: file.content },
        );
        if (!response.ok) {
          throw new Error(await errorMessage(response, "Could not save."));
        }
        commitFiles((draft) => {
          const current = draft[path];
          if (current) {
            current.baseline = file.content;
            current.status = "ready";
            current.dirty = false;
            current.error = null;
          }
        });
        toast.success(`Saved ${fileName(path)}`);
        return true;
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : "Could not save the file.";
        commitFiles((draft) => {
          const current = draft[path];
          if (current) {
            current.status = "error";
            current.error = { message, canDownload: false };
          }
        });
        toast.error(message);
        return false;
      }
    },
    [canWrite, commitFiles, serverId],
  );

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const loadFile = useCallback(
    async (path: string) => {
      if (loadingRef.current.has(path)) return;
      loadingRef.current.add(path);
      const controller = new AbortController();
      controllersRef.current.set(path, controller);

      try {
        const response = await fetch(filesUrl(serverId, "/content", { path }), {
          signal: controller.signal,
        });
        if (!response.ok) {
          const message = await errorMessage(
            response,
            "Could not open the file.",
          );
          commitFiles((draft) => {
            const file = draft[path];
            if (file) {
              file.status = "error";
              file.error = {
                message,
                canDownload: response.status === 413 || response.status === 415,
              };
            }
          });
          return;
        }
        const data = (await response.json()) as FileContentResponse;
        const state = createState(path, data.content);
        statesRef.current.set(path, state);
        commitFiles((draft) => {
          const file = draft[path];
          if (file) {
            file.editorState = state;
            file.content = data.content;
            file.baseline = data.content;
            file.status = "ready";
            file.error = null;
            file.dirty = false;
          }
        });
      } catch (cause) {
        if (!controller.signal.aborted) {
          commitFiles((draft) => {
            const file = draft[path];
            if (file) {
              file.status = "error";
              file.error = {
                message:
                  cause instanceof Error
                    ? cause.message
                    : "Could not reach the panel. Check your connection.",
                canDownload: false,
              };
            }
          });
        }
      } finally {
        loadingRef.current.delete(path);
        controllersRef.current.delete(path);
      }
    },
    [commitFiles, createState, serverId],
  );

  const ensureTab = useCallback(
    (path: string) => {
      if (!filesRef.current[path]) {
        commitFiles((draft) => {
          draft[path] = {
            path,
            content: "",
            baseline: "",
            status: "loading",
            error: null,
            dirty: false,
          };
        });
        // Start the load here rather than relying on a later effect, so a
        // directly opened URL can never leave a tab without a buffer.
        void loadFile(path);
      }
      if (!tabsRef.current.includes(path)) {
        commitTabs((draft) => {
          draft.push(path);
        });
      }
    },
    [commitFiles, commitTabs, loadFile],
  );

  useEffect(() => {
    for (const path of tabs) {
      const file = filesRef.current[path];
      if (!file) {
        ensureTab(path);
      } else if (file.status === "loading") {
        void loadFile(path);
      }
    }
  }, [ensureTab, loadFile, tabs]);

  // Reconfigure themes in place so undo history and selections survive a
  // light/dark switch.
  useEffect(() => {
    commitFiles((draft) => {
      for (const [path, state] of statesRef.current) {
        const next = state.update({
          effects: themeCompartment.reconfigure(graniteTheme(theme)),
        }).state;
        statesRef.current.set(path, next);
        const file = draft[path];
        if (file) file.editorState = next;
      }
    });
  }, [commitFiles, theme]);

  useEffect(() => {
    return () => {
      for (const controller of controllersRef.current.values()) {
        controller.abort();
      }
    };
  }, []);

  const setActivePath = useCallback(
    (path: string | null) => {
      if (path) ensureTab(path);
      if (path === activeRef.current) return;
      activeRef.current = path;
      setActivePathState(path);
    },
    [ensureTab],
  );

  const openFile = useCallback(
    (path: string) => {
      ensureTab(path);
      setActivePath(path);
      router.push(fileHref(serverId, path), { scroll: false });
    },
    [ensureTab, router, serverId, setActivePath],
  );

  const switchTab = useCallback(
    (path: string) => {
      openFile(path);
    },
    [openFile],
  );

  const requestNavigation = useCallback(
    (action: () => void, paths?: string[]) => {
      const dirty = (paths ?? Object.keys(filesRef.current)).filter(
        (path) => filesRef.current[path]?.dirty,
      );
      if (dirty.length === 0) {
        action();
        return;
      }
      setPending({ paths: dirty, action });
    },
    [],
  );

  const closeTab = useCallback(
    (path: string) => {
      const close = () => {
        const index = tabsRef.current.indexOf(path);
        commitTabs((draft) => {
          const at = draft.indexOf(path);
          if (at >= 0) draft.splice(at, 1);
        });
        commitFiles((draft) => {
          delete draft[path];
        });
        statesRef.current.delete(path);
        controllersRef.current.get(path)?.abort();
        loadingRef.current.delete(path);

        if (activeRef.current === path) {
          const remaining = tabsRef.current;
          const next = remaining[index] ?? remaining[index - 1] ?? null;
          setActivePath(next);
          router.replace(
            next ? fileHref(serverId, next) : editorBase(serverId),
            { scroll: false },
          );
        }
      };
      requestNavigation(close, [path]);
    },
    [
      commitFiles,
      commitTabs,
      requestNavigation,
      router,
      serverId,
      setActivePath,
    ],
  );

  const retry = useCallback(
    (path: string) => {
      commitFiles((draft) => {
        const file = draft[path];
        if (file) {
          file.status = "loading";
          file.error = null;
        }
      });
      loadingRef.current.delete(path);
      void loadFile(path);
    },
    [commitFiles, loadFile],
  );

  const updateContent = useCallback(
    (path: string, content: string) => {
      commitFiles((draft) => {
        const file = draft[path];
        if (file) {
          file.content = content;
          file.dirty = content !== file.baseline;
        }
      });
    },
    [commitFiles],
  );

  useEffect(() => {
    updateContentRef.current = updateContent;
  }, [updateContent]);

  // Browser exits and links out of the dashboard must not silently drop edits.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.values(filesRef.current).some((file) => file.dirty)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const intercept = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      const url = new URL(anchor.href, window.location.href);
      if (
        url.origin !== window.location.origin ||
        !url.pathname.startsWith("/dashboard")
      ) {
        return;
      }
      const dirty = Object.keys(filesRef.current).filter(
        (path) => filesRef.current[path]?.dirty,
      );
      if (dirty.length === 0) return;
      event.preventDefault();
      requestNavigation(
        () => router.push(`${url.pathname}${url.search}`),
        dirty,
      );
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", intercept, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", intercept, true);
    };
  }, [requestNavigation, router]);

  const discardPending = useCallback(() => {
    if (!pending) return;
    for (const path of pending.paths) {
      const baseline = filesRef.current[path]?.baseline ?? "";
      const state = createState(path, baseline);
      statesRef.current.set(path, state);
      commitFiles((draft) => {
        const file = draft[path];
        if (file) {
          file.editorState = state;
          file.content = baseline;
          file.dirty = false;
          file.status = "ready";
        }
      });
    }
    pending.action();
    setPending(null);
  }, [commitFiles, createState, pending]);

  const savePending = useCallback(async () => {
    if (!pending) return;
    for (const path of pending.paths) {
      if (!(await save(path))) return;
    }
    pending.action();
    setPending(null);
  }, [pending, save]);

  const useRemoteVersion = useCallback(() => {
    if (!conflict) return;
    const { path, remote } = conflict;
    const state = createState(path, remote);
    statesRef.current.set(path, state);
    commitFiles((draft) => {
      const file = draft[path];
      if (file) {
        file.editorState = state;
        file.content = remote;
        file.baseline = remote;
        file.dirty = false;
        file.status = "ready";
      }
    });
    toast.info(`Loaded the latest server copy of ${fileName(path)}`);
    setConflict(null);
  }, [commitFiles, conflict, createState]);

  // No explicit useMemo here: React Compiler handles memoization, and an
  // explicit memo can serve a stale `files` object to consumers.
  const value: FileEditorValue = {
    tabs,
    activePath,
    files,
    theme,
    canWrite,
    openFile,
    switchTab,
    closeTab,
    setActivePath,
    save: (path) => void save(path),
    retry,
    updateContent,
    download,
  };

  return (
    <FileEditorContext value={value}>
      {children}

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.paths.length === 1
                ? `${fileName(pending.paths[0])} has edits that have not been saved.`
                : `${pending?.paths.length ?? 0} files have edits that have not been saved.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={discardPending}>
              Discard
            </AlertDialogAction>
            <AlertDialogAction onClick={() => void savePending()}>
              Save and continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={conflict !== null}
        onOpenChange={(open) => !open && setConflict(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>The file changed on the server</AlertDialogTitle>
            <AlertDialogDescription>
              {conflict
                ? `${fileName(conflict.path)} was modified since you opened it. Choose which version to keep.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={useRemoteVersion}>
              Use server version
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                if (!conflict) return;
                const path = conflict.path;
                setConflict(null);
                void save(path, true);
              }}
            >
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FileEditorContext>
  );
}
