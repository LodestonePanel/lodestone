import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";

export interface AdminCrumb {
  label: string;
  href?: string;
}

/** Shared page frame for admin screens: breadcrumb, title, actions, content. */
export function AdminShell({
  crumbs,
  title,
  description,
  actions,
  children,
  wide = false,
}: {
  crumbs: AdminCrumb[];
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={cn("mx-auto w-full px-4 py-8 sm:px-6 sm:py-10", wide ? "max-w-7xl" : "max-w-6xl")}
    >
      <Breadcrumb className="mb-7">
        <BreadcrumbList className="gap-1.5 text-[13px] sm:gap-2">
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/dashboard" />}>Dashboard</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/admin" />}>Admin</BreadcrumbLink>
          </BreadcrumbItem>
          {crumbs.map((crumb) => (
            <Fragment key={crumb.label}>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {crumb.href ? (
                  <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.label}</BreadcrumbLink>
                ) : (
                  <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium tracking-[-0.03em] sm:text-[28px]">{title}</h1>
          {description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>

      <div className="pt-6">{children}</div>
    </div>
  );
}

const adminTabs: { href: string; label: string }[] = [
  { href: "/admin", label: "Services" },
  { href: "/admin/nodes", label: "Nodes" },
];

/** Underline navigation shared by the two top-level admin pages. */
export function AdminNav({ current }: { current: "services" | "nodes" }) {
  return (
    <nav aria-label="Admin sections" className="mb-6 flex gap-6 border-b">
      {adminTabs.map(({ href, label }) => {
        const active = href.endsWith(current) || (current === "services" && href === "/admin");
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 pb-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
