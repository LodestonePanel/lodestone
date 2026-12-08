import type {
  AuthResponse,
  CreateServerInput,
  Node,
  NodeConnection,
  NodePayload,
  Server,
  ServerLogs,
  ServerStats,
  Service,
  User,
} from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Sessions live in an HttpOnly cookie set by the backend. The browser sends
  // it automatically; include credentials so cross-origin dev requests work.
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...init?.headers,
    },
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

export const register = (username: string, password: string) =>
  request<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });

export const login = (username: string, password: string) =>
  request<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });

export const logout = () => request<void>("/api/auth/logout", { method: "POST" });

export const getMe = () => request<User>("/api/auth/me");

export const getServices = () => request<Service[]>("/api/services");
export const getServers = () => request<Server[]>("/api/servers");
export const getServer = (id: string) => request<Server>(`/api/servers/${encodeURIComponent(id)}`);
export const getServerStats = (id: string) =>
  request<ServerStats>(`/api/servers/${encodeURIComponent(id)}/stats`);
export const getServerLogs = (id: string) =>
  request<ServerLogs>(`/api/servers/${encodeURIComponent(id)}/logs`);
export const sendServerCommand = (id: string, command: string) =>
  request<void>(`/api/servers/${encodeURIComponent(id)}/command`, {
    method: "POST",
    body: JSON.stringify({ command }),
  });

export const serverAction = (id: string, action: "start" | "stop" | "restart") =>
  request<Server>(`/api/servers/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
  });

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

export const getNodes = () => request<Node[]>("/api/nodes");

export const createNode = (payload: NodePayload) =>
  request<Node>("/api/nodes", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const updateNode = (id: string, payload: NodePayload) =>
  request<Node>(`/api/nodes/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

export const deleteNode = (id: string) =>
  request<void>(`/api/nodes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

export const testNodeConnection = (id: string) =>
  request<NodeConnection>(`/api/nodes/${encodeURIComponent(id)}/test`, {
    method: "POST",
  });

export const createServer = (input: CreateServerInput) =>
  request<Server>("/api/servers", {
    method: "POST",
    body: JSON.stringify(input),
  });
