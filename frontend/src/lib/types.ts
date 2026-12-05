/** A service ("egg") loaded from a TOML file by the backend. */
export interface Service {
  key: string;
  name: string;
  author: string;
  description: string;
  /** Container image, e.g. itzg/minecraft-server or redis:7-alpine. */
  image: string;
  /** Minecraft platform. Empty means run the image as-is. */
  software: string;
  startupCommand: string;
  containerPort: number;
  memoryMb: number;
  cpuCores: number;
  /** Original TOML text, used by the editor. */
  source: string;
}

/** A server backed by a Podman container. */
export interface Server {
  id: string;
  name: string;
  serviceKey: string;
  software: string;
  image: string;
  port: number;
  status: string;
}
