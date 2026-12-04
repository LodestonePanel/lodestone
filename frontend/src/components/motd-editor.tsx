"use client";

import {
  ImageIcon,
  LoaderCircleIcon,
  ServerIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import localFont from "next/font/local";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, filesUrl } from "@/lib/files";
import { MINECRAFT_ICON_FILE, syncMinecraftIcon } from "@/lib/minecraft-icon";
import type { PlayersResponse, ServerResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

// Monocraft is a free Minecraft-style font (see src/fonts).
const minecraft = localFont({
  src: "../fonts/Monocraft.ttf",
  weight: "400",
  style: "normal",
  display: "swap",
});

/** Minecraft's chat colors, mapped to CSS for the preview. */
const colors: Record<string, string> = {
  "0": "#000000",
  "1": "#0000aa",
  "2": "#00aa00",
  "3": "#00aaaa",
  "4": "#aa0000",
  "5": "#aa00aa",
  "6": "#ffaa00",
  "7": "#aaaaaa",
  "8": "#555555",
  "9": "#5555ff",
  a: "#55ff55",
  b: "#55ffff",
  c: "#ff5555",
  d: "#ff55ff",
  e: "#ffff55",
  f: "#ffffff",
};

const colorNames: Record<string, string> = {
  "0": "Black",
  "1": "Dark blue",
  "2": "Dark green",
  "3": "Dark aqua",
  "4": "Dark red",
  "5": "Dark purple",
  "6": "Gold",
  "7": "Gray",
  "8": "Dark gray",
  "9": "Blue",
  a: "Green",
  b: "Aqua",
  c: "Red",
  d: "Pink",
  e: "Yellow",
  f: "White",
};

const formats: Record<string, string> = {
  l: "Bold",
  o: "Italic",
  m: "Strikethrough",
  n: "Underline",
  k: "Obfuscated",
  r: "Reset",
};

/** The server list draws the MOTD in this gray unless a color code is set. */
const MOTD_GRAY = "#808080";
const CODE_GRAY = "#888888";
const OBFUSCATED_GLYPHS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#$%&?@";

type Style = {
  color?: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  underline: boolean;
  obfuscated: boolean;
};

type Segment = Style & {
  id: number;
  text: string;
  /** A formatting code such as &1, shown greyed out inside the input. */
  isCode?: boolean;
};

const plain: Style = {
  bold: false,
  italic: false,
  strike: false,
  underline: false,
  obfuscated: false,
};

function applyCode(style: Style, code: string): Style {
  if (colors[code]) {
    // As in Minecraft, a color code also clears bold, italic and the rest.
    return { ...plain, color: colors[code] };
  }
  switch (code) {
    case "l":
      return { ...style, bold: true };
    case "o":
      return { ...style, italic: true };
    case "m":
      return { ...style, strike: true };
    case "n":
      return { ...style, underline: true };
    case "k":
      return { ...style, obfuscated: true };
    default:
      return plain;
  }
}

/**
 * Split an MOTD into lines of styled segments. Formatting carries over from
 * one line to the next, like in Minecraft. Codes stay in as their own
 * segments so the layer under the input lines up with the caret.
 */
function parseMotd(motd: string): Segment[][] {
  const lines: Segment[][] = [[]];
  let id = 0;
  let buffer = "";
  let style = plain;

  const flush = () => {
    if (buffer) {
      lines[lines.length - 1].push({ id: id++, text: buffer, ...style });
      buffer = "";
    }
  };

  for (let index = 0; index < motd.length; index++) {
    const char = motd[index];
    if (char === "\n") {
      flush();
      lines.push([]);
      continue;
    }
    if ((char === "&" || char === "§") && index + 1 < motd.length) {
      const code = motd[index + 1].toLowerCase();
      if (colors[code] || formats[code]) {
        flush();
        lines[lines.length - 1].push({
          id: id++,
          text: char + motd[index + 1],
          ...plain,
          color: CODE_GRAY,
          isCode: true,
        });
        style = applyCode(style, code);
        index++;
        continue;
      }
    }
    buffer += char;
  }
  flush();
  return lines;
}

/**
 * Minecraft only understands `§` formatting codes in the MOTD, written as the
 * `§` escape in server.properties; `&` codes are shown literally. The
 * editor shows the friendlier `&` form and converts on load and save. A second
 * line is written as `\n`.
 */
const MOTD_CODE_IN_FILE = /(?:\\u00[aA]7|§)([0-9a-fk-orA-FK-OR])/g;
const MOTD_CODE_IN_EDITOR = /&([0-9a-fk-orA-FK-OR])/g;

export function motdFromFile(value: string) {
  return value.replace(MOTD_CODE_IN_FILE, "&$1").replace(/\\n/g, "\n");
}

export function motdToFile(value: string) {
  return value.replace(MOTD_CODE_IN_EDITOR, "\\u00A7$1");
}

/** Minecraft shows two MOTD lines; anything past line two joins line two. */
function limitLines(motd: string) {
  const [first = "", ...rest] = motd.split(/\r?\n/);
  return rest.length ? `${first}\n${rest.join(" ")}` : first;
}

function segmentClass(segment: Style) {
  return cn(
    segment.bold && "font-bold",
    segment.italic && "italic",
    segment.strike && "line-through",
    segment.underline && "underline",
  );
}

function scramble(text: string) {
  return text.replace(
    /\S/g,
    () =>
      OBFUSCATED_GLYPHS[Math.floor(Math.random() * OBFUSCATED_GLYPHS.length)],
  );
}

type MotdEditorProps = {
  serverId: number;
  motd: string;
  maxPlayers: string;
  onChange: (motd: string) => void;
};

export function MotdEditor({
  serverId,
  motd,
  maxPlayers,
  onChange,
}: MotdEditorProps) {
  const parsed = parseMotd(motd);
  const field = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  function insertCode(code: string) {
    const input = field.current;
    const start = input?.selectionStart ?? motd.length;
    const end = input?.selectionEnd ?? motd.length;
    onChange(`${motd.slice(0, start)}&${code}${motd.slice(end)}`);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + 2, start + 2);
    });
  }

  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
      <h3 className="font-medium">Message of the day</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        The text players see under your server in their server list. Press Enter
        for the second line, insert a color code, then check the preview.
      </p>

      <div className="mt-5 grid gap-2">
        <Label htmlFor="motd-input">MOTD</Label>
        <div className="relative">
          {/* The colored layer sits under the transparent text of the field,
              so the styling shows in the field itself and the caret works. */}
          <div
            aria-hidden
            ref={layer}
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg border border-transparent px-2.5 py-2 font-mono text-sm leading-6 whitespace-pre"
          >
            {parsed.map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines have no other identity.
              <div key={index} className="h-6">
                {line.map((segment) => (
                  <span
                    key={segment.id}
                    style={{ color: segment.color } as CSSProperties}
                    className={segmentClass(segment)}
                  >
                    {segment.text}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <Textarea
            id="motd-input"
            name="motd"
            ref={field}
            value={motd}
            rows={2}
            wrap="off"
            maxLength={256}
            spellCheck={false}
            autoComplete="off"
            placeholder={"A Minecraft Server\nOptional second line"}
            onChange={(event) => onChange(limitLines(event.target.value))}
            onKeyDown={(event) => {
              // Minecraft has room for two lines only.
              if (event.key === "Enter" && motd.includes("\n")) {
                event.preventDefault();
              }
            }}
            onScroll={(event) => {
              if (layer.current) {
                layer.current.scrollLeft = event.currentTarget.scrollLeft;
                layer.current.scrollTop = event.currentTarget.scrollTop;
              }
            }}
            className="relative z-10 min-h-0 resize-none overflow-x-auto overflow-y-hidden font-mono leading-6 whitespace-pre text-transparent caret-foreground [field-sizing:fixed] text-sm"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {Object.entries(colors).map(([code, color]) => (
          <Button
            key={code}
            type="button"
            variant="outline"
            size="icon"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertCode(code)}
            title={`&${code} ${colorNames[code]}`}
            aria-label={`Insert ${colorNames[code]} color code`}
            className="size-7 rounded-md border transition-transform hover:scale-110"
            style={{ backgroundColor: color }}
          />
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
        {Object.entries(formats).map(([code, label]) => (
          <Button
            key={code}
            type="button"
            variant="outline"
            size="sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertCode(code)}
            title={`&${code} ${label}`}
            aria-label={`Insert ${label} format code`}
            className="h-7 rounded-md border px-2 font-mono text-xs text-muted-foreground hover:bg-accent"
          >
            &{code}
          </Button>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        Codes: 0–f set a color (and clear bold and the rest), l bold, o italic,
        m strikethrough, n underline, k obfuscated, r resets. Restart the server
        to show the new MOTD to players.
      </p>

      <div className="mt-6 grid gap-2">
        <p className="text-sm font-medium">Preview in Minecraft</p>
        <ServerListPreview
          serverId={serverId}
          lines={parsed}
          maxPlayers={maxPlayers}
        />
        <p className="text-xs leading-5 text-muted-foreground">
          Close to what the multiplayer screen shows. Text that is too wide is
          cut off in Minecraft, so keep each line short.
        </p>
      </div>
    </div>
  );
}

function ServerListPreview({
  serverId,
  lines,
  maxPlayers,
}: {
  serverId: number;
  lines: Segment[][];
  maxPlayers: string;
}) {
  const [online, setOnline] = useState<number | null>(null);
  const [iconFailed, setIconFailed] = useState(false);
  const [iconVersion, setIconVersion] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [, setTick] = useState(0);
  const obfuscated = lines.some((line) =>
    line.some((segment) => segment.obfuscated && !segment.isCode),
  );

  useEffect(() => {
    let active = true;
    fetch(`/v0/servers/${serverId}/players`)
      .then((response) =>
        response.ok ? (response.json() as Promise<PlayersResponse>) : null,
      )
      .then((data) => {
        if (active && data) {
          setOnline(data.online.length);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [serverId]);

  // Obfuscated text flickers through random characters, like in the game.
  useEffect(() => {
    if (!obfuscated || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = setInterval(() => setTick((tick) => tick + 1), 70);
    return () => clearInterval(timer);
  }, [obfuscated]);

  async function applyPanelIcon() {
    setSyncing(true);
    try {
      const response = await fetch(`/v0/servers/${serverId}`);
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not load the server."),
        );
      }
      const { server } = (await response.json()) as ServerResponse;
      await syncMinecraftIcon(server);
      setIconFailed(false);
      setIconVersion((version) => version + 1);
      toast.success("Minecraft server icon updated", {
        description: "Players see it after the next server restart.",
      });
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not update the Minecraft icon.",
      );
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto rounded-lg border bg-[#0b0b0b] bg-[radial-gradient(circle_at_50%_0%,#2a2a2a,transparent_70%)] p-4 sm:p-6">
        <div
          className={cn(
            minecraft.className,
            "relative mx-auto flex h-[72px] w-[610px] gap-1.5 bg-black/60 p-1 text-base leading-[18px] text-white outline-2 outline-[#808080]",
          )}
        >
          {iconFailed ? (
            <span className="grid size-16 shrink-0 place-items-center bg-[#2b2b2b] text-[#808080]">
              <HugeiconsIcon icon={ServerIcon} className="size-7" />
            </span>
          ) : (
            // biome-ignore lint/performance/noImgElement: a private file from the server, not a static asset.
            <img
              src={filesUrl(serverId, "/download", {
                path: MINECRAFT_ICON_FILE,
                v: String(iconVersion),
              })}
              alt=""
              width={64}
              height={64}
              onError={() => setIconFailed(true)}
              className="size-16 shrink-0 [image-rendering:pixelated]"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <span className="truncate">Minecraft Server</span>
              <span className="flex shrink-0 items-start gap-2 text-[#808080]">
                {online ?? "?"}/{maxPlayers || "20"}
                <span aria-hidden className="mt-0.5 flex items-end gap-0.5">
                  {[4, 6, 9, 12, 15].map((height) => (
                    <span
                      key={height}
                      className="w-0.5 bg-[#55ff55]"
                      style={{ height }}
                    />
                  ))}
                </span>
              </span>
            </div>
            {[0, 1].map((index) => (
              <p
                key={index}
                className="overflow-hidden whitespace-pre"
                style={{ color: MOTD_GRAY }}
              >
                {(lines[index] ?? [])
                  .filter((segment) => !segment.isCode)
                  .map((segment) => (
                    <span
                      key={segment.id}
                      style={{ color: segment.color }}
                      className={segmentClass(segment)}
                    >
                      {segment.obfuscated
                        ? scramble(segment.text)
                        : segment.text}
                    </span>
                  ))}
                {"​"}
              </p>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs leading-5 text-muted-foreground">
          {iconFailed
            ? "No server icon yet. Minecraft shows a default picture."
            : "The icon comes from server-icon.png."}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={syncing}
          onClick={() => void applyPanelIcon()}
        >
          {syncing ? (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          ) : (
            <HugeiconsIcon icon={ImageIcon} data-icon="inline-start" />
          )}
          Use the panel icon
        </Button>
      </div>
    </div>
  );
}
