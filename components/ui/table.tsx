import * as React from "react";
import { cn } from "@/lib/utils";

/** The first column stays put while the rest scrolls, so a row never loses its name on a phone. */
const PINNED = "[&_tr>:first-child]:sticky [&_tr>:first-child]:left-0 [&_tr>:first-child]:z-10 [&_tr>:first-child]:bg-background max-sm:[&_tr>:first-child]:max-w-40 max-sm:[&_tr>:first-child]:min-w-24";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div data-slot="table-container" className={cn("w-full overflow-x-auto", PINNED)}>
      <table className={cn("w-full text-sm", className)} {...props} />
    </div>
  );
}
export const TableRow = ({ className, ...p }: React.ComponentProps<"tr">) => <tr className={cn("border-b last:border-0", className)} {...p} />;
export const TableHead = ({ className, ...p }: React.ComponentProps<"th">) => <th className={cn("py-2 pr-4 text-left font-medium text-muted-foreground", className)} {...p} />;
export const TableCell = ({ className, ...p }: React.ComponentProps<"td">) => <td className={cn("py-2.5 pr-4 align-top", className)} {...p} />;
