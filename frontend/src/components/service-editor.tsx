"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileText,
  GitBranch,
  Loader2,
  Save,
  Server as ServerIcon,
  Terminal,
  X,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { createService, getServices, getShells, updateService } from "@/lib/api";
import {
  draftToToml,
  INITIAL_DRAFT,
  missingRequiredFields,
  ServiceDraft,
  tomlToDraft,
  type NamedImage,
  type NamedCommand,
} from "@/lib/toml";
import type { Service } from "@/lib/types";

const TomlEditor = dynamic(() => import("@/components/toml-editor").then((m) => m.TomlEditor), {
  ssr: false,
  loading: () => <div className="h-80" />,
});

const ShellEditor = dynamic(() => import("@/components/toml-editor").then((m) => m.ShellEditor), {
  ssr: false,
  loading: () => <div className="h-80" />,
});

const SHELLS = [
  "/bin/sh",
  "/bin/bash",
  "/bin/ash",
  "/bin/zsh",
  "/bin/fish",
  "/usr/bin/env",
] as const;

type EditorTab = "general" | "process" | "install";

function SectionTitle({
  children,
  icon,
  description,
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
  description?: string;
}) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <div className="size-9 shrink-0 flex items-center justify-center rounded-xl bg-muted text-muted-foreground">
        {icon}
      </div>
      <div>
        <h3 className="font-medium text-lg">{children}</h3>
        {description && <p className="text-sm text-muted-foreground mt-0.5">{description}</p>}
      </div>
    </div>
  );
}

