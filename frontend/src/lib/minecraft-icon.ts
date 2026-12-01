import { errorMessage, filesUrl } from "@/lib/files";
import type { Server } from "@/lib/types";

/** Minecraft only shows a server icon that is a 64×64 PNG. */
const SIZE = 64;
export const MINECRAFT_ICON_FILE = "server-icon.png";

type IconSource = Pick<Server, "id" | "name" | "icon" | "avatar_key">;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the server icon."));
    image.src = src;
  });
}

/** Draw `image` so it covers the whole square, cropping the longer side. */
function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  size: number,
  inset = 0,
) {
  const scale = Math.max(
    (size - inset * 2) / image.naturalWidth,
    (size - inset * 2) / image.naturalHeight,
  );
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(
    image,
    (size - width) / 2,
    (size - height) / 2,
    width,
    height,
  );
}

/** The server's panel icon (uploaded picture, logo or initial) as a PNG. */
export async function renderMinecraftIcon(server: IconSource) {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Your browser cannot draw the server icon.");
  }
  context.imageSmoothingQuality = "high";

  if (server.avatar_key) {
    const image = await loadImage(
      `/v0/avatars/servers/${server.id}?v=${encodeURIComponent(server.avatar_key)}`,
    );
    drawCover(context, image, SIZE);
  } else {
    // The same amber tile the panel shows, on a dark base so it reads well
    // in Minecraft's server list.
    context.fillStyle = "#1c1917";
    context.fillRect(0, 0, SIZE, SIZE);
    context.fillStyle = "rgba(245, 158, 11, 0.18)";
    context.fillRect(0, 0, SIZE, SIZE);

    if (server.icon === "logo") {
      drawCover(context, await loadImage("/lodestone.png"), SIZE, 6);
    } else {
      const initial = Array.from(server.name.trim())[0]?.toUpperCase() ?? "?";
      const family = getComputedStyle(document.body).fontFamily;
      context.fillStyle = "#fcd34d";
      context.font = `600 38px ${family}`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(initial, SIZE / 2, SIZE / 2 + 2);
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Could not create the server icon.")),
      "image/png",
    );
  });
}

/**
 * Write the panel icon as the Minecraft server's server-icon.png. Minecraft
 * loads it when the server starts.
 */
export async function syncMinecraftIcon(server: IconSource) {
  const png = await renderMinecraftIcon(server);
  const response = await fetch(
    filesUrl(server.id, "/content", {
      path: MINECRAFT_ICON_FILE,
      overwrite: "true",
    }),
    { method: "PUT", headers: { "Content-Type": "image/png" }, body: png },
  );
  if (!response.ok) {
    throw new Error(
      await errorMessage(response, "Could not update the Minecraft icon."),
    );
  }
}
