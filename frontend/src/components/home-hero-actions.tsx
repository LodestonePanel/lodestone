"use client";

import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";

type User = { email: string; username: string; role: string };

/**
 * The primary landing-page actions follow the visitor's session.
 * Runs on the client (fetching /v0/auth/me via the app's /v0 rewrite) so the
 * buttons swap between "Create an account / Sign in" and
 * "Go to dashboard / View profile" without requiring a dynamic route.
 */
export function HomeHeroActions() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/v0/auth/me", { cache: "no-store", credentials: "include" })
      .then((response) => {
        if (!response.ok) return null;
        return response.json() as Promise<{ user: User }>;
      })
      .then((data) => {
        if (!cancelled) setUser(data?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <GuestHeroActions />;

  if (user) {
    return (
      <>
        <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
          Go to dashboard
          <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
        </Link>
        <Link
          href="/settings"
          className={buttonVariants({ size: "lg", variant: "outline" })}
        >
          View profile
        </Link>
      </>
    );
  }

  return <GuestHeroActions />;
}

function GuestHeroActions() {
  return (
    <>
      <Link href="/register" className={buttonVariants({ size: "lg" })}>
        Create an account
        <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
      </Link>
      <Link
        href="/login"
        className={buttonVariants({ size: "lg", variant: "outline" })}
      >
        Sign in
      </Link>
    </>
  );
}
