import Link from "next/link";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { getCurrentUser } from "@/lib/auth";

export default function DashboardPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-12 dark:bg-black">
      <Suspense
        fallback={
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Loading your dashboard…
          </p>
        }
      >
        <Dashboard />
      </Suspense>
    </main>
  );
}

async function Dashboard() {
  const user = await getCurrentUser();

  return (
    <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-8 shadow-sm dark:border-white/10 dark:bg-zinc-900">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
            Dashboard
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Hello, {user.username}
          </h1>
        </div>
        <LogoutButton />
      </div>

      <dl className="mt-8 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 border-t border-black/10 pt-6 text-sm dark:border-white/10">
        <dt className="font-medium text-zinc-500 dark:text-zinc-400">Email</dt>
        <dd className="text-zinc-900 dark:text-zinc-100">{user.email}</dd>
        <dt className="font-medium text-zinc-500 dark:text-zinc-400">
          Username
        </dt>
        <dd className="text-zinc-900 dark:text-zinc-100">{user.username}</dd>
      </dl>

      <p className="mt-8 text-sm text-zinc-600 dark:text-zinc-400">
        You are signed in. This page is only visible to authenticated users.
      </p>

      <Link
        href="/"
        className="mt-4 inline-block text-sm font-medium text-zinc-900 underline underline-offset-4 dark:text-zinc-50"
      >
        Back to home
      </Link>
    </div>
  );
}
