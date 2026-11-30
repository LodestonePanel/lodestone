"use client";

import {
  CompassIcon,
  LoaderCircleIcon,
  PlusIcon,
  TriangleAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/files";
import type { World, WorldsResponse } from "@/lib/types";

const dimensionOptions = [
  { value: "overworld", label: "Overworld" },
  { value: "nether", label: "Nether" },
  { value: "end", label: "The End" },
];

const typeOptions = [
  { value: "default", label: "Default" },
  { value: "flat", label: "Flat" },
  { value: "large_biomes", label: "Large Biomes" },
  { value: "amplified", label: "Amplified" },
];

const images: Record<string, string> = {
  overworld: "/overworld.png",
  nether: "/nether.png",
  end: "/the_end.png",
};

/** Superflat worlds get their own picture; other worlds use the dimension. */
function imageFor(world: Pick<World, "dimension" | "world_type">) {
  if (world.world_type === "flat" && world.dimension === "overworld") {
    return "/flat.png";
  }
  return images[world.dimension] ?? "/overworld.png";
}

function dimensionLabel(dimension: string) {
  return (
    dimensionOptions.find((option) => option.value === dimension)?.label ??
    dimension
  );
}

function typeLabel(worldType: string) {
  return (
    typeOptions.find((option) => option.value === worldType)?.label ?? worldType
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b py-2 last:border-0">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all text-right font-mono text-xs">
        {value}
      </dd>
    </div>
  );
}

/** Worlds registered on a Minecraft service. */
export function Worlds({ serverId }: { serverId: number }) {
  const [worlds, setWorlds] = useState<World[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [seed, setSeed] = useState("");
  const [dimension, setDimension] = useState("overworld");
  const [worldType, setWorldType] = useState("default");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<World | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/v0/servers/${serverId}/worlds`);
      if (!response.ok) {
        throw new Error(await errorMessage(response, "Could not load worlds."));
      }
      const data = (await response.json()) as WorldsResponse;
      setWorlds(data.worlds);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load worlds.",
      );
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setName("");
      setSeed("");
      setDimension("overworld");
      setWorldType("default");
      setFormError(null);
      setSaving(false);
    }
    setOpen(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const response = await fetch(`/v0/servers/${serverId}/worlds`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          seed: seed.trim(),
          dimension,
          world_type: worldType,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (body as { error?: string }).error ?? "Could not create the world.",
        );
      }
      setWorlds((previous) => [body as World, ...previous]);
      setOpen(false);
      toast.success(`Created ${name.trim()}`);
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not create the world.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="worlds-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="worlds-heading"
            className="text-lg font-medium tracking-[-0.02em]"
          >
            Worlds
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Worlds on this server, including ones Minecraft created on first
            start.
          </p>
        </div>
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogTrigger render={<Button />}>
            <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
            New world
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <form method="post" onSubmit={handleSubmit} className="grid gap-5">
              <DialogHeader>
                <DialogTitle>Create a world</DialogTitle>
                <DialogDescription>
                  Register a new world and prepare its directory on the server.
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-2">
                <Label htmlFor="world-name">
                  Name
                  <RequiredMark />
                </Label>
                <Input
                  id="world-name"
                  name="name"
                  required
                  maxLength={64}
                  autoComplete="off"
                  placeholder="Survival"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="world-seed">Seed</Label>
                <Input
                  id="world-seed"
                  name="seed"
                  maxLength={128}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Leave empty to pick a random seed"
                  value={seed}
                  onChange={(event) => setSeed(event.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="world-dimension">Dimension</Label>
                  <Select
                    items={dimensionOptions}
                    value={dimension}
                    onValueChange={(value) =>
                      value !== null && setDimension(value)
                    }
                  >
                    <SelectTrigger id="world-dimension" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {dimensionOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="world-type">Type</Label>
                  <Select
                    items={typeOptions}
                    value={worldType}
                    onValueChange={(value) =>
                      value !== null && setWorldType(value)
                    }
                  >
                    <SelectTrigger id="world-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {typeOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {formError && (
                <p
                  role="alert"
                  aria-live="polite"
                  className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none"
                >
                  {formError}
                </p>
              )}

              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  Cancel
                </DialogClose>
                <Button type="submit" disabled={saving}>
                  {saving && (
                    <HugeiconsIcon
                      icon={LoaderCircleIcon}
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                  )}
                  Create
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {error && (
        <p className="mt-6 flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <HugeiconsIcon
            icon={TriangleAlertIcon}
            className="mt-0.5 size-4 shrink-0"
          />
          {error}
        </p>
      )}

      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-72 animate-pulse rounded-xl border bg-muted/50"
            />
          ))}
        </div>
      ) : worlds.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
            <HugeiconsIcon icon={CompassIcon} className="size-5" />
          </span>
          <h3 className="mt-4 font-medium">No worlds yet</h3>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Start the server and join once, or create a world, and it will show
            up here.
          </p>
        </div>
      ) : (
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {worlds.map((world) => (
            <li key={world.id}>
              <Button
                type="button"
                variant="ghost"
                aria-label={`View details for ${world.name}`}
                onClick={() => setSelected(world)}
                className="group/card flex h-auto w-full flex-col items-stretch gap-0 justify-start overflow-hidden rounded-xl border bg-card p-0 text-left shadow-xs transition-all duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              >
                <div className="relative h-44 w-full overflow-hidden">
                  <Image
                    src={imageFor(world)}
                    alt=""
                    fill
                    loading="eager"
                    sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                    className="object-cover transition-transform duration-500 group-hover/card:scale-105 motion-reduce:transition-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-card via-card/40 to-transparent" />
                  <span className="absolute top-3 left-3 rounded-full border bg-background/80 px-2.5 py-1 text-xs font-medium backdrop-blur">
                    {dimensionLabel(world.dimension)}
                  </span>
                </div>
                <div className="w-full px-4 pt-1 pb-4">
                  <h3 className="truncate font-medium">{world.name}</h3>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium">
                      {typeLabel(world.world_type)}
                    </span>
                    <span className="truncate font-mono" title={world.seed}>
                      {world.seed || "Unknown seed"}
                    </span>
                  </div>
                </div>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        {selected && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{selected.name}</DialogTitle>
              <DialogDescription>
                Everything the panel knows about this world.
              </DialogDescription>
            </DialogHeader>

            <div className="relative h-40 overflow-hidden rounded-lg border">
              <Image
                src={imageFor(selected)}
                alt=""
                fill
                sizes="(max-width: 640px) 100vw, 32rem"
                className="object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-card via-card/30 to-transparent" />
              <span className="absolute top-3 left-3 rounded-full border bg-background/80 px-2.5 py-1 text-xs font-medium backdrop-blur">
                {dimensionLabel(selected.dimension)}
              </span>
            </div>

            <dl className="text-sm">
              <Detail label="Name" value={selected.name} />
              <Detail
                label="Dimension"
                value={dimensionLabel(selected.dimension)}
              />
              <Detail label="Type" value={typeLabel(selected.world_type)} />
              <Detail label="Seed" value={selected.seed || "Unknown"} />
              <Detail label="Slug" value={selected.slug} />
              <Detail label="Directory" value={selected.directory} />
              <Detail
                label="Created"
                value={new Date(selected.created_at * 1000).toLocaleString()}
              />
              <Detail label="World ID" value={String(selected.id)} />
            </dl>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                Close
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
