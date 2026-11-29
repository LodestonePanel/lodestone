import Image from "next/image";
import { cn } from "@/lib/utils";

const sizes = {
  md: "size-10 rounded-lg text-sm",
  lg: "size-12 rounded-xl text-base",
};

const imageSizes = { md: 28, lg: 36 };

/** A server's initial in an amber tile, or the Lodestone logo. */
export function ServerAvatar({
  name,
  icon = "letter",
  size = "md",
  src,
  className,
}: {
  name: string;
  icon?: "letter" | "logo";
  size?: keyof typeof sizes;
  /** URL of an uploaded profile picture, which takes precedence over `icon`. */
  src?: string;
  className?: string;
}) {
  if (src) {
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden border border-amber-500/20 bg-amber-500/10",
          sizes[size],
          className,
        )}
      >
        <Image
          src={src}
          alt=""
          width={imageSizes[size]}
          height={imageSizes[size]}
          unoptimized
          className="size-full object-cover"
        />
      </span>
    );
  }

  if (icon === "logo") {
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center border border-amber-500/20 bg-amber-500/10",
          sizes[size],
          className,
        )}
      >
        <Image
          src="/lodestone.png"
          alt=""
          width={imageSizes[size]}
          height={imageSizes[size]}
          style={{ width: imageSizes[size], height: imageSizes[size] }}
        />
      </span>
    );
  }

  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border border-amber-500/20 bg-amber-500/15 font-semibold text-amber-700 dark:text-amber-300",
        sizes[size],
        className,
      )}
    >
      {initial}
    </span>
  );
}
