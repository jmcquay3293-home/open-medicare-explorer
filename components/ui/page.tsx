import Link from "next/link";
import * as React from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, children, actions }: { title: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0"><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{children && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{children}</p>}</div>
      {actions}
    </div>
  );
}
export const Panel = ({ className, ...p }: React.ComponentProps<"section">) => <section className={cn("rounded-lg border bg-card", className)} {...p} />;

export const linkButton = "inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium whitespace-nowrap hover:bg-accent";

export function Pager({ page, last, href }: { page: number; last: number; href: (page: number) => string }) {
  if (last < 2) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
      {page > 1 && <Link className={linkButton} prefetch={false} href={href(page - 1)}>Previous</Link>}
      <span className="num text-muted-foreground">Page {page.toLocaleString("en-US")} of {last.toLocaleString("en-US")}</span>
      {page < last && <Link className={linkButton} prefetch={false} href={href(page + 1)}>Next</Link>}
    </nav>
  );
}

/** Type 2 NPIs are practices, Type 1 NPIs are people. The color never stands alone. */
export const NpiType = ({ type }: { type: 1 | 2 }) => (
  <span className="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden className={type === 2 ? "size-2 rounded-xs bg-practice" : "size-2 rounded-full bg-clinician"} />Type {type}</span>
);
