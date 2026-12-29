"use client";
import { useState } from "react";

export interface Week { from: string; to: string; total: number; parts: [string, number][] }

/** One bar a week. Hover, tap or use the arrow keys to read a week. */
export function WeekBars({ weeks, label, color }: { weeks: Week[]; label: string; color: string }) {
  const [at, setAt] = useState<number | null>(null);
  const peak = Math.max(...weeks.map((w) => w.total), 1), scale = 10 ** Math.floor(Math.log10(peak));
  const step = Math.max(1, [0.5, 1, 2, 2.5, 5].map((m) => m * scale).find((s) => peak / s <= 3 && Number.isInteger(s)) ?? scale), top = Math.ceil(peak / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const n = weeks.length, w = at === null ? null : weeks[at];
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - box.left) / box.width) * n))));
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setAt(null);
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(n - 1, (i ?? (by > 0 ? -1 : n)) + by)));
  };
  return (
    <div className="num pb-6 pl-10 pr-1 pt-2">
      <div role="group" tabIndex={0} aria-label={`${label}, ${weeks[0].from} to ${weeks[n - 1].to}. ${weeks.map((x) => `${x.to}: ${x.total}`).join(", ")}. Use the arrow keys for details.`}
        className="relative h-36 touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring" onPointerMove={move} onPointerDown={move} onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {ticks.map((t) => <div key={t} aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ bottom: `${(t / top) * 100}%` }}><span className="absolute right-full -translate-y-1/2 pr-2 text-xs text-muted-foreground">{t.toLocaleString("en-US")}</span></div>)}
        <div aria-hidden className="absolute inset-0 flex items-end">{weeks.map((x, i) => (
          <div key={x.to} className="flex h-full flex-1 items-end justify-center px-px"><div className="w-full max-w-6 rounded-t-xs transition-opacity" style={{ height: `${(x.total / top) * 100}%`, background: color, opacity: at === null || at === i ? 1 : 0.45 }} /></div>))}</div>
        {weeks.map((x, i) => (i === 0 || i === n - 1 || i === Math.floor(n / 2)) && <span key={x.to} aria-hidden className={`absolute top-full whitespace-nowrap pt-2 text-xs text-muted-foreground ${i === 0 ? "" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: i === 0 ? 0 : i === n - 1 ? "100%" : `${((i + 0.5) / n) * 100}%` }}>{x.to}</span>)}
        {w && at !== null && (
          <div role="status" className={`pointer-events-none absolute top-0 z-20 rounded-md border bg-card px-3 py-2 text-xs shadow-md ${at < n / 2 ? "ml-2" : "-translate-x-[calc(100%+0.5rem)]"}`} style={{ left: `${((at + (at < n / 2 ? 1 : 0)) / n) * 100}%` }}>
            <p className="whitespace-nowrap text-muted-foreground">{w.from} to {w.to}</p>
            {w.parts.map(([name, v]) => <p key={name} className="flex justify-between gap-4 whitespace-nowrap"><span>{name}</span><span className="font-medium">{v.toLocaleString("en-US")}</span></p>)}
          </div>)}
      </div>
    </div>
  );
}
