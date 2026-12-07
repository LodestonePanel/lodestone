"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Loader2, Server as ServerIcon, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { createServer, getNodes, getServices, testNodeConnection } from "@/lib/api";
import { connectionLabels, connectionVariant } from "@/lib/node-status";
import type { Node, NodeConnection, Service } from "@/lib/types";

type Tab = "general" | "service" | "resources";
type FormErrors = Partial<Record<string, string>>;

interface FormState {
  name: string;
  description: string;
  nodeId: string;
  address: string;
  port: string;
  serviceKey: string;
  imageName: string;
  image: string;
  cpu: "unlimited" | "limited";
  cpuPercent: string;
  memory: "unlimited" | "limited";
  memoryMib: string;
  disk: "unlimited" | "limited";
  diskMib: string;
  swap: "unlimited" | "limited" | "disabled";
  swapMib: string;
  oomKiller: boolean;
}

const initialForm: FormState = {
  name: "",
  description: "",
  nodeId: "",
  address: "127.0.0.1",
  port: "25565",
  serviceKey: "",
  imageName: "",
  image: "",
  cpu: "unlimited",
  cpuPercent: "100",
  memory: "unlimited",
  memoryMib: "2048",
  disk: "unlimited",
  diskMib: "10240",
  swap: "unlimited",
  swapMib: "128",
  oomKiller: false,
};

function FormField({
  label,
  htmlFor,
  error,
  helper,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  helper?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor} className="flex items-center gap-1.5">
        {label}
        {required && (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : (
        helper && <p className="text-xs text-muted-foreground">{helper}</p>
      )}
    </div>
  );
}

function LimitFields({
  id,
  label,
  mode,
  value,
  unit,
  helper,
  error,
  onModeChange,
  onValueChange,
}: {
  id: string;
  label: string;
  mode: "unlimited" | "limited";
  value: string;
  unit: string;
  helper: string;
  error?: string;
  onModeChange: (mode: "unlimited" | "limited") => void;
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <FormField label={label} htmlFor={`${id}-mode`}>
          <Select value={mode} onValueChange={(next) => onModeChange(next as typeof mode)}>
            <SelectTrigger id={`${id}-mode`} className="w-full justify-between">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unlimited">Unlimited</SelectItem>
              <SelectItem value="limited">Limited</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        {mode === "limited" && (
          <FormField label={`${label} (${unit})`} htmlFor={`${id}-value`} required>
            <Input
              id={`${id}-value`}
              value={value}
              inputMode="numeric"
              onChange={(event) => onValueChange(event.target.value)}
            />
          </FormField>
        )}
      </div>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">{helper}</p>
      )}
    </div>
  );
}

