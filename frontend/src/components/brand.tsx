import Image from "next/image";
import Link from "next/link";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Image
        src="/lodestone.png"
        alt=""
        width={32}
        height={32}
        priority
        className="size-8 shrink-0 select-none transition-transform duration-200 group-hover:-rotate-6 motion-reduce:transition-none"
      />
      <span
        className="text-[0.95rem] font-semibold tracking-[-0.045em]"
        translate="no"
      >
        Lodestone
      </span>
    </Link>
  );
}
