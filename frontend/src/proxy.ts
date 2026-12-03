import { type NextRequest, NextResponse } from "next/server";

import {
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  sessionToken,
} from "@/lib/session";

const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";
/** Pages that only make sense while signed out. */
const AUTH_PAGES = new Set(["/login", "/register"]);

/**
 * Auth gate before rendering. Protected pages redirect to /login without a
 * session, and the sign-in pages redirect to /dashboard with one, so cached
 * page data never has to throw a redirect from inside a Suspense boundary
 * (which breaks instant-navigation validation).
 *
 * The request goes through the app's own /v0 rewrite, so it works with any
 * API_URL without exposing credentials to the browser or duplicating secrets.
 */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname.replace(/\/+$/, "") || "/";
  const isAuthPage = AUTH_PAGES.has(pathname);
  const token = sessionToken(request.cookies);

  if (!token) {
    return isAuthPage
      ? NextResponse.next()
      : NextResponse.redirect(new URL("/login", request.url));
  }

  let session: "valid" | "invalid" | "unknown" = "unknown";
  try {
    const response = await fetch(`${API_ORIGIN}/v0/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
    });
    session = response.ok ? "valid" : "invalid";
  } catch {
    // If the API is unreachable, let the page render its own error state.
  }

  if (isAuthPage) {
    if (session === "valid") {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    // A stale cookie would otherwise keep being sent to the sign-in form.
    const next = NextResponse.next();
    if (session === "invalid") {
      next.cookies.delete(SESSION_COOKIE);
      next.cookies.delete(LEGACY_SESSION_COOKIE);
    }
    return next;
  }

  if (session === "invalid") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const next = NextResponse.next();
  // Move a sign-in from before the rename to the new cookie name. The API
  // still decides when the session expires.
  if (!request.cookies.has(SESSION_COOKIE)) {
    next.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: request.nextUrl.protocol === "https:",
      maxAge: 365 * 24 * 60 * 60,
    });
    next.cookies.delete(LEGACY_SESSION_COOKIE);
  }
  return next;
}

export const config = {
  matcher: [
    "/login",
    "/register",
    "/dashboard/:path*",
    "/settings/:path*",
    "/setup/:path*",
  ],
};
