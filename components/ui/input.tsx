import * as React from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "h-10 w-full lg:h-9 min-w-0 rounded-md border border-input bg-card px-2.5 text-base outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input data-slot="input" className={cn(fieldClass, className)} {...props} />;
}

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select data-slot="native-select" className={cn(fieldClass, className)} {...props} />;
}
