import { PuzzleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { cn } from "@/lib/utils";

/** Remote plugin icon, with a neutral tile when the source has no icon. */
export function PluginIcon({
  src,
  className,
}: {
  src: string | null;
  className?: string;
}) {
  if (!src) {
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/50 text-muted-foreground",
          className,
        )}
      >
        <HugeiconsIcon icon={PuzzleIcon} className="size-4" />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        "relative size-10 shrink-0 overflow-hidden rounded-lg border bg-muted/50",
        className,
      )}
    >
      {/* Icons come from Modrinth/Spigot CDNs, so the default loader is bypassed. */}
      <Image
        src={src}
        alt=""
        width={40}
        height={40}
        unoptimized
        className="size-full object-cover"
      />
    </span>
  );
}
