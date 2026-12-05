import type { Server, Service } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const getServices = () => request<Service[]>("/api/services");
export const getServers = () => request<Server[]>("/api/servers");

export const createService = (key: string, source: string) =>
  request<Service>("/api/services", {
    method: "POST",
    body: JSON.stringify({ key, source }),
  });

export const updateService = (key: string, source: string) =>
  request<Service>(`/api/services/${encodeURIComponent(key)}`, {
    method: "PUT",
    body: JSON.stringify({ key, source }),
  });

export const deleteService = (key: string) =>
  request<void>(`/api/services/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });

/** Shells installed on the backend host, for the install script entrypoint. */
export const getShells = () => request<string[]>("/api/shells");

export const createServer = (name: string, serviceKey: string) =>
  request<Server>("/api/servers", {
    method: "POST",
    body: JSON.stringify({ name, serviceKey }),
  });
