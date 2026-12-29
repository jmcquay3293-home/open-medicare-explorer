"use client";
import { BookOpen, Building2, Calculator, ChartColumn, Code, LayoutDashboard, Menu, Search, Sprout, UserSearch, X } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ThemePicker } from "@/components/theme";

const NAV = [
  { name: "Prospecting", items: [
    { href: "/", name: "Dashboard", icon: LayoutDashboard },
    { href: "/prospects", name: "New and growing", icon: Sprout },
    { href: "/prospects/established", name: "Established practices", icon: Building2 },
  ] },
  { name: "Medicare data", items: [
    { href: "/coding", name: "Coding patterns", icon: ChartColumn, under: true },
    { href: "/providers", name: "Provider lookup", icon: UserSearch, under: true },
    { href: "/calculator", name: "Fee calculator", icon: Calculator },
  ] },
  { name: "About", items: [
    { href: "/methodology", name: "Methodology", icon: BookOpen },
    { href: "https://github.com/jmcquay3293-home/open-medicare-explorer", name: "Source code", icon: Code },
  ] },
];

function Mark() {
  return <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0"><rect x="2" y="9" width="4" height="9" rx="1" fill="var(--clinician)" /><rect x="8" y="5" width="4" height="13" rx="1" fill="var(--practice)" /><rect x="14" y="2" width="4" height="16" rx="1" fill="currentColor" /></svg>;
}
const Brand = () => <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold"><Mark />Open Medicare Explorer</Link>;

function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="space-y-6">{NAV.map((g) => (
      <div key={g.name}>
        <p className="px-2 pb-1.5 text-xs text-muted-foreground">{g.name}</p>
        <ul className="space-y-0.5">{g.items.map(({ href, name, icon: Icon, ...x }) => {
          const on = path === href || ("under" in x && path.startsWith(`${href}/`));
          return <li key={href}><Link href={href} aria-current={on ? "page" : undefined} className={`flex h-9 items-center gap-2.5 rounded-md px-2 text-sm lg:h-8 ${on ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}><Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{name}</Link></li>;
        })}</ul>
      </div>))}
    </nav>
  );
}

function GlobalSearch() {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, select, textarea, [contenteditable]")) return;
      e.preventDefault();
      box.current?.focus();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <Form action="/providers" role="search" className="relative min-w-0 flex-1 lg:max-w-md">
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
      <input ref={box} name="q" required minLength={2} maxLength={100} autoComplete="off" aria-label="Search providers by NPI or name" aria-keyshortcuts="/" placeholder="NPI, person or organization"
        className="h-9 w-full rounded-md border border-input bg-card pl-8.5 pr-9 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 lg:text-sm" />
      <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border px-1.5 font-sans text-xs text-muted-foreground max-lg:hidden">/</kbd>
    </Form>
  );
}

export function Shell({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null), open = openAt === path; // following a link closes the menu
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpenAt(null); toggle.current?.focus(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#content" className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <aside className="sticky top-0 flex h-dvh flex-col gap-7 overflow-y-auto border-r px-3 py-4 max-lg:hidden">
        <div className="px-2"><Brand /></div><Nav /><div className="mt-auto px-2"><ThemePicker /></div>
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background">
          <div className="flex h-14 items-center gap-3 px-4 lg:px-8">
            <button ref={toggle} type="button" aria-expanded={open} aria-controls="menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpenAt(open ? null : path)} className="-ml-2 grid size-10 shrink-0 place-items-center rounded-md hover:bg-accent lg:hidden">{open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}</button>
            <GlobalSearch />
          </div>
          {open && <div id="menu" className="max-h-[calc(100dvh-3.5rem)] space-y-6 overflow-y-auto border-t p-4 lg:hidden"><div className="px-2"><Brand /></div><Nav /><div className="px-2"><ThemePicker /></div></div>}
        </header>
        <main id="content" className="mx-auto w-full max-w-[84rem] flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
        <footer className="border-t text-xs leading-relaxed text-muted-foreground"><div className="mx-auto max-w-[84rem] space-y-1 px-4 py-6 lg:px-8 [&>p]:max-w-4xl">{footer}</div></footer>
      </div>
    </div>
  );
}
