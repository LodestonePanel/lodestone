import { cn } from "@/lib/utils";

/** Consistent server thumbnail used in the sidebar and identity card. */
export function ServerAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg bg-muted font-mono text-sm font-semibold text-muted-foreground ring-1 ring-foreground/5",
        className,
      )}
    >
      {name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}
