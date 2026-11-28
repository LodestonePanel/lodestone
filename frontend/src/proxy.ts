import { type NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "granite_session";

/**
 * Optimistic pre-filter: send visitors without a session cookie to /login
 * before the page renders. The dashboard's data access layer still validates
 * the session against the API, so a stale cookie is never enough to get in.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/settings/:path*"],
};
