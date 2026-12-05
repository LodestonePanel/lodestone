"use client";

import { LoaderCircleIcon, LockIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Globe } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/files";
import type { Exposure, Server } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Switch a server between public (host port on every interface) and private
 * (127.0.0.1 only). The API re-creates the container, keeping its data.
 */
export function ServerNetworkAccess({
  server,
  canManage,
  embedded = false,
}: {
  server: Server;
  canManage: boolean;
  /** Render inside an existing card instead of as a standalone panel. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const current: Exposure = server.exposure ?? "public";
  const target: Exposure = current === "public" ? "private" : "public";
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const isPrivate = current === "private";

  async function apply() {
    setPending(true);
    try {
      const response = await fetch(`/v0/servers/${server.id}/exposure`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exposure: target }),
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not change network access."),
        );
      }
      toast.success(
        target === "private"
          ? "The server is now private"
          : "The server is now public",
      );
      setConfirm(false);
      router.refresh();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not change network access.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="network-heading"
      className={cn(!embedded && "rounded-xl border bg-card p-5 shadow-xs")}
    >
      <header className="flex items-center justify-between gap-3">
        <h3 id="network-heading" className="text-sm font-medium tracking-tight">
          Network access
        </h3>
        <Badge variant={isPrivate ? "secondary" : "outline"}>
          {isPrivate ? <HugeiconsIcon icon={LockIcon} /> : <Globe />}
          {isPrivate ? "Private" : "Public"}
        </Badge>
      </header>
      <p className="mt-1 text-sm text-muted-foreground">
        {isPrivate
          ? `Port ${server.port} only listens on 127.0.0.1 of its node (${server.node?.name ?? "local"}).`
          : `Port ${server.port} is reachable from the internet.`}
      </p>
      <dl className="mt-4 grid gap-3 border-t pt-4 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt
            className="text-muted-foreground"
            title="Only servers on the same node can reach this name."
          >
            Name on shared network (same node)
          </dt>
          <dd className="truncate font-mono text-xs">
            {server.network_alias || "Not joined"}
          </dd>
        </div>
      </dl>
      {canManage && (
        <Button
          type="button"
          variant="outline"
          className="mt-4"
          onClick={() => setConfirm(true)}
        >
          {target === "private" ? (
            <HugeiconsIcon icon={LockIcon} data-icon="inline-start" />
          ) : (
            <Globe className="size-4" data-icon="inline-start" />
          )}
          {target === "private" ? "Make private" : "Make public"}
        </Button>
      )}

      <AlertDialog
        open={confirm}
        onOpenChange={(open) => !pending && setConfirm(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {target === "private"
                ? `Make ${server.name} private?`
                : `Make ${server.name} public?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {target === "private"
                ? "Its port will only listen on 127.0.0.1. Other servers on the same node can still reach it by its name on the shared network."
                : "Its port will be reachable from the internet. Make sure it requires a password."}{" "}
              The container is re-created, so a running server restarts briefly.
              Files and data are kept.
              {!server.network_alias &&
                " It also joins the shared network so other servers can reach it by name."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void apply();
              }}
              disabled={pending}
            >
              {pending && (
                <HugeiconsIcon
                  icon={LoaderCircleIcon}
                  className="animate-spin motion-reduce:animate-none"
                  data-icon="inline-start"
                />
              )}
              {target === "private" ? "Make private" : "Make public"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
