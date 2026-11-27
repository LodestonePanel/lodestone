import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-black">
      <div className="w-full max-w-lg text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Granite
        </h1>
        <p className="mt-4 text-lg text-zinc-600 dark:text-zinc-400">
          A minimal full-stack auth example: Next.js on the front, a Rust axum
          API and SQLite on the back.
        </p>
        <div className="mt-10 flex items-center justify-center gap-4">
          <Link
            href="/login"
            className="rounded-lg bg-zinc-900 px-5 py-2.5 font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-300"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-lg border border-black/15 px-5 py-2.5 font-medium text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-50 dark:hover:bg-zinc-900"
          >
            Create account
          </Link>
          <Link
            href="/dashboard"
            className="font-medium text-zinc-600 underline underline-offset-4 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-50"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
