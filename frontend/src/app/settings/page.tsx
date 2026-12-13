"use client";

import { ShieldCheck, UserRound } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useRef } from "react";

import { PasskeyManager } from "@/components/passkey-manager";
import { AccountSettings, AvatarSettings, PasswordSettings } from "@/components/profile-settings";
import { TotpManager } from "@/components/totp-manager";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";

export const dynamic = "force-dynamic";

const SECTIONS = [
  {
    value: "profile",
    label: "Profile",
    description: "Your picture and how you appear on this panel.",
    icon: UserRound,
  },
  {
    value: "security",
    label: "Security",
    description: "Password, passkeys, and your authenticator app.",
    icon: ShieldCheck,
  },
] as const;

const SECTION_VALUES = SECTIONS.map((section) => section.value) as ["profile", "security"];

export default function Settings() {
  const [queryTab, setTab] = useQueryState("tab", parseAsStringLiteral(SECTION_VALUES));
  const tab = queryTab ?? "profile";
  const synced = useRef(false);

  // Always show a concrete tab in the URL, including the default one.
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    if (queryTab === null) void setTab("profile", { history: "replace" });
  }, [queryTab, setTab]);

  const section = SECTIONS.find((item) => item.value === tab) ?? SECTIONS[0];

  return (
    <SidebarProvider className="min-h-0" style={{ minHeight: 0 }}>
      <Sidebar collapsible="icon" style={{ top: "3rem", height: "calc(100svh - 3rem)" }}>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Settings</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {SECTIONS.map(({ value, label, icon: Icon }) => (
                  <SidebarMenuItem key={value}>
                    <SidebarMenuButton
                      isActive={tab === value}
                      tooltip={label}
                      onClick={() => void setTab(value, { history: "push" })}
                    >
                      <Icon />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarRail />
      </Sidebar>

      <SidebarInset>
        <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          <div className="mb-4 flex items-center gap-2 md:hidden">
            <SidebarTrigger />
            <span className="text-sm text-muted-foreground">{section.label}</span>
          </div>

          <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">
            {section.label}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{section.description}</p>

          <div className="mt-6 space-y-6">
            {tab === "profile" && (
              <>
                <AvatarSettings />
                <AccountSettings />
              </>
            )}
            {tab === "security" && (
              <>
                <PasswordSettings />
                <PasskeyManager />
                <TotpManager />
              </>
            )}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
