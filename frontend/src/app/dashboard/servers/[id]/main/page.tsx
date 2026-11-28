import { redirect } from "next/navigation";

/** The compose.yaml editor now lives in Settings; keep old links working. */
export default async function LegacyMainPage({
  params,
}: PageProps<"/dashboard/servers/[id]/main">) {
  const { id } = await params;
  redirect(`/dashboard/servers/${id}/settings`);
}
