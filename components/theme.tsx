"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

const THEMES = [{ id: "system", name: "Match my device", icon: Monitor }, { id: "light", name: "Light", icon: Sun }, { id: "dark", name: "Dark", icon: Moon }] as const;

const listen = (tell: () => void) => { window.addEventListener("theme", tell); return () => window.removeEventListener("theme", tell); };
const pick = (id: string) => {
  if (id === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = id;
  try { if (id === "system") localStorage.removeItem("theme"); else localStorage.setItem("theme", id); } catch { /* private mode: the choice lasts until reload */ }
  window.dispatchEvent(new Event("theme"));
};

export function ThemePicker() {
  const on = useSyncExternalStore(listen, () => document.documentElement.dataset.theme ?? "system", () => "system");
  return (
    <div role="group" aria-label="Color theme" className="inline-flex rounded-md border p-0.5">{THEMES.map(({ id, name, icon: Icon }) => (
      <button key={id} type="button" aria-label={name} title={name} aria-pressed={on === id} onClick={() => pick(id)} className={`grid size-8 place-items-center rounded lg:size-6 ${on === id ? "bg-accent" : "text-muted-foreground hover:text-foreground"}`}><Icon aria-hidden className="size-4 lg:size-3.5" strokeWidth={1.75} /></button>))}
    </div>
  );
}
