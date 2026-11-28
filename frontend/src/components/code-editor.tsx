"use client";

import {
  diagnosticsFor,
  highlightLine,
  languageForPath,
  type Token,
  type TokenKind,
} from "@granite/editor";
import {
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const TEXT_METRICS = "font-mono text-[13px] leading-[1.6] tracking-normal";
const PADDING = "px-3 py-2";

type Snapshot = { value: string; start: number; end: number };
type Range = { start: number; end: number };

type CodeEditorProps = {
  path: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  readOnly?: boolean;
  hidden?: boolean;
};

const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`",
};

function findMatchingBracket(value: string, position: number): number | null {
  const opening = value[position - 1];
  const closing = value[position];
  const pairs: Record<string, string> = {
    ")": "(",
    "]": "[",
    "}": "{",
    "(": ")",
    "[": "]",
    "{": "}",
  };
  let start = -1;
  let target = "";
  let direction = 1;
  if (opening && pairs[opening] === closing) {
    start = position;
    target = closing;
  } else if (closing && pairs[closing]) {
    start = position - 1;
    target = opening;
    direction = -1;
  } else if (opening && pairs[opening]) {
    start = position - 1;
    target = pairs[opening];
  }
  if (start < 0) return null;

  let depth = 0;
  for (
    let i = start;
    direction > 0 ? i < value.length : i >= 0;
    i += direction
  ) {
    const char = value[i];
    if (char === target) {
      if (depth === 0) return i;
      depth--;
    } else if (pairs[char] === target || pairs[target] === char) {
      depth++;
    }
  }
  return null;
}

function applyRanges(
  tokens: Token[],
  ranges: Range[],
  className: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let key = 0;
  const emit = (text: string, kind: TokenKind, marked = false) => {
    if (!text) return;
    nodes.push(
      marked ? (
        <mark key={`k${key++}`} className={className}>
          {text}
        </mark>
      ) : (
        <span key={`k${key++}`} className={`tok-${kind}`}>
          {text}
        </span>
      ),
    );
  };

  if (ranges.length === 0) {
    for (const token of tokens) emit(token.text, token.kind);
    return nodes;
  }

  let offset = 0;
  let tokenIndex = 0;
  for (const range of ranges) {
    while (
      tokenIndex < tokens.length &&
      offset + tokens[tokenIndex].text.length <= range.start
    ) {
      const token = tokens[tokenIndex++];
      emit(token.text, token.kind);
      offset += token.text.length;
    }
    while (tokenIndex < tokens.length && offset < range.end) {
      const token = tokens[tokenIndex];
      const from = Math.max(0, range.start - offset);
      const to = Math.min(token.text.length, range.end - offset);
      emit(token.text.slice(0, from), token.kind);
      emit(token.text.slice(from, to), token.kind, true);
      emit(token.text.slice(to), token.kind);
      offset += token.text.length;
      tokenIndex++;
    }
  }
  while (tokenIndex < tokens.length) {
    const token = tokens[tokenIndex++];
    emit(token.text, token.kind);
  }
  return nodes;
}

export function CodeEditor({
  path,
  value,
  onChange,
  onSave,
  readOnly = false,
  hidden = false,
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const previousRef = useRef<Snapshot>({ value, start: 0, end: 0 });

  const [caret, setCaret] = useState(0);
  const [selection, setSelection] = useState<Range>({ start: 0, end: 0 });
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(0);

  const language = useMemo(() => languageForPath(path, value), [path, value]);
  const lines = useMemo(() => value.split("\n"), [value]);
  const lineOffsets = useMemo(() => {
    let offset = 0;
    return lines.map((line) => {
      const start = offset;
      offset += line.length + 1;
      return start;
    });
  }, [lines]);
  const diagnostics = useMemo(
    () => diagnosticsFor(value, language),
    [value, language],
  );

  const activeLine = useMemo(() => {
    let count = 0;
    for (let i = 0; i < caret && i < value.length; i++) {
      if (value[i] === "\n") count++;
    }
    return count;
  }, [caret, value]);

  const matchRanges = useMemo(() => {
    if (!query) return [];
    const ranges: Range[] = [];
    const haystack = caseSensitive ? value : value.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    let index = haystack.indexOf(needle);
    while (index !== -1 && ranges.length < 500) {
      ranges.push({ start: index, end: index + needle.length });
      index = haystack.indexOf(needle, index + needle.length);
    }
    return ranges;
  }, [query, value, caseSensitive]);

  const selectionRanges = useMemo(() => {
    const word = value.slice(selection.start, selection.end);
    if (!word.trim() || word.includes("\n")) return [];
    const ranges: Range[] = [];
    let index = value.indexOf(word);
    while (index !== -1 && ranges.length < 200) {
      ranges.push({ start: index, end: index + word.length });
      index = value.indexOf(word, index + word.length);
    }
    return ranges;
  }, [selection, value]);

  const suggestions = useMemo(() => {
    const keys = new Set<string>();
    for (const line of lines) {
      const match = /^\s*([\w.-]+)\s*[:=]/.exec(line);
      if (match) keys.add(match[1]);
    }
    return [...keys].sort().slice(0, 12);
  }, [lines]);

  const syncScroll = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = textarea.scrollTop;
      highlightRef.current.scrollLeft = textarea.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = textarea.scrollTop;
  }, []);

  useEffect(() => {
    if (!textareaRef.current || hidden) return;
    textareaRef.current.focus();
  }, [hidden]);

  const commit = useCallback(
    (next: string, start: number, end = start) => {
      previousRef.current = { value, start: caret, end: caret };
      historyRef.current.push(previousRef.current);
      if (historyRef.current.length > 200) historyRef.current.shift();
      futureRef.current = [];
      onChange(next);
      requestAnimationFrame(() => {
        textareaRef.current?.setSelectionRange(start, end);
        setCaret(start);
      });
    },
    [value, caret, onChange],
  );

  const undo = useCallback(() => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    futureRef.current.push({ value, start: caret, end: caret });
    onChange(previous.value);
    requestAnimationFrame(() => {
      textareaRef.current?.setSelectionRange(previous.start, previous.end);
      setCaret(previous.start);
    });
  }, [value, caret, onChange]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push({ value, start: caret, end: caret });
    onChange(next.value);
    requestAnimationFrame(() => {
      textareaRef.current?.setSelectionRange(next.start, next.end);
      setCaret(next.start);
    });
  }, [value, caret, onChange]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const textarea = event.currentTarget;
      const mod = event.metaKey || event.ctrlKey;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onSave();
        return;
      }
      if (mod && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setSuggestOpen(false);
        return;
      }
      if (readOnly) return;

      if (suggestOpen && suggestions.length) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setSuggestIndex((index) => (index + 1) % suggestions.length);
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setSuggestIndex(
            (index) => (index - 1 + suggestions.length) % suggestions.length,
          );
          return;
        }
        if (event.key === "Tab" || event.key === "Enter") {
          event.preventDefault();
          const word = suggestions[suggestIndex];
          const before = value.slice(0, start);
          const from = before.search(/[\w.-]+$/);
          const begin = from < 0 ? start : from;
          commit(
            `${value.slice(0, begin)}${word}${value.slice(end)}`,
            begin + word.length,
          );
          setSuggestOpen(false);
          return;
        }
      }

      if (event.key === "Tab") {
        event.preventDefault();
        commit(`${value.slice(0, start)}  ${value.slice(end)}`, start + 2);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        const indent = /^\s*/.exec(value.slice(lineStart, start))?.[0] ?? "";
        const previousChar = value[start - 1];
        const extra =
          previousChar === "{" || previousChar === "[" || previousChar === ":"
            ? "  "
            : "";
        const next = `${value.slice(0, start)}\n${indent}${extra}${value.slice(end)}`;
        commit(next, start + 1 + indent.length + extra.length);
        return;
      }
      if (PAIRS[event.key] && start === end) {
        const closing = PAIRS[event.key];
        if (value[start] === closing) {
          event.preventDefault();
          requestAnimationFrame(() =>
            textareaRef.current?.setSelectionRange(start + 1, start + 1),
          );
          return;
        }
        event.preventDefault();
        commit(
          `${value.slice(0, start)}${event.key}${closing}${value.slice(end)}`,
          start + 1,
        );
        return;
      }
      if (event.key === "Backspace" && start === end) {
        const before = value[start - 1];
        if (before && PAIRS[before] === value[start]) {
          event.preventDefault();
          commit(
            `${value.slice(0, start - 1)}${value.slice(start + 1)}`,
            start - 1,
          );
          return;
        }
      }
    },
    [
      onSave,
      redo,
      undo,
      readOnly,
      suggestOpen,
      suggestions,
      suggestIndex,
      value,
      commit,
    ],
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const next = event.target.value;
      const start = event.target.selectionStart;
      onChange(next);
      setCaret(start);
      historyRef.current.push(previousRef.current);
      if (historyRef.current.length > 200) historyRef.current.shift();
      futureRef.current = [];
      previousRef.current = { value: next, start, end: start };
      const word = /\b[\w.-]{2,}$/.exec(value.slice(0, start))?.[0];
      setSuggestOpen(
        Boolean(word && suggestions.some((key) => key.startsWith(word))),
      );
      setSuggestIndex(0);
    },
    [onChange, value, suggestions],
  );

  const rangesForLine = useCallback(
    (lineStart: number, lineEnd: number): Range[] => {
      const activeRanges = searchOpen && query ? matchRanges : selectionRanges;
      return activeRanges
        .filter((range) => range.start >= lineStart && range.start < lineEnd)
        .map((range) => ({
          start: range.start - lineStart,
          end: range.end - lineStart,
        }));
    },
    [matchRanges, query, searchOpen, selectionRanges],
  );

  const renderedLines = lines.map((line, index) => {
    const lineStart = lineOffsets[index];
    const tokens = highlightLine(line, language);
    const matching = findMatchingBracket(
      line,
      Math.min(caret - lineStart, line.length),
    );
    const ranges = rangesForLine(lineStart, lineStart + line.length);
    const hasDiagnostic = diagnostics.some(
      (diagnostic) =>
        diagnostic.from >= lineStart &&
        diagnostic.from < lineStart + line.length + 1,
    );
    return (
      <div
        key={`line-${lineStart}`}
        className={cn(
          "h-[1.6em] whitespace-pre",
          index === activeLine && "bg-accent/40",
          hasDiagnostic && "bg-destructive/5",
        )}
      >
        {line.length === 0
          ? "\u00a0"
          : applyRanges(
              tokens.map((token) => {
                const matchIndex = token.text.indexOf(
                  matching === null ? "\u0000" : (value[matching] ?? "\u0000"),
                );
                if (matching !== null && matchIndex >= 0) {
                  return { ...token, kind: "section" as const };
                }
                return token;
              }),
              ranges,
              "rounded-xs bg-amber-300/50 text-inherit",
            )}
      </div>
    );
  });

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col bg-background",
        hidden && "hidden",
      )}
    >
      {searchOpen && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2">
          <Input
            aria-label="Find in file"
            placeholder="Find…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-8 w-48 font-mono text-xs"
          />
          <span className="text-xs tabular-nums text-muted-foreground">
            {matchRanges.length}
          </span>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
              className="size-3.5 accent-[var(--granite-clay)]"
            />
            Match case
          </label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Previous match"
            onClick={() => {
              const textarea = textareaRef.current;
              if (!textarea || !matchRanges.length) return;
              const current = matchRanges.find(
                (range) => range.start >= textarea.selectionStart,
              );
              const target = current
                ? matchRanges[matchRanges.indexOf(current) - 1]
                : matchRanges.at(-1);
              if (target) {
                textarea.setSelectionRange(target.start, target.end);
                setCaret(target.start);
              }
            }}
          >
            ↑
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Next match"
            onClick={() => {
              const textarea = textareaRef.current;
              if (!textarea || !matchRanges.length) return;
              const current = matchRanges.find(
                (range) => range.start >= textarea.selectionStart,
              );
              const target = current ?? matchRanges[0];
              textarea.setSelectionRange(target.start, target.end);
              setCaret(target.start);
            }}
          >
            ↓
          </Button>
          <Input
            aria-label="Replace with"
            placeholder="Replace…"
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            className="h-8 w-40 font-mono text-xs"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              const textarea = textareaRef.current;
              if (!textarea) return;
              const start = textarea.selectionStart;
              const match = matchRanges.find(
                (range) => range.start <= start && range.end >= start,
              );
              if (!match) return;
              commit(
                `${value.slice(0, match.start)}${replacement}${value.slice(match.end)}`,
                match.start + replacement.length,
              );
            }}
          >
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              let next = value;
              for (const range of [...matchRanges].reverse()) {
                next = `${next.slice(0, range.start)}${replacement}${next.slice(range.end)}`;
              }
              commit(next, 0);
            }}
          >
            All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Close find"
            onClick={() => setSearchOpen(false)}
          >
            ✕
          </Button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden
          className={cn(
            "w-12 shrink-0 overflow-hidden border-r bg-muted/20 text-right text-muted-foreground select-none",
            TEXT_METRICS,
            PADDING,
          )}
        >
          {lines.map((line, index) => {
            const lineStart = lineOffsets[index];
            return (
              <div
                key={`gutter-${lineStart}`}
                className={cn(
                  "h-[1.6em] pr-1 tabular-nums",
                  index === activeLine && "font-semibold text-foreground",
                  diagnostics.some(
                    (d) =>
                      d.from >= lineStart && d.from <= lineStart + line.length,
                  ) && "text-destructive",
                )}
              >
                {index + 1}
              </div>
            );
          })}
        </div>
        <div className="relative min-w-0 flex-1">
          <div
            ref={highlightRef}
            aria-hidden
            className={cn(
              "absolute inset-0 overflow-hidden whitespace-pre pointer-events-none",
              TEXT_METRICS,
              PADDING,
            )}
            style={{ paddingLeft: 12 }}
          >
            {renderedLines}
          </div>
          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onScroll={syncScroll}
            onClick={(event) => {
              setCaret(event.currentTarget.selectionStart);
              setSelection({
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd,
              });
            }}
            onKeyUp={(event) => {
              setCaret(event.currentTarget.selectionStart);
              setSelection({
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd,
              });
            }}
            readOnly={readOnly}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={`Contents of ${path.split("/").pop() ?? path}`}
            className={cn(
              "absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre border-0 bg-transparent text-transparent caret-[var(--granite-clay)] outline-none focus-visible:ring-0",
              TEXT_METRICS,
              PADDING,
            )}
          />
          {suggestOpen && suggestions.length > 0 && !readOnly && (
            <div className="absolute top-2 right-3 z-10 w-52 overflow-hidden rounded-lg border bg-popover p-1 shadow-lg">
              <p className="px-2 py-1 text-[10px] tracking-wide text-muted-foreground uppercase">
                Keys in this file
              </p>
              {suggestions.map((suggestion, index) => (
                <button
                  key={suggestion}
                  type="button"
                  className={cn(
                    "flex w-full items-center rounded-md px-2 py-1 text-left font-mono text-xs",
                    index === suggestIndex
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const textarea = textareaRef.current;
                    if (!textarea) return;
                    const start = textarea.selectionStart;
                    const before = value.slice(0, start);
                    const from = before.search(/[\w.-]+$/);
                    const begin = from < 0 ? start : from;
                    commit(
                      `${value.slice(0, begin)}${suggestion}${value.slice(textarea.selectionEnd)}`,
                      begin + suggestion.length,
                    );
                    setSuggestOpen(false);
                  }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {diagnostics.length > 0 && (
        <div className="shrink-0 border-t bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
          {diagnostics.length} {diagnostics.length === 1 ? "issue" : "issues"} ·{" "}
          {diagnostics[0].message}
        </div>
      )}
    </div>
  );
}
