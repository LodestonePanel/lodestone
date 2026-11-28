import type { Metadata } from "next";
import { ComposeEditor } from "@/components/compose-editor";

export const metadata: Metadata = { title: "Main" };

export default function ServerMainPage({
  params,
}: PageProps<"/dashboard/servers/[id]/main">) {
  return <Main params={params} />;
}

async function Main({
  params,
}: {
  params: PageProps<"/dashboard/servers/[id]/main">["params"];
}) {
  const { id } = await params;
  return (
    <div className="h-full min-h-0 p-4 sm:p-6">
      <ComposeEditor serverId={Number(id)} />
    </div>
  );
}
