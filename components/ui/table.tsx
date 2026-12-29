import * as React from "react";
import { cn } from "@/lib/utils";

/** The first column stays put while the rest scrolls, so a row never loses its name on a phone. */
const PINNED = "[&_tr>:first-child]:sticky [&_tr>:first-child]:left-0 [&_tr>:first-child]:z-10 [&_tr>:first-child]:bg-card [&_thead_tr>:first-child]:bg-muted max-sm:[&_tr>:first-child]:max-w-40 max-sm:[&_tr>:first-child]:min-w-24";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  const margin = className?.split(" ").filter((c) => /^mt-/.test(c)).join(" ");
  return (
    <div data-slot="table-container" className={cn("w-full overflow-x-auto rounded-lg border bg-card [&_thead]:bg-muted", PINNED, margin)}>
      <table className={cn("w-full text-[0.8125rem]/5", className, "mt-0")} {...props} />
    </div>
  );
}
export const TableRow = ({ className, ...p }: React.ComponentProps<"tr">) => <tr className={cn("border-b last:border-0 [thead_&]:last:border-b", className)} {...p} />;
export const TableHead = ({ className, ...p }: React.ComponentProps<"th">) => <th className={cn("px-3 py-2 text-left align-bottom font-medium text-muted-foreground first:pl-4 last:pr-4", className)} {...p} />;
export const TableCell = ({ className, ...p }: React.ComponentProps<"td">) => <td className={cn("px-3 py-2 align-top first:pl-4 last:pr-4", className)} {...p} />;
