"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { PasskeyManager } from "@/components/passkey-manager";
import { ProfileSettings } from "@/components/profile-settings";
import { TotpManager } from "@/components/totp-manager";

export default function Settings() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <Breadcrumb className="mb-7">
        <BreadcrumbList className="gap-1.5 text-[13px] sm:gap-2">
          <BreadcrumbItem>
            <BreadcrumbPage>Settings</BreadcrumbPage>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Security</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">Security</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Manage how you sign in to this panel.</p>

      <div className="mt-8">
        <ProfileSettings />
      </div>

      <h2 className="mt-12 text-lg font-medium tracking-[-0.02em]">Sign-in methods</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Add extra ways to secure and access your account.
      </p>
      <div className="mt-5 space-y-6">
        <PasskeyManager />
        <TotpManager />
      </div>
    </div>
  );
}
