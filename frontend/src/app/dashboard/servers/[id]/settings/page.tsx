"use client";

import { ArrowLeft, Pause, Play, Trash2, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { getServer, serverAction } from "@/lib/api";
import type { Server } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { notifyError, notifySuccess } from "@/lib/toast";

export const dynamic = "force-dynamic";

export default function ServerSettingsPage() {
  const { user } = useAuth();
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getServer(id)
      .then((data) => {
        if (active) {
          setServer(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setNotFound(true);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [id]);

  const isAdmin = user?.role === "admin";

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

  const canManage = isAdmin;
  const isSuspended = server.status === "paused";

  async function handleAction(action: "delete" | "suspend" | "resume") {
    if (!server) return;
    setBusy(action);
    try {
      const updated = await serverAction(id, action);
      setServer(updated);
      notifySuccess(
        action === "delete"
          ? "Server deleted."
          : action === "suspend"
            ? "Server suspended."
            : "Server resumed.",
      );
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : `Could not ${action} the server.`,
        `${action.charAt(0).toUpperCase() + action.slice(1)} failed`,
      );
    } finally {
      setBusy(null);
    }
  }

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
              <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">
                    Settings
                  </h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    Manage {server.name} — delete or suspend the server.
                  </p>
                </div>
              </div>

              {!canManage && (
                <Card className="mb-6 border-destructive/50 bg-destructive/5">
                  <CardContent className="pt-4 pb-4 px-4">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="size-5 text-destructive shrink-0" />
                      <p className="text-sm text-destructive">
                        Only administrators can delete or suspend servers.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Delete server</CardTitle>
                  <CardDescription>
                    Permanently remove this server and its container. This cannot be undone.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="grid gap-1.5 sm:col-span-2">
                      <label className="text-sm font-medium">Server name</label>
                      <p className="font-mono text-sm text-muted-foreground">{server.name}</p>
                    </div>
                    <div className="grid gap-1.5">
                      <label className="text-sm font-medium">Status</label>
                      <p className="font-mono text-sm text-muted-foreground">{server.status}</p>
                    </div>
                  </div>
                  <Separator />
                  <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {server.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This will stop and remove the container, delete all server data, and
                          cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => {
                            setDeleteOpen(false);
                            void handleAction("delete");
                          }}
                          disabled={busy !== null}
                        >
                          {busy === "delete" ? "Deleting…" : "Delete server"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                    <Button
                      variant="destructive"
                      onClick={() => setDeleteOpen(true)}
                      disabled={busy !== null || !canManage}
                    >
                      <Trash2 data-icon="inline-start" />
                      Delete server
                    </Button>
                  </AlertDialog>
                </CardContent>
              </Card>

              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Suspend / Resume</CardTitle>
                  <CardDescription>
                    Pause the container to free resources without deleting it. A suspended server
                    cannot be started until resumed.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="grid gap-1.5 sm:col-span-2">
                      <label className="text-sm font-medium">Current status</label>
                      <p className="font-mono text-sm text-muted-foreground">{server.status}</p>
                    </div>
                  </div>
                  <Separator />
                  <div className="flex flex-wrap gap-3">
                    {isSuspended ? (
                      <>
                        <Button
                          variant="success"
                          onClick={() => void handleAction("resume")}
                          disabled={busy !== null || !canManage}
                        >
                          <Play data-icon="inline-start" />
                          Resume server
                        </Button>
                        <AlertDialog open={suspendOpen} onOpenChange={setSuspendOpen}>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Already suspended</AlertDialogTitle>
                              <AlertDialogDescription>
                                This server is currently suspended. Choose "Resume server" to
                                unpause it.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Close</AlertDialogCancel>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="warning"
                          onClick={() => {
                            setSuspendOpen(true);
                          }}
                          disabled={busy !== null || !canManage}
                        >
                          <Pause data-icon="inline-start" />
                          Suspend server
                        </Button>
                        <AlertDialog open={suspendOpen} onOpenChange={setSuspendOpen}>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Suspend {server.name}?</AlertDialogTitle>
                              <AlertDialogDescription>
                                This will pause the container (SIGSTOP). The server will be
                                inaccessible until resumed, but its data and state are preserved.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                variant="warning"
                                onClick={() => {
                                  setSuspendOpen(false);
                                  void handleAction("suspend");
                                }}
                                disabled={busy !== null}
                              >
                                {busy === "suspend" ? "Suspending…" : "Suspend server"}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
