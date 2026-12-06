import type { ConnectionState } from "@/lib/types";

export const connectionLabels: Record<ConnectionState, string> = {
  online: "Online",
  offline: "Offline",
  authenticationFailed: "Authentication failed",
  unreachable: "Unreachable",
  error: "Error",
};

export type ConnectionBadgeVariant = "default" | "destructive" | "outline";

export function connectionVariant(state: ConnectionState): ConnectionBadgeVariant {
  if (state === "online") return "default";
  if (state === "authenticationFailed" || state === "error") return "destructive";
  return "outline";
}
