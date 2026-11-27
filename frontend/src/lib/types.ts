export type User = {
  id: number;
  email: string;
  username: string;
};

export type AuthResponse = {
  user: User;
};

export type UserSummary = {
  id: number;
  username: string;
};

export type UsersResponse = {
  users: UserSummary[];
};

/** `provisioning` while the container is pulled/created, then `ready` or `failed`. */
export type ServerStatus = "provisioning" | "ready" | "failed";

export type Server = {
  id: number;
  name: string;
  description: string;
  owner: UserSummary;
  port: number;
  status: ServerStatus;
  error: string | null;
  created_at: number;
};

/** A server with the live container state, when known. */
export type ServerWithState = Server & {
  /** Live container state such as `running` or `exited`. */
  container_state?: string;
};

export type ServersResponse = {
  servers: ServerWithState[];
};

export type ServerResponse = {
  server: Server;
  /** Live container state such as `running` or `exited`, when known. */
  container_state?: string;
};

export type ApiErrorBody = {
  error?: string;
};

/** Messages sent by the console WebSocket. */
export type ConsoleEvent =
  | { type: "status"; status: ServerStatus; error: string | null }
  | { type: "log"; line: string }
  | { type: "response"; command: string; output: string; ok: boolean }
  | { type: "closed"; reason: string };

export type FileEntryKind = "directory" | "file" | "other";

export type FileEntry = {
  name: string;
  kind: FileEntryKind;
  size: number;
  /** Unix timestamp in seconds. */
  modified: number;
};

export type FileListResponse = {
  path: string;
  entries: FileEntry[];
};

export type FileContentResponse = {
  path: string;
  content: string;
};
