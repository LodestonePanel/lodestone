import { type NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "granite_session";
const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";

/**
 * Auth gate before rendering. A missing or expired session is redirected to
 * /login here, so cached page data never has to throw a redirect from inside a
 * Suspense boundary (which breaks instant-navigation validation).
 *
 * The request goes through the app's own /v1 rewrite, so it works with any
 * API_URL without exposing credentials to the browser or duplicating secrets.
 */
export async function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  try {
    const response = await fetch(`${API_ORIGIN}/v1/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
  } catch {
    // If the API is unreachable, let the page render its own error state.
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/settings/:path*", "/setup/:path*"],
};
