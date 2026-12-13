import type {
  AuthResponse,
  CreateServerInput,
  CreationChallengeResponse,
  Passkey,
  PasskeyCredentialJSON,
  RequestChallengeResponse,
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

export interface LoginResponse {
  user?: User;
  totpRequired?: boolean;
  username?: string;
}

export const login = (username: string, password: string) =>
  request<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });

export const logout = () => request<void>("/api/auth/logout", { method: "POST" });

export const getMe = () => request<User>("/api/auth/me");

/** Absolute URL for a user's avatar, or null when they have none. */
export const getAvatarUrl = (user: User): string | null =>
  user.avatarUrl ? `${API_BASE}${user.avatarUrl}` : null;

export interface UpdateProfileInput {
  displayName: string;
  username: string;
  email: string;
}

export const updateProfile = (input: UpdateProfileInput) =>
  request<User>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const changePassword = (currentPassword: string, newPassword: string) =>
  request<void>("/api/auth/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });

export const uploadAvatar = (dataUrl: string) =>
  request<User>("/api/auth/avatar", {
    method: "POST",
    body: JSON.stringify({ data: dataUrl }),
  });

export const deleteAvatar = () => request<void>("/api/auth/avatar", { method: "DELETE" });

// --- Passkeys ---------------------------------------------------------------

export const startPasskeyRegistration = (name: string) =>
  request<{ challenge: CreationChallengeResponse }>("/api/auth/passkeys", {
    method: "POST",
    body: JSON.stringify({ name }),
  });

export const finishPasskeyRegistration = (credential: PasskeyCredentialJSON) =>
  request<void>("/api/auth/passkeys/finish", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });

export const listPasskeys = () => request<{ passkeys: Passkey[] }>("/api/auth/passkeys");

export const deletePasskey = (id: string) =>
  request<void>(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });

export const startPasskeyLogin = (username: string) =>
  request<{ challenge: RequestChallengeResponse; authId: string }>(
    "/api/auth/passkeys/login/start",
    { method: "POST", body: JSON.stringify({ username }) },
  );

export const finishPasskeyLogin = (credential: PasskeyCredentialJSON, authId: string) =>
  request<AuthResponse>("/api/auth/passkeys/login/finish", {
    method: "POST",
    body: JSON.stringify({ credential, authId }),
  });

export const startDiscoverableLogin = () =>
  request<{ challenge: RequestChallengeResponse; authId: string }>(
    "/api/auth/passkeys/login/discoverable/start",
    { method: "POST" },
  );

export const finishDiscoverableLogin = (credential: PasskeyCredentialJSON, authId: string) =>
  request<AuthResponse>("/api/auth/passkeys/login/discoverable/finish", {
    method: "POST",
    body: JSON.stringify({ credential, authId }),
  });

// --- TOTP (Authenticator App) -----------------------------------------------

export interface TotpSetupResponse {
  secret: string;
  uri: string;
  qrCodeBase64: string;
}

export interface TotpStatus {
  enabled: boolean;
}

export const getTotpSetup = () => request<TotpSetupResponse>("/api/auth/totp/setup");

export const enableTotp = (secret: string, code: string) =>
  request<void>("/api/auth/totp/enable", {
    method: "POST",
    body: JSON.stringify({ secret, code }),
  });

export const disableTotp = (code: string) =>
  request<void>("/api/auth/totp/disable", {
    method: "POST",
    body: JSON.stringify({ code }),
  });

export const getTotpStatus = () => request<TotpStatus>("/api/auth/totp/status");

export const verifyTotpLogin = (username: string, code: string) =>
  request<AuthResponse>("/api/auth/totp/verify", {
    method: "POST",
    body: JSON.stringify({ username, code }),
  });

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

export const serverAction = (
  id: string,
  action: "start" | "stop" | "restart" | "suspend" | "resume" | "delete",
) =>
  request<Server>(`/api/servers/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
  });

export interface ServerFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
}

export const getServerFiles = (id: string, path?: string) =>
  request<ServerFileEntry[]>(
    `/api/servers/${encodeURIComponent(id)}/files${path ? `?path=${encodeURIComponent(path)}` : ""}`,
  );

export const getServerFileContent = (id: string, path: string) =>
  request<{ content: string }>(
    `/api/servers/${encodeURIComponent(id)}/file/${encodeURIComponent(path)}`,
  );

export const saveServerFileContent = (id: string, path: string, content: string) =>
  request<void>(`/api/servers/${encodeURIComponent(id)}/file/${encodeURIComponent(path)}`, {
    method: "POST",
    body: JSON.stringify({ content }),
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
