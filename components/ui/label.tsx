import * as React from "react";
import { cn } from "@/lib/utils";

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label data-slot="label" className={cn("block text-[0.8125rem] font-medium text-muted-foreground", className)} {...props} />;
}
