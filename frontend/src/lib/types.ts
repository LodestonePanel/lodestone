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

export type ServersResponse = {
  servers: Server[];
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
