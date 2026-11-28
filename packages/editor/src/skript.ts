import { StreamLanguage } from "@codemirror/language";

/**
 * A small starting point for Skript syntax highlighting. It lives in this
 * package so richer Skript keywords, autocomplete and diagnostics can be
 * added centrally later without touching UI components.
 */
const KEYWORDS = new Set([
  "on",
  "command",
  "trigger",
  "function",
  "if",
  "else",
  "elseif",
  "while",
  "loop",
  "where",
  "set",
  "delete",
  "add",
  "remove",
  "broadcast",
  "message",
  "send",
  "give",
  "take",
  "teleport",
  "wait",
  "stop",
  "return",
  "true",
  "false",
  "is",
  "isnt",
  "not",
  "and",
  "or",
  "then",
  "player",
  "console",
  "world",
  "block",
  "entity",
  "item",
]);

type SkriptState = { inString: boolean; inPlaceholder: boolean };

export const skriptLanguage = StreamLanguage.define<SkriptState>({
  name: "skript",
  token(stream, state) {
    if (state.inString) {
      if (stream.eat("\\")) {
        stream.next();
      } else if (stream.eat('"')) {
        state.inString = false;
      } else {
        stream.next();
      }
      return "string";
    }
    if (state.inPlaceholder) {
      if (stream.eat("%")) {
        state.inPlaceholder = false;
      } else {
        stream.next();
      }
      return "typeName";
    }
    if (stream.eatSpace()) return null;
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match('"')) {
      state.inString = true;
      return "string";
    }
    if (stream.match("%")) {
      state.inPlaceholder = true;
      return "typeName";
    }
    if (stream.match(/^[-+]?\d+(?:\.\d+)?/)) return "number";
    const word = stream.match(/^[A-Za-z_][\w]*/);
    if (Array.isArray(word) && word[0]) {
      return KEYWORDS.has(word[0].toLowerCase()) ? "keyword" : "variableName";
    }
    if (stream.match(/^[[\]{}():,=<>!]/)) return "punctuation";
    stream.next();
    return null;
  },
  startState() {
    return { inString: false, inPlaceholder: false };
  },
});
