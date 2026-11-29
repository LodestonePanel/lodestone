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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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

const OPEN_TO_CLOSE: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const CLOSE_TO_OPEN: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/**
 * The bracket next to `position` (preferring the one just before it) and the
 * bracket that matches it, as offsets into `value`. `null` when the caret is
 * not next to a bracket or the bracket is unbalanced.
 */
function findBracketPair(
  value: string,
  position: number,
): [number, number] | null {
  for (const at of [position - 1, position]) {
    const char = value[at];
    if (at < 0 || char === undefined) continue;
    const forward = OPEN_TO_CLOSE[char];
    const backward = CLOSE_TO_OPEN[char];
    if (!forward && !backward) continue;
    const target = forward ?? backward;
    const step = forward ? 1 : -1;
    let depth = 0;
    for (let i = at + step; i >= 0 && i < value.length; i += step) {
      if (value[i] === char) {
        depth++;
      } else if (value[i] === target) {
        if (depth === 0) return [at, i];
        depth--;
      }
    }
    return null;
  }
  return null;
}

type Mark = Range & { className: string };

function applyRanges(tokens: Token[], ranges: Mark[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let key = 0;
  const emit = (text: string, kind: TokenKind, className?: string) => {
    if (!text) return;
    nodes.push(
      className ? (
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

  // Split the tokens at every range boundary. Ranges are sorted and do not
  // overlap, so one pass over the line is enough.
  let offset = 0;
  let rangeIndex = 0;
  for (const token of tokens) {
    let cursor = 0;
    while (cursor < token.text.length) {
      const position = offset + cursor;
      while (rangeIndex < ranges.length && ranges[rangeIndex].end <= position) {
        rangeIndex++;
      }
      const range = ranges[rangeIndex];
      const tokenEnd = offset + token.text.length;
      if (!range || range.start >= tokenEnd) {
        emit(token.text.slice(cursor), token.kind);
        break;
      }
      if (range.start > position) {
        emit(token.text.slice(cursor, range.start - offset), token.kind);
        cursor = range.start - offset;
        continue;
      }
      const stop = Math.min(range.end, tokenEnd) - offset;
      emit(token.text.slice(cursor, stop), token.kind, range.className);
      cursor = stop;
    }
    offset += token.text.length;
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

  const [caret, setCaret] = useState(0);
  const [selection, setSelection] = useState<Range>({ start: 0, end: 0 });
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [suggestPrefix, setSuggestPrefix] = useState<string | null>(null);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const pushHistory = useCallback((snapshot: Snapshot) => {
    historyRef.current.push(snapshot);
    if (historyRef.current.length > 200) historyRef.current.shift();
  }, []);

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

  const keys = useMemo(() => {
    const found = new Set<string>();
    for (const line of lines) {
      const match = /^\s*([\w.-]+)\s*[:=]/.exec(line);
      if (match) found.add(match[1]);
    }
    return [...found].sort();
  }, [lines]);
  // Only keys that continue the word being typed; the word itself is not a
  // suggestion, so Enter still inserts a newline after a complete key.
  const suggestions = useMemo(
    () =>
      suggestPrefix
        ? keys
            .filter(
              (key) => key.startsWith(suggestPrefix) && key !== suggestPrefix,
            )
            .slice(0, 12)
        : [],
    [keys, suggestPrefix],
  );
  const suggestOpen = suggestions.length > 0;
  const closeSuggestions = useCallback(() => setSuggestPrefix(null), []);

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
      pushHistory({ value, start: caret, end: caret });
      futureRef.current = [];
      setSuggestPrefix(null);
      onChange(next);
      requestAnimationFrame(() => {
        textareaRef.current?.setSelectionRange(start, end);
        setCaret(start);
      });
    },
    [value, caret, onChange, pushHistory],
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
        closeSuggestions();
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
      closeSuggestions,
    ],
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const next = event.target.value;
      const start = event.target.selectionStart;
      pushHistory({ value, start: caret, end: caret });
      futureRef.current = [];
      onChange(next);
      setCaret(start);
      const word = /\b[\w.-]{2,}$/.exec(next.slice(0, start))?.[0];
      setSuggestPrefix(word ?? null);
      setSuggestIndex(0);
    },
    [onChange, value, caret, pushHistory],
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

  const bracketPair = useMemo(
    () =>
      selection.start === selection.end ? findBracketPair(value, caret) : null,
    [value, caret, selection],
  );

  const renderedLines = lines.map((line, index) => {
    const lineStart = lineOffsets[index];
    const lineEnd = lineStart + line.length;
    const tokens = highlightLine(line, language);
    const ranges: Mark[] = rangesForLine(lineStart, lineEnd).map((range) => ({
      ...range,
      className: "rounded-xs bg-amber-300/50 text-inherit",
    }));
    for (const position of bracketPair ?? []) {
      if (position < lineStart || position >= lineEnd) continue;
      const start = position - lineStart;
      // Search and selection marks win where they overlap a bracket.
      if (ranges.some((range) => range.start <= start && range.end > start)) {
        continue;
      }
      ranges.push({
        start,
        end: start + 1,
        className:
          "rounded-xs bg-foreground/10 text-inherit outline outline-1 outline-foreground/25",
      });
    }
    ranges.sort((a, b) => a.start - b.start);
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
        {line.length === 0 ? "\u00a0" : applyRanges(tokens, ranges)}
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
          <Label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
            <Checkbox
              checked={caseSensitive}
              onCheckedChange={(checked) => setCaseSensitive(checked === true)}
              className="size-3.5"
            />
            Match case
          </Label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Previous match"
            onClick={() => {
              const textarea = textareaRef.current;
              if (!textarea || !matchRanges.length) return;
              const target =
                matchRanges.findLast(
                  (range) => range.start < textarea.selectionStart,
                ) ?? matchRanges.at(-1);
              if (target) {
                textarea.focus();
                textarea.setSelectionRange(target.start, target.end);
                setCaret(target.start);
                setSelection({ start: target.start, end: target.end });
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
              const target =
                matchRanges.find(
                  (range) => range.start > textarea.selectionStart,
                ) ?? matchRanges[0];
              textarea.focus();
              textarea.setSelectionRange(target.start, target.end);
              setCaret(target.start);
              setSelection({ start: target.start, end: target.end });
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
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onScroll={syncScroll}
            onClick={(event) => {
              closeSuggestions();
              setCaret(event.currentTarget.selectionStart);
              setSelection({
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd,
              });
            }}
            onKeyUp={(event) => {
              if (
                /^(Arrow(Left|Right)|Home|End|Page(Up|Down))$/.test(event.key)
              ) {
                closeSuggestions();
              }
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
              "absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre border-0 bg-transparent text-transparent caret-[var(--granite-clay)] outline-none focus-visible:ring-0 [field-sizing:fixed]",
              TEXT_METRICS,
              PADDING,
            )}
          />
          {suggestOpen && !readOnly && (
            <div className="absolute top-2 right-3 z-10 w-52 overflow-hidden rounded-lg border bg-popover p-1 shadow-lg">
              <p className="px-2 py-1 text-[10px] tracking-wide text-muted-foreground uppercase">
                Keys in this file
              </p>
              {suggestions.map((suggestion, index) => (
                <Button
                  key={suggestion}
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "h-auto w-full justify-start rounded-md px-2 py-1 text-left font-mono text-xs",
                    index === suggestIndex &&
                      "bg-accent text-accent-foreground",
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
                  }}
                >
                  {suggestion}
                </Button>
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
