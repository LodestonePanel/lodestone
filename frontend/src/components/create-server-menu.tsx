"use client";

import {
  BlocksIcon,
  ContainerIcon,
  FileCodeIcon,
  PlusIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useState } from "react";
import {
  type CreateMode,
  CreateServerDialog,
} from "@/components/create-server-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { User, UserSummary } from "@/lib/types";

const options: Array<{
  mode: CreateMode;
  label: string;
  hint: string;
  icon: IconSvgElement;
}> = [
  {
    mode: "docker",
    label: "Docker image",
    hint: "Run any container image",
    icon: ContainerIcon,
  },
  {
    mode: "minecraft",
    label: "Minecraft server",
    hint: "Vanilla, Paper, Fabric and more",
    icon: BlocksIcon,
  },
  {
    mode: "blank",
    label: "Blank",
    hint: "Start with an empty compose.yaml",
    icon: FileCodeIcon,
  },
];

export function CreateServerMenu({
  currentUser,
  users,
}: {
  currentUser: User;
  users: UserSummary[];
}) {
  const [mode, setMode] = useState<CreateMode | null>(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button />}>
          <HugeiconsIcon icon={PlusIcon} data-icon="inline-start" />
          Create server
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 p-1.5">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2 py-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              What are you creating?
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {options.map(({ mode: option, label, hint, icon: Icon }) => (
            <DropdownMenuItem
              key={option}
              onClick={() => setMode(option)}
              className="min-h-12 gap-3 rounded-lg px-2 py-2"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground">
                <HugeiconsIcon icon={Icon} className="size-4" />
              </span>
              <span className="flex flex-col">
                <span className="font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateServerDialog
        mode={mode ?? "minecraft"}
        open={mode !== null}
        onOpenChange={(open) => {
          if (!open) setMode(null);
        }}
        currentUser={currentUser}
        users={users}
      />
    </>
  );
}
