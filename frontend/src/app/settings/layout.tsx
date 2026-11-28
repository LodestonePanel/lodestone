import { PanelShell } from "@/components/panel-shell";

export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return <PanelShell>{children}</PanelShell>;
}
