"use client";

import { ServerIcon } from "lucide-react";
import { Pixelify_Sans } from "next/font/google";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { filesUrl } from "@/lib/files";
import type { PlayersResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

// A free pixel font; Minecraft's own font may not be shipped.
const pixel = Pixelify_Sans({ subsets: ["latin"], weight: ["400", "700"] });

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

/** The MOTD as exactly two lines; anything past line two joins line two. */
function splitLines(motd: string): [string, string] {
  const [first = "", ...rest] = motd.split("\n");
  return [first, rest.join(" ")];
}

function joinLines([first, second]: [string, string]) {
  return second ? `${first}\n${second}` : first;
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
  const lines = splitLines(motd);
  const parsed = parseMotd(joinLines(lines));
  const firstInput = useRef<HTMLInputElement>(null);
  const secondInput = useRef<HTMLInputElement>(null);
  const firstLayer = useRef<HTMLDivElement>(null);
  const secondLayer = useRef<HTMLDivElement>(null);
  const inputs = [firstInput, secondInput];
  const layers = [firstLayer, secondLayer];
  // Code buttons insert into whichever line was used last.
  const activeLine = useRef(0);

  function setLine(index: number, value: string) {
    const next: [string, string] = [...lines];
    next[index] = value.replace(/\r?\n/g, " ");
    onChange(joinLines(next));
  }

  function insertCode(code: string) {
    const index = activeLine.current;
    const input = inputs[index].current;
    const text = lines[index];
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? text.length;
    setLine(index, `${text.slice(0, start)}&${code}${text.slice(end)}`);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + 2, start + 2);
    });
  }

  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
      <h3 className="font-medium">Message of the day</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        The text players see under your server in their server list. It has two
        lines; insert a color code, then check the preview.
      </p>

      <div className="mt-5 grid gap-4">
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: there are always exactly two lines.
          <div key={index} className="grid gap-2">
            <Label htmlFor={`motd-line-${index}`}>Line {index + 1}</Label>
            <div className="relative">
              {/* The colored layer sits under a transparent input so the
                  styling shows in the field itself and the caret stays usable. */}
              <div
                aria-hidden
                ref={layers[index]}
                className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2.5 font-mono text-sm"
              >
                <span className="flex-none whitespace-pre">
                  {(parsed[index] ?? []).map((segment) => (
                    <span
                      key={segment.id}
                      style={{ color: segment.color } as CSSProperties}
                      className={segmentClass(segment)}
                    >
                      {segment.text}
                    </span>
                  ))}
                </span>
              </div>
              <Input
                id={`motd-line-${index}`}
                name={`motd-line-${index}`}
                ref={inputs[index]}
                value={line}
                maxLength={128}
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  index === 0 ? "A Minecraft Server" : "Optional second line"
                }
                onFocus={() => {
                  activeLine.current = index;
                }}
                onChange={(event) => setLine(index, event.target.value)}
                onKeyDown={(event) => {
                  // Enter moves to the second line, like starting a new line.
                  if (event.key === "Enter" && index === 0) {
                    event.preventDefault();
                    inputs[1].current?.focus();
                  }
                }}
                onScroll={(event) => {
                  const layer = layers[index].current;
                  if (layer) {
                    layer.scrollLeft = event.currentTarget.scrollLeft;
                  }
                }}
                className="relative z-10 font-mono text-sm text-transparent caret-foreground"
              />
            </div>
          </div>
        ))}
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
          lines={parsed.slice(0, 2)}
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

  return (
    <div className="overflow-x-auto rounded-lg border bg-[#0b0b0b] bg-[radial-gradient(circle_at_50%_0%,#2a2a2a,transparent_70%)] p-4 sm:p-6">
      <div
        className={cn(
          pixel.className,
          "relative mx-auto flex h-[72px] w-[610px] gap-1.5 bg-black/60 p-1 text-base leading-[18px] text-white outline-2 outline-[#808080]",
        )}
      >
        {iconFailed ? (
          <span className="grid size-16 shrink-0 place-items-center bg-[#2b2b2b] text-[#808080]">
            <ServerIcon className="size-7" />
          </span>
        ) : (
          // biome-ignore lint/performance/noImgElement: a private file from the server, not a static asset.
          <img
            src={filesUrl(serverId, "/download", { path: "server-icon.png" })}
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
                    {segment.obfuscated ? scramble(segment.text) : segment.text}
                  </span>
                ))}
              {"​"}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