export function CreateServerForm() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("general");
  const [form, setForm] = useState<FormState>(initialForm);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [testResults, setTestResults] = useState<Record<string, NodeConnection>>({});
  const [testing, setTesting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([getNodes(), getServices()])
      .then(([nodeList, serviceList]) => {
        if (!active) return;
        setNodes(nodeList);
        setServices(serviceList);
        setForm((current) => {
          const image = serviceList.find(
            (service) => service.key === (current.serviceKey || serviceList[0]?.key),
          )?.dockerImages[0];
          return {
            ...current,
            nodeId: current.nodeId || nodeList[0]?.id || "",
            serviceKey: current.serviceKey || serviceList[0]?.key || "",
            imageName: current.imageName || image?.name || "",
            image: current.image || image?.image || "",
          };
        });
      })
      .catch((cause: unknown) => {
        if (active)
          setSubmitError(cause instanceof Error ? cause.message : "Could not load panel data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!form.nodeId) return;
    let active = true;
    setTesting(true);
    testNodeConnection(form.nodeId)
      .then((result) => {
        if (active) setTestResults((current) => ({ ...current, [form.nodeId]: result }));
      })
      .catch(() => {
        if (active) {
          setTestResults((current) => ({
            ...current,
            [form.nodeId]: {
              state: "error",
              message: "Could not test the node connection.",
            },
          }));
        }
      })
      .finally(() => {
        if (active) setTesting(false);
      });
    return () => {
      active = false;
    };
  }, [form.nodeId]);

  const selectedNode = nodes.find((node) => node.id === form.nodeId);
  const connection = testResults[form.nodeId] ?? selectedNode?.connection;
  const selectedService = services.find((service) => service.key === form.serviceKey);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key as string]) return current;
      const next = { ...current };
      delete next[key as string];
      return next;
    });
  }

  function selectService(key: string) {
    const image = services.find((service) => service.key === key)?.dockerImages[0];
    setForm((current) => ({
      ...current,
      serviceKey: key,
      imageName: image?.name ?? "",
      image: image?.image ?? "",
    }));
    setErrors((current) => {
      const next = { ...current };
      delete next.serviceKey;
      delete next.image;
      return next;
    });
  }

  function validate(): boolean {
    const next: FormErrors = {};
    const name = form.name.trim();
    if (!name) next.name = "Server name is required.";
    else if (name.length > 100) next.name = "Server name must be 100 characters or fewer.";
    if (!form.nodeId) next.nodeId = "Select a node.";
    if (
      !/^(\d{1,3}\.){3}\d{1,3}$/.test(form.address.trim()) ||
      form.address
        .trim()
        .split(".")
        .some((part) => Number(part) > 255)
    ) {
      next.address = "Enter a valid IPv4 address.";
    }
    const port = Number(form.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      next.port = "Port must be between 1024 and 65535.";
    }
    if (!form.serviceKey) next.serviceKey = "Select a service.";
    if (!form.imageName || !form.image) next.image = "Select a Docker image.";
    if (
      form.cpu === "limited" &&
      !(Number(form.cpuPercent) >= 1 && Number(form.cpuPercent) <= 100)
    ) {
      next.cpu = "CPU percentage must be between 1 and 100.";
    }
    if (form.memory === "limited" && !Number.isInteger(Number(form.memoryMib))) {
      next.memory = "Enter a memory limit in MiB.";
    }
    if (form.disk === "limited" && !Number.isInteger(Number(form.diskMib))) {
      next.disk = "Enter a disk limit in MiB.";
    }
    if (form.swap === "limited" && !Number.isInteger(Number(form.swapMib))) {
      next.swap = "Enter a swap limit in MiB.";
    }
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      if (["name", "nodeId", "address", "port"].includes(first)) setTab("general");
      else if (["serviceKey", "image"].includes(first)) setTab("service");
      else setTab("resources");
    }
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    if (!validate()) return;
    setPending(true);
    try {
      await createServer({
        name: form.name.trim(),
        description: form.description.trim(),
        nodeId: form.nodeId,
        serviceKey: form.serviceKey,
        imageName: form.imageName,
        image: form.image,
        allocation: { address: form.address.trim(), port: Number(form.port) },
        resources: {
          cpu: { mode: form.cpu, value: form.cpu === "limited" ? Number(form.cpuPercent) : null },
          memory: {
            mode: form.memory,
            value: form.memory === "limited" ? Number(form.memoryMib) : null,
          },
          disk: { mode: form.disk, value: form.disk === "limited" ? Number(form.diskMib) : null },
          swap: {
            mode: form.swap,
            value: form.swap === "limited" ? Number(form.swapMib) : null,
          },
          oomKiller: form.oomKiller,
        },
      });
      router.push("/dashboard");
      router.refresh();
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : "Could not create the server.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" nativeButton={false} render={<Link href="/dashboard" />}>
          <ArrowLeft data-icon="inline-start" />
          Dashboard
        </Button>
      </div>

      <header className="mt-8">
        <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">New server</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Choose a node, a service, and the limits for your Minecraft server.
        </p>
      </header>

      {submitError && (
        <p
          className="mt-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {submitError}
        </p>
      )}

      <Card className="mt-8 gap-0 py-0">
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <div className="border-b border-border/70 p-4 sm:p-6">
            <TabsList>
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="service">Service &amp; Installation</TabsTrigger>
              <TabsTrigger value="resources">Resource Limits &amp; Docker</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="general" className="p-4 sm:p-6">
            <div className="grid gap-5">
              <FormField label="Server name" htmlFor="server-name" error={errors.name} required>
                <Input
                  id="server-name"
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                  placeholder="My server"
                  maxLength={100}
                />
              </FormField>

              <FormField label="Description" htmlFor="server-description" helper="Optional.">
                <Textarea
                  id="server-description"
                  value={form.description}
                  onChange={(event) => update("description", event.target.value)}
                  placeholder="A short description of this server"
                  rows={3}
                />
              </FormField>

              <FormField label="Node" htmlFor="server-node" error={errors.nodeId} required>
                <Select
                  value={form.nodeId}
                  onValueChange={(value) => update("nodeId", value ?? "")}
                >
                  <SelectTrigger id="server-node" className="w-full justify-between">
                    <SelectValue placeholder={loading ? "Loading nodes…" : "Select a node"} />
                  </SelectTrigger>
                  <SelectContent>
                    {nodes.map((node) => (
                      <SelectItem key={node.id} value={node.id}>
                        {node.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              {selectedNode && (
                <Card className="gap-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <ServerIcon className="size-4 text-muted-foreground" />
                    <span className="font-medium">{selectedNode.name}</span>
                    {testing ? (
                      <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                    ) : (
                      connection && (
                        <Badge variant={connectionVariant(connection.state)}>
                          {connectionLabels[connection.state]}
                        </Badge>
                      )
                    )}
                  </div>
                  {selectedNode.description && (
                    <p className="text-sm text-muted-foreground">{selectedNode.description}</p>
                  )}
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {selectedNode.url}
                  </p>
                  {connection?.message && (
                    <p className="text-xs text-muted-foreground">{connection.message}</p>
                  )}
                  {connection?.info && (
                    <div className="grid gap-2 pt-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <p>
                        Node software: {connection.info.name} {connection.info.version}
                      </p>
                      <p>
                        Platform: {connection.info.platform} ({connection.info.arch})
                      </p>
                      <p className="flex items-center gap-1">
                        {connection.info.podmanAvailable ? (
                          <CheckCircle2 className="size-3.5" />
                        ) : (
                          <XCircle className="size-3.5" />
                        )}
                        Podman {connection.info.podmanAvailable ? "available" : "unavailable"}
                      </p>
                    </div>
                  )}
                </Card>
              )}

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  label="Primary allocation (IPv4)"
                  htmlFor="server-address"
                  error={errors.address}
                  required
                >
                  <Input
                    id="server-address"
                    value={form.address}
                    onChange={(event) => update("address", event.target.value)}
                    placeholder="127.0.0.1"
                    inputMode="numeric"
                  />
                </FormField>
                <FormField
                  label="Primary allocation (port)"
                  htmlFor="server-port"
                  error={errors.port}
                  required
                >
                  <Input
                    id="server-port"
                    value={form.port}
                    onChange={(event) => update("port", event.target.value)}
                    placeholder="25565"
                    inputMode="numeric"
                  />
                </FormField>
              </div>
              <p className="text-xs text-muted-foreground">
                The selected node validates that this address and port are usable when you create
                the server.
              </p>
            </div>
          </TabsContent>

          <TabsContent value="service" className="p-4 sm:p-6">
            <div className="grid gap-5">
              <FormField
                label="Service (egg)"
                htmlFor="server-service"
                error={errors.serviceKey}
                required
              >
                <Select
                  value={form.serviceKey}
                  onValueChange={(value) => selectService(value ?? "")}
                >
                  <SelectTrigger id="server-service" className="w-full justify-between">
                    <SelectValue placeholder={loading ? "Loading services…" : "Select a service"} />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((service) => (
                      <SelectItem key={service.key} value={service.key}>
                        {service.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              {selectedService && (
                <p className="text-sm text-muted-foreground">
                  {selectedService.description || selectedService.software || "No description"}
                </p>
              )}

              <FormField
                label="Docker image"
                htmlFor="server-image-name"
                error={errors.image}
                required
              >
                <Select
                  value={form.imageName}
                  onValueChange={(value) => {
                    const image = selectedService?.dockerImages.find(
                      (entry) => entry.name === value,
                    );
                    setForm((current) => ({
                      ...current,
                      imageName: value ?? "",
                      image: image?.image ?? "",
                    }));
                    setErrors((current) => {
                      const next = { ...current };
                      delete next.image;
                      return next;
                    });
                  }}
                >
                  <SelectTrigger id="server-image-name" className="w-full justify-between">
                    <SelectValue placeholder="Select an image" />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedService?.dockerImages.map((image) => (
                      <SelectItem key={image.name} value={image.name}>
                        {image.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="Image" htmlFor="server-image">
                <Input id="server-image" value={form.image} readOnly className="font-mono" />
              </FormField>

              {!selectedService && !loading && (
                <p className="text-sm text-muted-foreground">
                  No services available. Create one on the admin page first.
                </p>
              )}
            </div>
          </TabsContent>

          <TabsContent value="resources" className="p-4 sm:p-6">
            <div className="grid gap-5">
              <LimitFields
                id="cpu"
                label="CPU"
                mode={form.cpu}
                value={form.cpuPercent}
                unit="%"
                helper="Percentage of one CPU core."
                error={errors.cpu}
                onModeChange={(mode) => update("cpu", mode)}
                onValueChange={(value) => update("cpuPercent", value)}
              />
              <LimitFields
                id="memory"
                label="Memory"
                mode={form.memory}
                value={form.memoryMib}
                unit="MiB"
                helper="Container memory limit."
                error={errors.memory}
                onModeChange={(mode) => update("memory", mode)}
                onValueChange={(value) => update("memoryMib", value)}
              />
              <LimitFields
                id="disk"
                label="Disk"
                mode={form.disk}
                value={form.diskMib}
                unit="MiB"
                helper="Container storage limit."
                error={errors.disk}
                onModeChange={(mode) => update("disk", mode)}
                onValueChange={(value) => update("diskMib", value)}
              />

              <div className="grid gap-1.5">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <FormField label="Swap" htmlFor="swap-mode">
                    <Select
                      value={form.swap}
                      onValueChange={(value) => update("swap", value as FormState["swap"])}
                    >
                      <SelectTrigger id="swap-mode" className="w-full justify-between">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unlimited">Unlimited</SelectItem>
                        <SelectItem value="limited">Limited</SelectItem>
                        <SelectItem value="disabled">Disabled</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  {form.swap === "limited" && (
                    <FormField label="Swap (MiB)" htmlFor="swap-value" required>
                      <Input
                        id="swap-value"
                        value={form.swapMib}
                        inputMode="numeric"
                        onChange={(event) => update("swapMib", event.target.value)}
                      />
                    </FormField>
                  )}
                </div>
                {errors.swap && (
                  <p className="text-xs text-destructive" role="alert">
                    {errors.swap}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 rounded-2xl border p-4">
                <div className="grid gap-1">
                  <Label htmlFor="oom-killer">OOM Killer</Label>
                  <p className="text-xs text-muted-foreground">
                    Enabled lets the host kill the container when it runs out of memory.
                  </p>
                </div>
                <Switch
                  id="oom-killer"
                  checked={form.oomKiller}
                  onCheckedChange={(checked) => update("oomKiller", checked)}
                />
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField label="Docker Image Name" htmlFor="docker-image-name">
                  <Input id="docker-image-name" value={form.imageName} readOnly />
                </FormField>
                <FormField label="Docker Image" htmlFor="docker-image-resource">
                  <Input
                    id="docker-image-resource"
                    value={form.image}
                    readOnly
                    className="font-mono"
                  />
                </FormField>
              </div>
              <p className="text-xs text-muted-foreground">
                Image name and image come from the selection in Service &amp; Installation.
              </p>
            </div>
          </TabsContent>
        </Tabs>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 p-4 sm:p-6">
          <Button variant="outline" nativeButton={false} render={<Link href="/dashboard" />}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || loading}>
            {pending && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            Create server
          </Button>
        </div>
      </Card>
    </form>
  );
}
