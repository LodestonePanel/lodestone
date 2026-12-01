import { cacheLife, cacheTag } from "next/cache";
import { cookies } from "next/headers";

const API_ORIGIN = process.env.API_URL ?? "http://localhost:3001";
const SESSION_COOKIE = "granite_session";

type JsonInit = Omit<RequestInit, "body"> & {
  body?: unknown;
  method?: string;
};

/**
 * GET an API resource on the server with the visitor's session cookie.
 * Resolves to `null` when the session is missing, invalid, or the resource is
 * not found. Page-level guards handle sign-in redirects. Reads cookies, so
 * render callers behind <Suspense>.
 *
 * This is a private Cache Function: results are deduplicated within a request
 * and kept in the client router briefly, never in a shared server cache.
 */
export async function apiGet<T>(path: string): Promise<T | null> {
  "use cache: private";
  cacheLife("seconds");
  cacheTag(`api:${path}`);

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const response = await fetch(`${API_ORIGIN}${path}`, {
    headers: { Cookie: `${SESSION_COOKIE}=${token}` },
    cache: "no-store",
  });

  if (response.status === 401 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`GET ${path} failed with status ${response.status}.`);
  }

  return (await response.json()) as T;
}

/**
 * Call an API endpoint from the browser with a JSON body. Relative paths go
 * through the `/v0` rewrite so the session cookie is sent same-origin.
 * Resolves to `null` on 401/404; throws on other failures.
 */
export async function apiFetch<T>(
  path: string,
  init: JsonInit,
): Promise<T | null> {
  const body = init.body !== undefined ? JSON.stringify(init.body) : undefined;
  const response = await fetch(path, {
    ...init,
    body,
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  });

  if (response.status === 401 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(body.error ?? `Request failed with status ${response.status}.`);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return null;
  }
  return (await response.json()) as T;
}

/**
 * DELETE an API endpoint from the browser. Relative paths go through the
 * `/v0` rewrite so the session cookie is sent same-origin.
 */
export async function apiDelete<T>(
  path: string,
): Promise<T | null> {
  const response = await fetch(path, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });

  if (response.status === 401 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(body.error ?? `Request failed with status ${response.status}.`);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return null;
  }
  return (await response.json()) as T;
}

export type ApiErrorBody = {
  error?: string;
};
