import type { EditorLanguage } from "./languages";

export type TokenKind =
  | "plain"
  | "comment"
  | "key"
  | "string"
  | "number"
  | "literal"
  | "section"
  | "operator";

export type Token = { text: string; kind: TokenKind };

type Rule = { kind: TokenKind; re: RegExp };

const yamlRules: Rule[] = [
  { kind: "comment", re: /#.*/g },
  { kind: "key", re: /(?:^|\s)-\s*[\w.-]+(?=\s*:)/g },
  { kind: "key", re: /^[\w.-]+(?=\s*:)/g },
  { kind: "string", re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g },
  { kind: "literal", re: /\b(?:true|false|yes|no|null|~)\b/gi },
  { kind: "number", re: /\b-?\d+(?:\.\d+)?\b/g },
  { kind: "operator", re: /[:[\]{},]|^\s*-\s/g },
];

const jsonRules: Rule[] = [
  { kind: "key", re: /"(?:[^"\\]|\\.)*"(?=\s*:)/g },
  { kind: "string", re: /"(?:[^"\\]|\\.)*"/g },
  { kind: "literal", re: /\b(?:true|false|null)\b/g },
  { kind: "number", re: /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g },
  { kind: "operator", re: /[{}[\],:]/g },
];

const configRules: Rule[] = [
  { kind: "comment", re: /[#!;].*/g },
  { kind: "section", re: /^\[[^\]]+\]/g },
  { kind: "key", re: /^[^=:\s][^=:]*?(?=\s*[=:])/g },
  { kind: "string", re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g },
  { kind: "literal", re: /\b(?:true|false|yes|no|on|off)\b/gi },
  { kind: "number", re: /\b-?\d+(?:\.\d+)?\b/g },
  { kind: "operator", re: /[=:]/g },
];

const skriptRules: Rule[] = [
  { kind: "comment", re: /#.*/g },
  { kind: "string", re: /"(?:[^"\\]|\\.)*"/g },
  {
    kind: "key",
    re: /\b(?:command|on|if|else|while|loop|set|delete|add|remove|broadcast|message|send|give|teleport|wait|function|return|true|false)\b/gi,
  },
  { kind: "number", re: /\b\d+(?:\.\d+)?\b/g },
  { kind: "operator", re: /[{}[\]()]/g },
];

const textRules: Rule[] = [
  { kind: "comment", re: /#.*|\/\/.*/g },
  { kind: "string", re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g },
  { kind: "number", re: /\b\d+(?:\.\d+)?\b/g },
];

function rulesFor(language: EditorLanguage): Rule[] {
  switch (language) {
    case "yaml":
      return yamlRules;
    case "json":
      return jsonRules;
    case "properties":
    case "toml":
      return configRules;
    case "skript":
      return skriptRules;
    default:
      return textRules;
  }
}

function matchesAt(rules: Rule[], line: string, index: number) {
  for (const rule of rules) {
    rule.re.lastIndex = index;
    const match = rule.re.exec(line);
    if (match && match.index === index && match[0].length > 0) {
      return { kind: rule.kind, text: match[0] };
    }
  }
  return null;
}

/** Tokenize one line without touching the document or the DOM. */
export function highlightLine(line: string, language: EditorLanguage): Token[] {
  if (!line) return [];
  const rules = rulesFor(language);
  const tokens: Token[] = [];
  let index = 0;

  while (index < line.length) {
    const token = matchesAt(rules, line, index);
    if (token) {
      const previous = tokens[tokens.length - 1];
      if (previous && previous.kind === token.kind) previous.text += token.text;
      else tokens.push({ ...token });
      index += token.text.length;
      continue;
    }
    let end = index + 1;
    while (end < line.length && !matchesAt(rules, line, end)) end++;
    const previous = tokens[tokens.length - 1];
    const text = line.slice(index, end);
    if (previous && previous.kind === "plain") previous.text += text;
    else tokens.push({ text, kind: "plain" });
    index = end;
  }
  return tokens;
}
