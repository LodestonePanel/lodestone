"use client";

import {
  LoaderCircleIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
<<<<<<< HEAD
  SearchIcon,
  Trash2Icon,
||||||| parent of ffa0c3c (wip stuff do not finish)
  Trash2Icon,
=======
  TrashIcon,
>>>>>>> ffa0c3c (wip stuff do not finish)
  TriangleAlertIcon,
<<<<<<< HEAD
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
||||||| parent of ffa0c3c (wip stuff do not finish)
} from "lucide-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
=======
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
>>>>>>> ffa0c3c (wip stuff do not finish)
import { toast } from "sonner";
import { MotdEditor, motdFromFile, motdToFile } from "@/components/motd-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage, filesUrl } from "@/lib/files";
import type { FileContentResponse } from "@/lib/types";

const PROPERTIES_FILE = "server.properties";

type Row = {
  id: number;
  key: string;
  value: string;
  comment?: string;
};

type KnownField = {
  key: string;
  label: string;
  hint?: string;
  kind: "text" | "number" | "select";
  options?: string[];
};

const knownFields: KnownField[] = [
  { key: "max-players", label: "Max players", kind: "number" },
  {
    key: "difficulty",
    label: "Difficulty",
    kind: "select",
    options: ["peaceful", "easy", "normal", "hard"],
  },
  {
    key: "gamemode",
    label: "Game mode",
    kind: "select",
    options: ["survival", "creative", "adventure", "spectator"],
  },
  {
    key: "allow-flight",
    label: "Allow flight",
    kind: "select",
    options: ["true", "false"],
  },
  {
    key: "online-mode",
    label: "Online mode",
    kind: "select",
    options: ["true", "false"],
  },
  { key: "pvp", label: "PvP", kind: "select", options: ["true", "false"] },
  { key: "view-distance", label: "View distance", kind: "number" },
  { key: "level-name", label: "World name", kind: "text" },
];

const defaultValues: Record<string, string> = {
  motd: "A Minecraft Server",
  "max-players": "20",
  difficulty: "easy",
  gamemode: "survival",
  "allow-flight": "false",
  "online-mode": "true",
  pvp: "true",
  "view-distance": "10",
  "level-name": "world",
};

const defaultRows: Array<Pick<Row, "key" | "value">> = Object.entries(
  defaultValues,
).map(([key, value]) => ({ key, value }));

function parseProperties(text: string): Row[] {
  const rows: Row[] = [];
  let comment: string | undefined;
  let id = 0;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      comment = undefined;
      continue;
    }
    if (trimmed.startsWith("#") || trimmed.startsWith("!")) {
      // Keep every line of a comment block, not just the last one.
      comment = comment ? `${comment}\n${trimmed}` : trimmed;
      continue;
    }
    const separator = trimmed.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1);
    rows.push({
      id: id++,
      key,
      value: key === "motd" ? motdFromFile(value) : value,
      comment,
    });
    comment = undefined;
  }
  return rows;
}

function serialize(rows: Row[]) {
  const lines = rows
    .filter((row) => row.key.trim())
    .map((row) => {
      const raw = row.value.replace(/\r?\n/g, "\\n");
      const value = row.key.trim() === "motd" ? motdToFile(raw) : raw;
      return `${row.comment ? `${row.comment}\n` : ""}${row.key.trim()}=${value}`;
    });
  return `${lines.join("\n")}\n`;
}

