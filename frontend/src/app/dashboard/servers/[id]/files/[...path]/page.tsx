import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FileEditorRoute } from "@/components/file-editor-route";
import { Skeleton } from "@/components/ui/skeleton";
import { filePathFromParams } from "@/lib/editor";

export const metadata: Metadata = { title: "File editor" };

type Route = PageProps<"/dashboard/servers/[id]/files/[...path]">;

export default function ServerFilePage({ params }: Route) {
  return (
    <Suspense
      fallback={
        <Skeleton className="h-[calc(100dvh-11rem)] w-full rounded-xl md:h-[calc(100dvh-13rem)]" />
      }
    >
      <Editor params={params} />
    </Suspense>
  );
}

async function Editor({ params }: { params: Route["params"] }) {
  const { id, path } = await params;
  const filePath = filePathFromParams(path);
  if (!/^\d+$/.test(id) || !filePath) {
    notFound();
  }
  return <FileEditorRoute serverId={Number(id)} path={filePath} />;
}
