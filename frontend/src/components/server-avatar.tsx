import { cn } from "@/lib/utils";

const sizes = {
  md: "size-10 rounded-lg text-sm",
  lg: "size-12 rounded-xl text-base",
};

/** A few stable tones so servers are easy to tell apart at a glance. */
const tones = [
  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "bg-rose-500/10 text-rose-700 dark:text-rose-300",
];

/** A server's initial in a colored tile. */
export function ServerAvatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  const tone = tones[initial.charCodeAt(0) % tones.length];

  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border font-semibold",
        sizes[size],
        tone,
        className,
      )}
    >
      {initial}
    </span>
  );
}
