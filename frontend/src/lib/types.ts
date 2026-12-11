/** A signed-in panel account. The first account ever created is an admin. */
export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  /** Relative path; prepend the API base with `getAvatarUrl`. */
  avatarUrl: string | null;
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

/** A registered passkey belonging to the signed-in user. */
export interface Passkey {
  id: string;
  name: string;
  createdAt: string;
}

// --- TOTP (Authenticator App) -----------------------------------------------

export interface TotpSetupResponse {
  secret: string;
  uri: string;
  qrCodeBase64: string;
}

export interface TotpStatus {
  enabled: boolean;
}

// --- WebAuthn wire types ----------------------------------------------------
// webauthn-rs serialises binary fields as unpadded base64url strings. The
// helpers in lib/webauthn.ts convert them to/from the ArrayBuffers that the
// browser's Credential Management API expects.

export interface CredentialDescriptorJSON {
  type: "public-key";
  id: string;
  transports?: string[];
}

export interface CreationChallengeResponse {
  publicKey: {
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    challenge: string;
    pubKeyCredParams: { type: "public-key"; alg: number }[];
    timeout?: number;
    attestation?: string;
    excludeCredentials?: CredentialDescriptorJSON[];
    authenticatorSelection?: {
      authenticatorAttachment?: string;
      residentKey?: string;
      requireResidentKey?: boolean;
      userVerification?: string;
    };
  };
}

export interface RequestChallengeResponse {
  publicKey: {
    challenge: string;
    rpId: string;
    allowCredentials?: CredentialDescriptorJSON[];
    timeout?: number;
    userVerification?: string;
  };
}

/** A credential produced by the browser, normalised for the backend. */
export interface PasskeyCredentialJSON {
  id: string;
  rawId: string;
  type: string;
  response: {
    clientDataJSON: string;
    attestationObject?: string;
    authenticatorData?: string;
    signature?: string;
    userHandle?: string | null;
  };
  clientExtensionResults?: Record<string, unknown>;
  authenticatorAttachment?: string | null;
}
