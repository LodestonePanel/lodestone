/** Per-browser record that a Minecraft EULA was accepted for a server. */
const key = (serverId: number) => `lodestone-eula-${serverId}`;

export function eulaAccepted(serverId: number) {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key(serverId)) === "accepted";
  } catch {
    return false;
  }
}

export function acceptEula(serverId: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key(serverId), "accepted");
  } catch {
    // Private browsing may block storage; acceptance still applies now.
  }
}
