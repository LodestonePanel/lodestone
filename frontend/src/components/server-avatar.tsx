import { cn } from "@/lib/utils";

const sizes = {
  md: "size-10 rounded-lg text-sm",
  lg: "size-12 rounded-xl text-base",
};

/** A server's initial in a neutral tile. */
export function ServerAvatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border bg-muted font-semibold text-muted-foreground",
        sizes[size],
        className,
      )}
    >
      {Array.from(name.trim())[0]?.toUpperCase()}
    </span>
  );
}
