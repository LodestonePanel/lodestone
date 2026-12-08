/** A signed-in panel account. The first account ever created is an admin. */
export interface User {
  id: string;
  username: string;
  role: "admin" | "user";
  createdAt: number;
}

/** The session is an HttpOnly cookie; only the public user is returned. */
export interface AuthResponse {
  user: User;
}

/** A named Docker image defined by a service ("egg"). */
export interface DockerImage {
  name: string;
  image: string;
}

/** A service ("egg") loaded from a TOML file by the backend. */
export interface Service {
  key: string;
  name: string;
  author: string;
  description: string;
  /** Default container image, e.g. itzg/minecraft-server. */
  image: string;
  /** Minecraft platform. Empty means run the image as-is. */
  software: string;
  startupCommand: string;
  containerPort: number;
  memoryMb: number;
  cpuCores: number;
  /** Named images offered when creating a server. */
  dockerImages: DockerImage[];
  /** Original TOML text, used by the editor. */
  source: string;
}

export type ConnectionState =
  | "online"
  | "offline"
  | "authenticationFailed"
  | "unreachable"
  | "error";

export interface NodeInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  podmanAvailable: boolean;
}

export interface NodeConnection {
  state: ConnectionState;
  message?: string;
  info?: NodeInfo;
}

/** Public node data — authentication keys are never part of this type. */
export interface Node {
  id: string;
  name: string;
  description: string;
  url: string;
  connection: NodeConnection;
}

export interface NodePayload {
  name: string;
  description: string;
  url: string;
  /** Empty or omitted when editing keeps the stored key. */
  key?: string;
}

export type LimitMode = "unlimited" | "limited";
export type SwapMode = LimitMode | "disabled";

export interface ResourceLimit {
  mode: LimitMode;
  value: number | null;
}

export interface SwapLimit {
  mode: SwapMode;
  value: number | null;
}

export interface ServerResources {
  cpu: ResourceLimit;
  memory: ResourceLimit;
  disk: ResourceLimit;
  swap: SwapLimit;
  oomKiller: boolean;
}

export interface Allocation {
  address: string;
  port: number;
}

export interface CreateServerInput {
  name: string;
  description: string;
  nodeId: string;
  serviceKey: string;
  imageName: string;
  image: string;
  allocation: Allocation;
  resources: ServerResources;
}

/** A server backed by a Podman container. */
export interface Server {
  id: string;
  name: string;
  description?: string;
  serviceKey: string;
  software: string;
  image: string;
  imageName?: string;
  nodeId?: string;
  nodeName?: string;
  address?: string;
  port: number;
  status: string;
  resources?: ServerResources;
}

/** Live usage reported by the daemon for a server's container. */
export interface ServerStats {
  cpuPercent: number;
  memoryUsedMib: number;
  memoryLimitMib: number;
  diskUsedMib: number;
}

/** Console output for a server's container. */
export interface ServerLogs {
  lines: string[];
}
