import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthResponse, User } from "@/lib/types";

const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";
const SESSION_COOKIE = "granite_session";

/**
 * Data access layer for the current user. Reads the session cookie at request
 * time, so callers must render it behind a <Suspense> boundary.
 *
 * Returns `null` for a missing or expired session instead of throwing: a
 * redirect from inside a cached read breaks instant-navigation validation when
 * it happens in a shared layout. Callers that require a user use
 * {@link requireUser}, which redirects from inside the page's own boundary.
 */
export async function getCurrentUser(): Promise<User | null> {
  "use cache: private";
  cacheLife("seconds");

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const response = await fetch(`${API_ORIGIN}/v1/auth/me`, {
    headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    cache: "no-store",
  });

  if (!response.ok) return null;

  const { user } = (await response.json()) as AuthResponse;
  return user;
}

/** Page-level guard: redirects unauthenticated visitors to the login page. */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
