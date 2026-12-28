import * as React from "react";
import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div data-slot="table-container" className="w-full overflow-x-auto">
      <table className={cn("w-full text-sm", className)} {...props} />
    </div>
  );
}
export const TableRow = ({ className, ...p }: React.ComponentProps<"tr">) => <tr className={cn("border-b last:border-0", className)} {...p} />;
export const TableHead = ({ className, ...p }: React.ComponentProps<"th">) => <th className={cn("py-2 pr-4 text-left font-medium text-muted-foreground", className)} {...p} />;
export const TableCell = ({ className, ...p }: React.ComponentProps<"td">) => <td className={cn("py-2.5 pr-4 align-top", className)} {...p} />;
