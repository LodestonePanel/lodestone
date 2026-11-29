"use client";

import {
  CircleIcon,
  Loader2Icon,
  ShieldBanIcon,
  ShieldCheckIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/files";
import type { Gamemode, Player, PlayersResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

const gamemodes: Gamemode[] = [
  "survival",
  "creative",
  "adventure",
  "spectator",
];

function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
      {children}
    </span>
  );
}

function PlayerCard({
  player,
  onSelect,
}: {
  player: Player;
  onSelect: (player: Player) => void;
}) {
  const initial = player.name[0]?.toUpperCase() ?? "?";
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={`View ${player.name}`}
      onClick={() => onSelect(player)}
      className="flex h-auto w-full items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-3 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <span className="relative grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--granite-clay)] font-mono text-sm font-bold text-[#2a1a12]">
        {initial}
        <CircleIcon
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-3 fill-background",
            player.online ? "text-emerald-500" : "text-muted-foreground/40",
          )}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{player.name}</span>
        <span className="mt-1 flex flex-wrap gap-1">
          {player.op && <Flag>OP</Flag>}
          {player.banned && <Flag>Banned</Flag>}
          {player.whitelisted && <Flag>Whitelisted</Flag>}
          {!player.op && !player.banned && !player.whitelisted && (
            <span className="text-xs text-muted-foreground">Player</span>
          )}
        </span>
      </span>
    </Button>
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

/** Player directory and moderation actions for a Minecraft service. */
export function Players({
  serverId,
  serverName,
  canCommand,
  initial,
}: {
  serverId: number;
  serverName: string;
  canCommand: boolean;
  initial: PlayersResponse;
}) {
  const [data, setData] = useState(initial);
  const [selected, setSelected] = useState<Player | null>(null);
  const [gamemode, setGamemode] = useState<Gamemode>("survival");
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/v1/servers/${serverId}/players`);
      if (response.ok) setData((await response.json()) as PlayersResponse);
    } catch {
      // Keep the last known list; the next action reload will retry.
    }
  }, [serverId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function act(path: string, body?: unknown) {
    setPending(true);
    try {
      const response = await fetch(
        `/v1/servers/${serverId}/players/${encodeURIComponent(selected?.name ?? "")}/${path}`,
        {
          method: "POST",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      if (!response.ok) {
        throw new Error(await errorMessage(response, "The command failed."));
      }
      toast.success(
        path === "gamemode" ? "Gamemode updated" : `${path} ${selected?.name}`,
      );
      await refresh();
      setSelected(null);
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "The command failed.",
      );
    } finally {
      setPending(false);
    }
  }

  const current = selected
    ? ([...data.online, ...data.known].find(
        (player) => player.name === selected.name,
      ) ?? selected)
    : null;

  return (
    <section aria-labelledby="players-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="players-heading"
            className="text-lg font-medium tracking-[-0.02em]"
          >
            Players
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Everyone who has played on {serverName}, and who is connected now.
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium">
          <CircleIcon className="size-2 fill-emerald-500 text-emerald-500" />
          {data.online.length} online
        </span>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <UsersIcon className="size-4 text-emerald-500" />
            Online now
          </h3>
          {data.online.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              Nobody is connected right now.
            </p>
          ) : (
            <div className="mt-3 grid gap-3">
              {data.online.map((player) => (
                <PlayerCard
                  key={player.name}
                  player={player}
                  onSelect={setSelected}
                />
              ))}
            </div>
          )}
        </div>

        <div>
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <UserRoundIcon className="size-4 text-muted-foreground" />
            Offline players
          </h3>
          {data.known.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No players have joined yet.
            </p>
          ) : (
            <div className="mt-3 grid max-h-[32rem] gap-3 overflow-auto pr-1">
              {data.known.map((player) => (
                <PlayerCard
                  key={player.name}
                  player={player}
                  onSelect={setSelected}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <Dialog
        open={current !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        {current && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{current.name}</DialogTitle>
              <DialogDescription>
                Player record on {serverName}.
              </DialogDescription>
            </DialogHeader>

            <dl className="text-sm">
              <Detail label="Name" value={current.name} />
              <Detail label="UUID" value={current.uuid || "Unknown"} />
              <Detail
                label="Status"
                value={current.online ? "Online" : "Offline"}
              />
              <Detail label="Operator" value={current.op ? "Yes" : "No"} />
              <Detail label="Banned" value={current.banned ? "Yes" : "No"} />
              <Detail
                label="Whitelisted"
                value={current.whitelisted ? "Yes" : "No"}
              />
              <Detail
                label="Last seen"
                value={
                  current.last_seen
                    ? new Date(current.last_seen * 1000).toLocaleString()
                    : "Unknown"
                }
              />
            </dl>

            <div className="grid gap-3 border-t pt-3">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Actions
              </p>
              {!canCommand && (
                <p className="text-xs text-muted-foreground">
                  You need console permission to manage players.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canCommand || pending}
                  onClick={() => void act(current.op ? "deop" : "op")}
                >
                  <ShieldCheckIcon data-icon="inline-start" />
                  {current.op ? "De-OP" : "OP"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={current.banned ? "outline" : "destructive"}
                  disabled={!canCommand || pending}
                  onClick={() => void act(current.banned ? "unban" : "ban")}
                >
                  <ShieldBanIcon data-icon="inline-start" />
                  {current.banned ? "Unban" : "Ban"}
                </Button>
                {current.online && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={!canCommand || pending}
                    onClick={() => void act("kick")}
                  >
                    Kick
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  items={gamemodes.map((mode) => ({
                    value: mode,
                    label: mode,
                  }))}
                  value={gamemode}
                  onValueChange={(value) =>
                    value && setGamemode(value as Gamemode)
                  }
                  disabled={!canCommand || pending}
                >
                  <SelectTrigger className="w-36" aria-label="Gamemode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {gamemodes.map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {mode[0]?.toUpperCase()}
                        {mode.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canCommand || pending}
                  onClick={() => void act("gamemode", { gamemode })}
                >
                  {pending && <Loader2Icon className="animate-spin" />}
                  Set gamemode
                </Button>
              </div>
            </div>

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