export function PropertiesEditor({ serverId }: { serverId: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Saving before the file was read would replace it with defaults only.
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const nextId = useRef(0);
  const savedSnapshot = useRef("");
  const focusError = useCallback(
    (node: HTMLElement | null) => node?.focus(),
    [],
  );

  const load = useCallback(async () => {
    setLoaded(false);
    const response = await fetch(
      filesUrl(serverId, "/content", { path: PROPERTIES_FILE }),
    );
    let loaded: Array<Pick<Row, "key" | "value" | "comment">>;
    if (response.status === 404) {
      loaded = defaultRows;
    } else if (!response.ok) {
      throw new Error(
        await errorMessage(response, "Could not load server.properties."),
      );
    } else {
      const data = (await response.json()) as FileContentResponse;
      loaded = parseProperties(data.content).map(({ key, value, comment }) => ({
        key,
        value,
        comment,
      }));
    }

    // Fill in known settings that are absent so every field has a real value.
    const rows: Row[] = loaded.map((row, index) => ({ ...row, id: index }));
    const knownKeys = [...knownFields.map((field) => field.key), "motd"];
    for (const key of knownKeys) {
      if (!rows.some((row) => row.key === key)) {
        rows.push({ id: rows.length, key, value: defaultValues[key] ?? "" });
      }
    }
    nextId.current = rows.length;
    savedSnapshot.current = serialize(rows);
    setDirty(false);
    setRows(rows);
    setLoaded(true);
  }, [serverId]);

  useEffect(() => {
    load()
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load server.properties.",
        );
      })
      .finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    if (!loading) {
      setDirty(serialize(rows) !== savedSnapshot.current);
    }
  }, [rows, loading]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const motd = rows.find((row) => row.key === "motd")?.value ?? "";

  function updateRow(id: number, change: Partial<Row>) {
    setRows((previous) =>
      previous.map((row) => (row.id === id ? { ...row, ...change } : row)),
    );
  }

  function updateField(key: string, value: string) {
    setRows((previous) => {
      const existing = previous.find((row) => row.key === key);
      if (existing) {
        return previous.map((row) =>
          row.id === existing.id ? { ...row, value } : row,
        );
      }
      return [...previous, { id: nextId.current++, key, value }];
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        filesUrl(serverId, "/content", {
          path: PROPERTIES_FILE,
          overwrite: "true",
        }),
        {
          method: "PUT",
          headers: { "Content-Type": "text/plain" },
          body: serialize(rows),
        },
      );
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Could not save properties."),
        );
      }
      savedSnapshot.current = serialize(rows);
      setDirty(false);
      toast.success("Properties saved. Restart the server to apply them.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save properties.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-2" aria-busy>
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="h-14 animate-pulse rounded-xl border bg-card"
          />
        ))}
      </div>
    );
  }

  const knownKeys = knownFields.map((field) => field.key).concat("motd");
  const customRows = rows.filter((row) => !knownKeys.includes(row.key));

  const needle = query.trim().toLowerCase();
  const matches = (...texts: string[]) =>
    !needle || texts.some((text) => text.toLowerCase().includes(needle));
  const showMotd = matches("motd", "message of the day", motd);
  const visibleFields = knownFields.filter((field) =>
    matches(
      field.key,
      field.label,
      rows.find((row) => row.key === field.key)?.value ?? "",
    ),
  );
  // Rows without a key were just added; keep them visible while searching.
  const visibleCustom = customRows.filter(
    (row) => !row.key.trim() || matches(row.key, row.value),
  );
  const total = knownFields.length + 1 + customRows.length;
  const found =
    (showMotd ? 1 : 0) + visibleFields.length + visibleCustom.length;

  return (
    <section aria-labelledby="properties-heading" className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="properties-heading"
            className="flex flex-wrap items-center gap-2 text-lg font-medium tracking-[-0.02em]"
          >
            Properties
            <Badge className="border-amber-500/30 bg-amber-500/15 font-mono text-[0.65rem] text-amber-700 dark:text-amber-300">
              BETA
            </Badge>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Edit <code className="font-mono text-xs">server.properties</code>{" "}
            without touching the file by hand.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <output className="text-xs text-muted-foreground">
              Unsaved changes
            </output>
          )}
          <Button
            variant="outline"
            onClick={() => {
              if (
                dirty &&
                !window.confirm(
                  "You have unsaved changes. Reload and discard them?",
                )
              ) {
                return;
              }
              setError(null);
              setLoading(true);
              load()
                .catch((cause: unknown) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not load server.properties.",
                  );
                })
                .finally(() => setLoading(false));
            }}
          >
            <HugeiconsIcon icon={RotateCcwIcon} data-icon="inline-start" />
            Reload
          </Button>
          <Button onClick={() => void save()} disabled={saving || !loaded}>
            {saving ? (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="animate-spin"
                data-icon="inline-start"
              />
            ) : (
              <HugeiconsIcon icon={SaveIcon} data-icon="inline-start" />
            )}
            Save changes
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          aria-live="polite"
          tabIndex={-1}
          ref={focusError}
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive outline-none"
        >
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          <span>{error}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-80">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setQuery("");
              }
            }}
            placeholder="Search properties, e.g. spawn or pvp"
            aria-label="Search properties"
            className="pl-8"
          />
        </div>
