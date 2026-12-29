"use client";
import { useState } from "react";

interface Series { code: string; name: string; values: (number | null)[] }
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25];
const show = (v: number) => (v > 0 && v < 0.001 ? "<0.1%" : `${(v * 100).toFixed(1)}%`);

/** Lines of a code's share by year. A year without a value breaks the line, because it is not a zero. */
export function TrendChart({ years, series }: { years: number[]; series: Series[] }) {
  const [at, setAt] = useState<number | null>(null);
  const peak = Math.max(...series.flatMap((s) => s.values.map((v) => v ?? 0)), 0.01);
  const step = STEPS.find((s) => peak / s <= 5) ?? 0.25, top = Math.min(1, Math.ceil(peak / step - 1e-9) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const x = (i: number) => (years.length === 1 ? 50 : (i / (years.length - 1)) * 100), y = (v: number) => 100 - (v / top) * 100;
  const color = (i: number) => `var(--line-${i + 1})`;
  const path = (v: (number | null)[]) => v.map((n, i) => (n === null ? "" : `${i > 0 && v[i - 1] !== null ? "L" : "M"}${x(i)} ${y(n)}`)).join(" ");
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(years.length - 1, Math.round(((e.clientX - box.left) / box.width) * (years.length - 1)))));
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setAt(null);
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    setAt((n) => Math.max(0, Math.min(years.length - 1, (n ?? (by > 0 ? -1 : years.length)) + by)));
  };
  return (
    <figure className="num mt-4 max-w-3xl">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{series.map((s, i) => (
        <li key={s.code} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: color(i) }} /><span className="font-medium">{s.code}</span><span className="text-muted-foreground max-sm:hidden">{s.name}</span></li>))}</ul>
      <div className="mt-4 pb-6 pl-11 pr-3">
        <div role="group" aria-label={`Share of services by year for ${series.map((s) => s.code).join(", ")}. Use the arrow keys to read each year. The table below has every value.`} tabIndex={0}
          className="relative h-60 touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring" onPointerMove={move} onPointerDown={move} onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
          {ticks.map((t) => <div key={t} aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ top: `${y(t)}%` }}><span className="absolute right-full -translate-y-1/2 pr-2 text-xs text-muted-foreground">{Math.round(t * 100)}%</span></div>)}
          {years.map((n, i) => <span key={n} aria-hidden className="absolute top-full -translate-x-1/2 pt-2 text-xs text-muted-foreground" style={{ left: `${x(i)}%` }}>{n}</span>)}
          {at !== null && <span aria-hidden className="absolute inset-y-0 w-px bg-muted-foreground" style={{ left: `${x(at)}%` }} />}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {series.map((s, i) => <path key={s.code} d={path(s.values)} fill="none" stroke={color(i)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
          {series.map((s, i) => s.values.map((v, k) => v !== null && <span key={`${s.code}${k}`} aria-hidden className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background" style={{ left: `${x(k)}%`, top: `${y(v)}%`, background: color(i) }} />))}
          {at !== null && (
            <div role="status" className={`pointer-events-none absolute top-0 z-20 rounded-md border bg-card px-3 py-2 text-sm shadow-md ${at < years.length / 2 ? "ml-3" : "-translate-x-[calc(100%+0.75rem)]"}`} style={{ left: `${x(at)}%` }}>
              <p className="text-muted-foreground">{years[at]}</p>
              {series.map((s, i) => { const v = s.values[at]; return <p key={s.code} className="flex items-center gap-2 whitespace-nowrap"><span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: color(i) }} /><span className="font-medium">{v === null ? "–" : show(v)}</span><span className="text-muted-foreground">{s.code}</span></p>; })}
            </div>)}
        </div>
      </div>
    </figure>
  );
}