function FormField({
  label,
  children,
  required,
  helper,
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  helper?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label className="flex items-center gap-1.5">
        {label}
        {required && (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {children}
      {helper && <p className="text-xs text-muted-foreground">{helper}</p>}
    </div>
  );
}

function NamedEntryList<T extends { name: string; [key: string]: string }>({
  entries,
  onChange,
  nameLabel = "Name",
  valueLabel = "Value",
  valuePlaceholder = "",
  valueKey = "value",
  required = false,
}: {
  entries: T[];
  onChange: (entries: T[]) => void;
  nameLabel?: string;
  valueLabel?: string;
  valuePlaceholder?: string;
  valueKey: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-3">
      {entries.map((entry, index) => (
        <div key={index} className="flex gap-2">
          <Input
            placeholder={nameLabel}
            value={entry.name}
            className="w-40"
            onChange={(e) => {
              const next = [...entries];
              next[index] = { ...next[index], name: e.target.value };
              onChange(next);
            }}
          />
          <Input
            placeholder={valuePlaceholder}
            value={String(entry[valueKey])}
            onChange={(e) => {
              const next = [...entries];
              next[index] = { ...next[index], [valueKey]: e.target.value };
              onChange(next);
            }}
            className="flex-1"
            aria-label={valueLabel}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              const next = entries.filter((_, i) => i !== index);
              onChange(next);
            }}
            aria-label={`Remove ${nameLabel.toLowerCase()}`}
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          const newEntry = { name: "", [valueKey]: "" } as T;
          onChange([...entries, newEntry]);
        }}
        className="w-full"
      >
        <Check className="size-4 mr-1.5" /> Add {nameLabel}
      </Button>
    </div>
  );
}

function KeyValueList({
  entries,
  onChange,
  placeholder = "key = value",
}: {
  entries: string[];
  onChange: (entries: string[]) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-2">
      {entries.map((entry, index) => (
        <div key={index} className="flex gap-2">
          <Input
            placeholder={placeholder}
            value={entry}
            onChange={(e) => {
              const next = [...entries];
              next[index] = e.target.value;
              onChange(next);
            }}
            className="flex-1"
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange(entries.filter((_, i) => i !== index))}
            aria-label="Remove entry"
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        onClick={() => onChange([...entries, ""])}
        className="w-full"
      >
        <Check className="size-4 mr-1.5" /> Add entry
      </Button>
    </div>
  );
}

export function ServiceEditor({ initialService }: { initialService?: Service }) {
  const router = useRouter();
  const params = useParams();
  const key = params.key as string | undefined;
  const isEdit = Boolean(key && key !== "new");

  const [view, setView] = useState<"visual" | "toml">("visual");
  const [section, setSection] = useState<EditorTab>("general");
  const [draft, setDraft] = useState<ServiceDraft>(INITIAL_DRAFT);
  const [source, setSource] = useState(() => draftToToml(INITIAL_DRAFT, key));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [services, setServices] = useState<Service[]>([]);

  // Load available services for "Copy settings from" dropdowns
  useEffect(() => {
    getServices()
      .then(setServices)
      .catch(() => {});
  }, []);

  // Initialize from initialService (for edit mode) or reset to defaults
  useEffect(() => {
    if (initialService) {
      const nextSource = initialService.source ?? draftToToml(INITIAL_DRAFT, key);
      setSource(nextSource);
      setDraft(tomlToDraft(nextSource));
      setView("visual");
      setSection("general");
      setError(null);
    } else if (!isEdit) {
      setSource(draftToToml(INITIAL_DRAFT));
      setDraft(INITIAL_DRAFT);
      setView("visual");
      setSection("general");
    }
  }, [initialService, isEdit, key]);

  function switchView(next: "visual" | "toml") {
    if (next === view) return;
    if (next === "visual") {
      try {
        setDraft(tomlToDraft(source));
      } catch {
        setError("Invalid TOML — fix errors before switching to Visual editor.");
        return;
      }
    } else {
      setSource(draftToToml(draft, key));
    }
    setError(null);
    setView(next);
  }

  function update<K extends keyof ServiceDraft>(field: K, value: ServiceDraft[K]) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (view === "visual") setSource(draftToToml(next, key));
  }

  function updateNested<T>(field: keyof ServiceDraft, index: number, value: T) {
    const current = draft[field] as T[];
    const next = [...current];
    next[index] = value;
    update(field, next as ServiceDraft[keyof ServiceDraft]);
  }

  async function handleSave() {
    setError(null);
    const missing = missingRequiredFields(draft);
    if (missing.length > 0) {
      setError(`Required fields missing: ${missing.join(", ")}`);
      return;
    }
    const toml = view === "toml" ? source : draftToToml(draft, key);
    setPending(true);
    try {
      if (isEdit && key) {
        await updateService(key, toml);
      } else {
        const newKey = draft.name
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "-")
          .slice(0, 64)
          .replace(/^[-_]+/, "");
        if (!newKey) {
          setError("Could not generate a valid key from the name.");
          return;
        }
        await createService(newKey, toml);
      }
      router.push("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the service.");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!key) return;
    setDeleting(true);
    try {
      await fetch(`/api/services/${encodeURIComponent(key)}`, {
        method: "DELETE",
      });
      router.push("/admin");
      router.refresh();
    } catch {
      // Error handled by alert dialog
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
        <Button variant="ghost" nativeButton={false} render={<a href="/admin" />}>
          <ArrowLeft className="size-4 mr-1.5" />
          Back to Services
        </Button>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setDeleting(true)}
            disabled={!isEdit}
            className="text-muted-foreground hover:text-destructive"
          >
            Delete
          </Button>
          <Button onClick={handleSave} disabled={pending}>
            {pending && (
              <Loader2 className="size-4 mr-1.5 animate-spin motion-reduce:animate-none" />
            )}
            <Save className="size-4 mr-1.5" />
            {isEdit ? "Save changes" : "Save service"}
          </Button>
        </div>
      </div>

      <Tabs value={view} onValueChange={switchView}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="visual">
            <ServerIcon className="size-4 mr-1.5" />
            Visual editor
          </TabsTrigger>
          <TabsTrigger value="toml">
            <FileText className="size-4 mr-1.5" />
            TOML editor
          </TabsTrigger>
        </TabsList>

        <TabsContent value="visual">
          <Tabs
            value={section}
            onValueChange={setSection}
            className="mt-6 flex flex-col gap-6 lg:flex-row! lg:gap-8"
          >
            <aside className="shrink-0">
              <TabsList className="grid h-auto! w-full grid-cols-3 gap-1.5 p-1.5 lg:flex lg:w-56 lg:flex-col lg:items-stretch lg:gap-1 lg:p-2">
                <TabsTrigger
                  value="general"
                  className="h-auto! min-w-0 px-2! py-2! text-[11px] sm:text-xs lg:justify-start lg:px-3! lg:text-sm"
                >
                  <ServerIcon className="hidden size-4 shrink-0 sm:block sm:mr-1.5 lg:mr-2" />
                  General
                </TabsTrigger>
                <TabsTrigger
                  value="process"
                  className="h-auto! min-w-0 px-2! py-2! text-[11px] sm:text-xs lg:justify-start lg:px-3! lg:text-sm"
                >
                  <Terminal className="hidden size-4 shrink-0 sm:block sm:mr-1.5 lg:mr-2" />
                  Process Management
                </TabsTrigger>
                <TabsTrigger
                  value="install"
                  className="h-auto! min-w-0 px-2! py-2! text-[11px] sm:text-xs lg:justify-start lg:px-3! lg:text-sm"
                >
                  <GitBranch className="hidden size-4 shrink-0 sm:block sm:mr-1.5 lg:mr-2" />
                  Install Script
                </TabsTrigger>
              </TabsList>
            </aside>

            <div className="min-w-0 flex-1">
              <TabsContent value="general" className="mt-0">
                <Card className="p-6">
                  <SectionTitle
                    icon={<ServerIcon className="size-5" />}
                    description="Basic service identification and Docker images"
                  >
                    General
                  </SectionTitle>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Name" required>
                      <Input
                        id="service-name"
                        value={draft.name}
                        onChange={(e) => update("name", e.target.value)}
                        placeholder="Paper"
                        required
                      />
                    </FormField>
                    <FormField label="Author" required>
                      <Input
                        id="service-author"
                        value={draft.author}
                        onChange={(e) => update("author", e.target.value)}
                        placeholder="Lodestone Panel"
                        required
                      />
                    </FormField>
                  </div>

                  <FormField label="Description">
                    <Textarea
                      id="service-description"
                      value={draft.description}
                      onChange={(e) => update("description", e.target.value)}
                      placeholder="Fast Paper server with Bukkit and Paper plugin support."
                      rows={3}
                      className="w-full"
                    />
                  </FormField>

                  <FormField
                    label="Update URL"
                    helper="Must point directly to the raw .yaml/.json file"
                  >
                    <Input
                      id="service-update-url"
                      type="url"
                      value={draft.updateUrl}
                      onChange={(e) => update("updateUrl", e.target.value)}
                      placeholder="https://github.com/.../egg-paper.yaml"
                    />
                  </FormField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Force outgoing IP"
                      helper="Forces all outgoing traffic to use the server's primary IP. Disables internal networking."
                    >
                      <Switch
                        id="service-force-ip"
                        checked={draft.forceOutgoingIp}
                        onCheckedChange={(checked) => update("forceOutgoingIp", checked)}
                      />
                    </FormField>
                  </div>

                  <FormField
                    label="File denylist"
                    helper="Files the end user cannot edit (comma-separated)"
                  >
                    <KeyValueList
                      entries={draft.fileDenylist}
                      onChange={(v) => update("fileDenylist", v)}
                      placeholder="server.properties"
                    />
                  </FormField>

                  <FormField
                    label="Features"
                    helper="Features this service supports (comma-separated)"
                  >
                    <KeyValueList
                      entries={draft.features}
                      onChange={(v) => update("features", v)}
                      placeholder="eula, java_version"
                    />
                  </FormField>

                  <FormField
                    label="Tags"
                    helper="Tags for filtering and discovery (comma-separated)"
                  >
                    <KeyValueList
                      entries={draft.tags}
                      onChange={(v) => update("tags", v)}
                      placeholder="minecraft, java"
                    />
                  </FormField>

                  <FormField label="Docker images" helper="The first image is used as default">
                    <NamedEntryList
                      entries={draft.dockerImages as { name: string; image: string }[]}
                      onChange={(v) => update("dockerImages", v as NamedImage[])}
                      nameLabel="Image name"
                      valueLabel="Image URI"
                      valuePlaceholder="itzg/minecraft-server:latest"
                      valueKey="image"
                      required
                    />
                  </FormField>

                  <FormField
                    label="Startup commands"
                    required
                    helper="The first command is the default"
                  >
                    <NamedEntryList
                      entries={
                        draft.startupCommands as {
                          name: string;
                          command: string;
                        }[]
                      }
                      onChange={(v) => update("startupCommands", v as NamedCommand[])}
                      nameLabel="Display name"
                      valueLabel="Command"
                      valuePlaceholder="java -Xms128M -XX:MaxRAMPercentage=95.0 -jar {{SERVER_JARFILE}}"
                      valueKey="command"
                      required
                    />
                  </FormField>
                </Card>
              </TabsContent>

              <TabsContent value="process" className="mt-0">
                <Card className="p-6">
                  <SectionTitle
                    icon={<Terminal className="size-5" />}
                    description="How the daemon manages the server process"
                  >
                    Process Management
                  </SectionTitle>

                  <FormField
                    label="Copy settings from"
                    helper="Inherit process settings from another service"
                  >
                    <NativeSelect
                      value={draft.copyProcessFrom}
                      onChange={(e) => update("copyProcessFrom", e.target.value)}
                    >
                      <NativeSelectOption value="">None</NativeSelectOption>
                      {services.map((s) => (
                        <NativeSelectOption key={s.key} value={s.key}>
                          {s.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </FormField>

                  <FormField
                    label="Stop command"
                    required
                    helper="Command sent to stop the server gracefully (use ^C for SIGINT)"
                  >
                    <Input
                      id="service-stop-command"
                      value={draft.stopCommand}
                      onChange={(e) => update("stopCommand", e.target.value)}
                      placeholder="stop"
                      required
                    />
                  </FormField>

                  <FormField
                    label="Start configuration"
                    helper="JSON: values the daemon watches to determine startup completion"
                  >
                    <Textarea
                      id="service-start-config"
                      value={draft.startConfig}
                      onChange={(e) => update("startConfig", e.target.value)}
                      placeholder='{ "done": ")! For help, type " }'
                      rows={4}
                      className="w-full font-mono text-sm"
                    />
                  </FormField>

                  <FormField
                    label="Configuration files"
                    helper="JSON: files to modify and what parts to change"
                  >
                    <Textarea
                      id="service-config-files"
                      value={draft.configFiles}
                      onChange={(e) => update("configFiles", e.target.value)}
                      placeholder='{ "server.properties": { "parser": "properties", "find": { "server-port": "{{server.port}}" } } }'
                      rows={4}
                      className="w-full font-mono text-sm"
                    />
                  </FormField>

                  <FormField
                    label="Log configuration"
                    helper="JSON: where logs are stored and custom log settings"
                  >
                    <Textarea
                      id="service-log-config"
                      value={draft.logConfig}
                      onChange={(e) => update("logConfig", e.target.value)}
                      placeholder="{}"
                      rows={4}
                      className="w-full font-mono text-sm"
                    />
                  </FormField>
                </Card>
              </TabsContent>

              <TabsContent value="install" className="mt-0">
                <Card className="p-6">
                  <SectionTitle
                    icon={<GitBranch className="size-5" />}
                    description="Script run in a container to install the server software"
                  >
                    Install Script
                  </SectionTitle>

                  <FormField
                    label="Copy settings from"
                    helper="Inherit install script from another service"
                  >
                    <NativeSelect
                      value={draft.copyInstallFrom}
                      onChange={(e) => update("copyInstallFrom", e.target.value)}
                    >
                      <NativeSelectOption value="">None</NativeSelectOption>
                      {services.map((s) => (
                        <NativeSelectOption key={s.key} value={s.key}>
                          {s.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </FormField>

                  <FormField
                    label="Script Container"
                    required
                    helper="Docker image containing the install environment"
                  >
                    <Input
                      id="service-script-container"
                      value={draft.scriptContainer}
                      onChange={(e) => update("scriptContainer", e.target.value)}
                      placeholder="ghcr.io/pelican-eggs/installers:debian"
                      required
                    />
                  </FormField>

                  <FormField
                    label="Script Entry"
                    required
                    helper="Shell/interpreter to run the install script"
                  >
                    <NativeSelect
                      value={draft.scriptEntry}
                      onChange={(e) => update("scriptEntry", e.target.value)}
                      required
                    >
                      {SHELLS.map((shell) => (
                        <NativeSelectOption key={shell} value={shell}>
                          {shell}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </FormField>

                  <FormField
                    label="Install script"
                    helper="Shell script to install server files into /mnt/server"
                  >
                    <ShellEditor
                      value={draft.installScript}
                      onChange={(v) => update("installScript", v)}
                    />
                  </FormField>
                </Card>
              </TabsContent>
            </div>
          </Tabs>
        </TabsContent>

        <TabsContent value="toml">
          <div className="mt-6">
            <Card className="overflow-hidden">
              <TomlEditor value={source} onChange={setSource} />
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {error && (
        <div
          className="mt-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </div>
      )}

      <AlertDialog
        open={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this service?</AlertDialogTitle>
            <AlertDialogDescription>
              The TOML file is removed. Servers already using this service keep running.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
