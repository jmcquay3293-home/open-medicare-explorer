"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Where the page is heading. A second filter changed before the first has loaded builds on it instead of undoing it. */
let heading: { from: string; to: URLSearchParams } | null = null;

/** A filter that applies as soon as it changes, and keeps every other choice in the address. */
export function FilterSelect({ name, label, value, children }: { name: string; label: string; value: string; children: React.ReactNode }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [busy, start] = useTransition(), [next, setNext] = useState(value);
  const change = (v: string) => {
    const from = params.toString(), q = new URLSearchParams(heading?.from === from ? heading.to : params);
    q.set(name, v);
    q.delete("page");
    heading = { from, to: q };
    setNext(v);
    start(() => router.push(`${path}?${q}`, { scroll: false }));
  };
  return (
    <div className="min-w-0 space-y-1"><Label htmlFor={name}>{label}</Label>
      <NativeSelect id={name} value={busy ? next : value} aria-busy={busy} onChange={(e) => change(e.target.value)}>{children}</NativeSelect></div>
  );
}
