import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthResponse, User } from "@/lib/types";

const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";
const SESSION_COOKIE = "granite_session";

/**
 * Data access layer for the current user. Reads the session cookie at request
 * time, so callers must render it behind a <Suspense> boundary.
 */
export async function getCurrentUser(): Promise<User> {
  "use cache: private";
  cacheLife("seconds");

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) {
    redirect("/login");
  }

  const response = await fetch(`${API_ORIGIN}/v1/auth/me`, {
    headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    cache: "no-store",
  });

  if (!response.ok) {
    redirect("/login");
  }

  const { user } = (await response.json()) as AuthResponse;
  return user;
}
