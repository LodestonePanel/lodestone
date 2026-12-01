import type { ApiErrorBody } from "@/lib/types";

/**
 * Call the API from the browser. Relative `/v0/...` paths go through the
 * Next.js rewrite, so the session cookie is sent same-origin. Resolves to the
 * parsed JSON body (or `null` for empty responses such as 204) and throws an
 * `Error` carrying the API's message for every non-2xx response.
 *
 * Server Components use `apiGet` from `@/lib/api` instead.
 */
export async function apiRequest<T = null>(
  path: string,
  {
    method = "GET",
    body,
    fallbackError = "The request failed. Try again.",
  }: { method?: string; body?: unknown; fallbackError?: string } = {},
): Promise<T> {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(error.error ?? fallbackError);
  }
  if (response.status === 204) return null as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Message of a caught error, or `fallback` for non-`Error` values. */
export function causeMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}
