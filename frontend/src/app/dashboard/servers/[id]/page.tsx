"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ServerConsole } from "@/components/server-console";
import { ServerIdentity } from "@/components/server-identity";
import { ServerLiveProvider } from "@/components/server-live";
import { ServerSidebar } from "@/components/server-sidebar";
import { ServerTabs } from "@/components/server-tabs";
import { Button } from "@/components/ui/button";
import { getServer } from "@/lib/api";
import type { Server } from "@/lib/types";

export const dynamic = "force-dynamic";

export default function ServerPage() {
  const params = useParams();
  const id = params.id as string;
  const [server, setServer] = useState<Server | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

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

  if (loading) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] min-h-[32rem] items-center justify-center">
        <span className="size-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent motion-reduce:animate-none" />
      </div>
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

  return (
    <ServerLiveProvider initialServer={server}>
      <main data-server-layout className="flex h-[calc(100dvh-3rem)] min-h-[32rem] flex-col">
        <div className="flex min-h-0 flex-1">
          <ServerSidebar server={server} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 border-b bg-background/95 md:hidden">
              <ServerTabs />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="flex min-h-full flex-col gap-4 p-4 sm:p-6">
                <section id="console" className="scroll-mt-4 flex-1 flex flex-col min-h-0">
                  <ServerIdentity />
                  <div className="flex-1 min-h-0">
                    <ServerConsole />
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </main>
    </ServerLiveProvider>
  );
}
