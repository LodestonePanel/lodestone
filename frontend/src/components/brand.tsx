import { BoxIcon } from "lucide-react";
import Link from "next/link";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5 rounded-md font-semibold tracking-[-0.03em] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="grid size-7 place-items-center rounded-md bg-foreground text-background">
        <BoxIcon className="size-4" />
      </span>
      Granite
    </Link>
  );
}
