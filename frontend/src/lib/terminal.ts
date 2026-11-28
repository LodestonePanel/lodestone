/**
 * Turns raw terminal output into styled segments.
 *
 * The API forwards Minecraft's stdout verbatim, so a line can carry ANSI SGR
 * codes (from the JVM, plugins and shells) and Minecraft's own `§` codes. Both
 * are interpreted here so the console behaves like a real terminal instead of
 * showing escape codes as text.
 */

export type TerminalStyle = {
  color?: string;
  backgroundColor?: string;
  fontWeight?: number;
  fontStyle?: "italic";
  textDecorationLine?: string;
  opacity?: number;
};

export type TerminalSegment = {
  id: number;
  text: string;
  style: TerminalStyle;
};

type State = {
  fg?: string;
  bg?: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  inverse: boolean;
  hidden: boolean;
};

const initialState: State = {
  // Explicit keys so a reset also clears colours via Object.assign.
  fg: undefined,
  bg: undefined,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  strike: false,
  inverse: false,
  hidden: false,
};

/** Base colours of the console surface, used when SGR 7 swaps foreground and background. */
const BASE_FG = "#e9ded4";
const BASE_BG = "#15110e";

/** The 16 ANSI colours, nudged lighter where needed to stay legible on ink. */
const ansi16 = [
  "#4d4038",
  "#ff6b6b",
  "#79d29a",
  "#f2c86b",
  "#7ea9f2",
  "#d99bf0",
  "#67d3d9",
  "#e8ded6",
  "#847568",
  "#ff9b9b",
  "#a6e8bd",
  "#ffe09b",
  "#a8c6ff",
  "#e9b6ff",
  "#9de8ee",
  "#fff7ef",
];

/** Minecraft's palette, adjusted for a dark surface (black and navy are raised). */
const minecraftColors = [
  "#4d4038",
  "#6679df",
  "#57b567",
  "#5cc4c4",
  "#dc7269",
  "#b36bc4",
  "#e8ae5c",
  "#a29589",
  "#75695f",
  "#849bff",
  "#7fef90",
  "#88f0f0",
  "#ff8585",
  "#f292f2",
  "#fff092",
  "#f8f3ed",
];

const levels = [0, 95, 135, 175, 215, 255];

function color256(index: number) {
  if (index < 16) {
    return ansi16[index] ?? BASE_FG;
  }
  if (index <= 231) {
    const cube = index - 16;
    const r = levels[Math.floor(cube / 36) % 6];
    const g = levels[Math.floor(cube / 6) % 6];
    const b = levels[cube % 6];
    return `rgb(${r} ${g} ${b})`;
  }
  const gray = Math.min(255, 8 + (index - 232) * 10);
  return `rgb(${gray} ${gray} ${gray})`;
}