<<<<<<< HEAD
        {needle && (
          <output className="text-xs text-muted-foreground">
            {found} of {total} properties
          </output>
||||||| parent of ffa0c3c (wip stuff do not finish)

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {Object.entries(colors).map(([code, color]) => (
            <Button
              key={code}
              type="button"
              variant="outline"
              size="icon"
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
              onClick={() => insertCode(code)}
              title={`&${code} ${label}`}
              aria-label={`Insert ${label} format code`}
              className="h-7 rounded-md border px-2 font-mono text-xs text-muted-foreground hover:bg-accent"
            >
              &{code}
            </Button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
        <h3 className="font-medium">Server settings</h3>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          {knownFields.map((field) => {
            const row = rows.find((item) => item.key === field.key);
            const value = row?.value ?? "";
            return (
              <div key={field.key} className="grid gap-2">
                <Label htmlFor={`prop-${field.key}`}>{field.label}</Label>
                {field.kind === "select" && field.options ? (
                  <Select
                    items={field.options.map((option) => ({
                      value: option,
                      label: option,
                    }))}
                    value={field.options.includes(value) ? value : null}
                    onValueChange={(next) => {
                      if (next !== null) {
                        updateField(field.key, next);
                      }
                    }}
                  >
                    <SelectTrigger id={`prop-${field.key}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {field.options.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`prop-${field.key}`}
                    name={field.key}
                    type={field.kind === "number" ? "number" : "text"}
                    min={field.kind === "number" ? 0 : undefined}
                    value={value}
                    onChange={(event) =>
                      updateField(field.key, event.target.value)
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-medium">Other properties</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Every setting that is not shown above, kept exactly as written.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              setRows((previous) => [
                ...previous,
                { id: nextId.current++, key: "", value: "" },
              ])
            }
          >
            <PlusIcon data-icon="inline-start" />
            Add property
          </Button>
        </div>

        {customRows.length === 0 ? (
          <p className="mt-5 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No extra properties. Add one if your server needs a setting that is
            not listed above.
          </p>
        ) : (
          <ul className="mt-5 grid gap-3">
            {customRows.map((row) => (
              <li key={row.id} className="flex items-end gap-2">
                <div className="grid flex-1 gap-2">
                  <Label htmlFor={`custom-key-${row.id}`}>Property</Label>
                  <Input
                    id={`custom-key-${row.id}`}
                    name={`key-${row.id}`}
                    value={row.key}
                    placeholder="key"
                    onChange={(event) =>
                      updateRow(row.id, { key: event.target.value })
                    }
                  />
                </div>
                <div className="grid flex-1 gap-2">
                  <Label htmlFor={`custom-value-${row.id}`}>Value</Label>
                  <Input
                    id={`custom-value-${row.id}`}
                    name={`value-${row.id}`}
                    value={row.value}
                    placeholder="value"
                    onChange={(event) =>
                      updateRow(row.id, { value: event.target.value })
                    }
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${row.key || "property"}`}
                  onClick={() =>
                    setRows((previous) =>
                      previous.filter((item) => item.id !== row.id),
                    )
                  }
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
=======

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {Object.entries(colors).map(([code, color]) => (
            <Button
              key={code}
              type="button"
              variant="outline"
              size="icon"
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
              onClick={() => insertCode(code)}
              title={`&${code} ${label}`}
              aria-label={`Insert ${label} format code`}
              className="h-7 rounded-md border px-2 font-mono text-xs text-muted-foreground hover:bg-accent"
            >
              &{code}
            </Button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
        <h3 className="font-medium">Server settings</h3>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          {knownFields.map((field) => {
            const row = rows.find((item) => item.key === field.key);
            const value = row?.value ?? "";
            return (
              <div key={field.key} className="grid gap-2">
                <Label htmlFor={`prop-${field.key}`}>{field.label}</Label>
                {field.kind === "select" && field.options ? (
                  <Select
                    items={field.options.map((option) => ({
                      value: option,
                      label: option,
                    }))}
                    value={field.options.includes(value) ? value : null}
                    onValueChange={(next) => {
                      if (next !== null) {
                        updateField(field.key, next);
                      }
                    }}
                  >
                    <SelectTrigger id={`prop-${field.key}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {field.options.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`prop-${field.key}`}
                    name={field.key}
                    type={field.kind === "number" ? "number" : "text"}
                    min={field.kind === "number" ? 0 : undefined}
                    value={value}
                    onChange={(event) =>
                      updateField(field.key, event.target.value)
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-medium">Other properties</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Every setting that is not shown above, kept exactly as written.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              setRows((previous) => [
                ...previous,
                { id: nextId.current++, key: "", value: "" },
              ])
            }
          >
            <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
            Add property
          </Button>
        </div>

        {customRows.length === 0 ? (
          <p className="mt-5 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No extra properties. Add one if your server needs a setting that is
            not listed above.
          </p>
        ) : (
          <ul className="mt-5 grid gap-3">
            {customRows.map((row) => (
              <li key={row.id} className="flex items-end gap-2">
                <div className="grid flex-1 gap-2">
                  <Label htmlFor={`custom-key-${row.id}`}>Property</Label>
                  <Input
                    id={`custom-key-${row.id}`}
                    name={`key-${row.id}`}
                    value={row.key}
                    placeholder="key"
                    onChange={(event) =>
                      updateRow(row.id, { key: event.target.value })
                    }
                  />
                </div>
                <div className="grid flex-1 gap-2">
                  <Label htmlFor={`custom-value-${row.id}`}>Value</Label>
                  <Input
                    id={`custom-value-${row.id}`}
                    name={`value-${row.id}`}
                    value={row.value}
                    placeholder="value"
                    onChange={(event) =>
                      updateRow(row.id, { value: event.target.value })
                    }
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${row.key || "property"}`}
                  onClick={() =>
                    setRows((previous) =>
                      previous.filter((item) => item.id !== row.id),
                    )
                  }
                >
                  <HugeiconsIcon icon={TrashIcon} />
                </Button>
              </li>
            ))}
          </ul>
>>>>>>> ffa0c3c (wip stuff do not finish)
        )}
      </div>

      {needle && found === 0 && (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
          <SearchIcon className="size-5 text-muted-foreground" />
          <p className="mt-3 font-medium">
            No property matches “{query.trim()}”
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Check the spelling, or add it under Other properties.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => setQuery("")}
          >
            Clear search
          </Button>
        </div>
      )}

      {showMotd && (
        <MotdEditor
          serverId={serverId}
          motd={motd}
          maxPlayers={
            rows.find((row) => row.key === "max-players")?.value ?? ""
          }
          onChange={(value) => updateField("motd", value)}
        />
      )}

      {visibleFields.length > 0 && (
        <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
          <h3 className="font-medium">Server settings</h3>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            {visibleFields.map((field) => {
              const row = rows.find((item) => item.key === field.key);
              const value = row?.value ?? "";
              return (
                <div key={field.key} className="grid gap-2">
                  <Label htmlFor={`prop-${field.key}`}>{field.label}</Label>
                  {field.kind === "select" && field.options ? (
                    <Select
                      items={field.options.map((option) => ({
                        value: option,
                        label: option,
                      }))}
                      value={field.options.includes(value) ? value : null}
                      onValueChange={(next) => {
                        if (next !== null) {
                          updateField(field.key, next);
                        }
                      }}
                    >
                      <SelectTrigger
                        id={`prop-${field.key}`}
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {field.options.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={`prop-${field.key}`}
                      name={field.key}
                      type={field.kind === "number" ? "number" : "text"}
                      min={field.kind === "number" ? 0 : undefined}
                      value={value}
                      onChange={(event) =>
                        updateField(field.key, event.target.value)
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(!needle || visibleCustom.length > 0) && (
        <div className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="font-medium">Other properties</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Every setting that is not shown above, kept exactly as written.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() =>
                setRows((previous) => [
                  ...previous,
                  { id: nextId.current++, key: "", value: "" },
                ])
              }
            >
              <PlusIcon data-icon="inline-start" />
              Add property
            </Button>
          </div>

          {customRows.length === 0 ? (
            <p className="mt-5 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No extra properties. Add one if your server needs a setting that
              is not listed above.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3">
              {visibleCustom.map((row) => (
                <li key={row.id} className="flex items-end gap-2">
                  <div className="grid flex-1 gap-2">
                    <Label htmlFor={`custom-key-${row.id}`}>Property</Label>
                    <Input
                      id={`custom-key-${row.id}`}
                      name={`key-${row.id}`}
                      value={row.key}
                      placeholder="key"
                      onChange={(event) =>
                        updateRow(row.id, { key: event.target.value })
                      }
                    />
                  </div>
                  <div className="grid flex-1 gap-2">
                    <Label htmlFor={`custom-value-${row.id}`}>Value</Label>
                    <Input
                      id={`custom-value-${row.id}`}
                      name={`value-${row.id}`}
                      value={row.value}
                      placeholder="value"
                      onChange={(event) =>
                        updateRow(row.id, { value: event.target.value })
                      }
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${row.key || "property"}`}
                    onClick={() =>
                      setRows((previous) =>
                        previous.filter((item) => item.id !== row.id),
                      )
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
