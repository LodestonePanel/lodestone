import { PanelShell } from "@/components/panel-shell";

export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  return <PanelShell>{children}</PanelShell>;
}