function resolve(style: State): TerminalStyle {
  const result: TerminalStyle = {};
  let fg = style.fg;
  let bg = style.bg;

  if (style.inverse) {
    const previousFg = fg ?? BASE_FG;
    fg = bg ?? BASE_BG;
    bg = previousFg;
  }

  if (fg) {
    result.color = fg;
  }
  if (bg) {
    result.backgroundColor = bg;
  }
  if (style.bold) {
    result.fontWeight = 700;
  }
  if (style.italic) {
    result.fontStyle = "italic";
  }
  const decoration = [
    style.underline ? "underline" : "",
    style.strike ? "line-through" : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (decoration) {
    result.textDecorationLine = decoration;
  }
  if (style.dim) {
    result.opacity = 0.65;
  }
  if (style.hidden) {
    result.opacity = 0;
  }
  return result;
}

function applySgr(params: string, style: State) {
  const values = params
    .split(";")
    .map((part) => (part === "" ? 0 : Number.parseInt(part, 10)));

  for (let index = 0; index < values.length; index++) {
    const code = values[index];
    if (!Number.isFinite(code)) {
      continue;
    }

    switch (true) {
      case code === 0:
        Object.assign(style, initialState);
        break;
      case code === 1:
        style.bold = true;
        break;
      case code === 2:
        style.dim = true;
        break;
      case code === 3:
        style.italic = true;
        break;
      case code === 4:
        style.underline = true;
        break;
      case code === 7:
        style.inverse = true;
        break;
      case code === 8:
        style.hidden = true;
        break;
      case code === 9:
        style.strike = true;
        break;
      case code === 22:
        style.bold = false;
        style.dim = false;
        break;
      case code === 23:
        style.italic = false;
        break;
      case code === 24:
        style.underline = false;
        break;
      case code === 27:
        style.inverse = false;
        break;
      case code === 28:
        style.hidden = false;
        break;
      case code === 29:
        style.strike = false;
        break;
      case code === 39:
        style.fg = undefined;
        break;
      case code === 49:
        style.bg = undefined;
        break;
      case code >= 30 && code <= 37:
        style.fg = ansi16[code - 30];
        break;
      case code >= 90 && code <= 97:
        style.fg = ansi16[code - 90 + 8];
        break;
      case code >= 40 && code <= 47:
        style.bg = ansi16[code - 40];
        break;
      case code >= 100 && code <= 107:
        style.bg = ansi16[code - 100 + 8];
        break;
      case code === 38 || code === 48: {
        const mode = values[index + 1];
        let color: string | undefined;
        if (mode === 5 && values[index + 2] !== undefined) {
          color = color256(values[index + 2]);
          index += 2;
        } else if (
          mode === 2 &&
          values[index + 2] !== undefined &&
          values[index + 3] !== undefined &&
          values[index + 4] !== undefined
        ) {
          color = `rgb(${values[index + 2]} ${values[index + 3]} ${values[index + 4]})`;
          index += 4;
        }
        if (color) {
          if (code === 38) {
            style.fg = color;
          } else {
            style.bg = color;
          }
        }
        break;
      }
    }
  }
}

function applyMinecraft(code: string, style: State) {
  if (/[0-9a-f]/.test(code)) {
    style.fg = minecraftColors[Number.parseInt(code, 16)];
    return;
  }
  switch (code) {
    case "l":
      style.bold = true;
      break;
    case "o":
      style.italic = true;
      break;
    case "m":
      style.strike = true;
      break;
    case "n":
      style.underline = true;
      break;
    case "r":
      Object.assign(style, initialState);
      break;
  }
}

// CSI SGR/OSC sequences and Minecraft's § codes, captured so plain text keeps
// its surrounding positions. Anything else (cursor movement, for example) is
// ignored rather than leaking control codes into the rendered line.
// Built from character codes because Biome disallows raw control characters in
// regular expression literals.
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const tokenPattern = new RegExp(
  `(${ESC}\\[[0-9;:?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|§[0-9a-fA-Fklmnor])`,
  "g",
);

export function parseTerminalLine(text: string): TerminalSegment[] {
  const parts = text.split(tokenPattern);
  const segments: TerminalSegment[] = [];
  const style: State = { ...initialState };
  let buffer = "";

  const flush = () => {
    if (buffer) {
      segments.push({
        id: segments.length,
        text: buffer,
        style: resolve(style),
      });
      buffer = "";
    }
  };

  for (const part of parts) {
    if (!part) {
      continue;
    }
    if (part.startsWith("\u001b[")) {
      // Only SGR changes appearance; other CSI sequences are not rendered.
      if (part.endsWith("m")) {
        flush();
        applySgr(part.slice(2, -1), style);
      }
      continue;
    }
    if (part.startsWith("\u001b]")) {
      continue;
    }
    if (part.startsWith("§")) {
      flush();
      applyMinecraft(part[1].toLowerCase(), style);
      continue;
    }
    buffer += part;
  }
  flush();
  return segments;
}
