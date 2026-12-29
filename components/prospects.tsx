export function Boxes({ legend, name, options, on }: { legend: string; name: string; options: readonly { id: string; name: string }[]; on: string[] }) {
  return (
    <fieldset><legend className="text-[0.8125rem] font-medium text-muted-foreground">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{options.map((o) => (
        <label key={o.id} className="flex h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-[0.8125rem] text-muted-foreground hover:bg-accent has-checked:border-input has-checked:bg-accent has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring lg:h-8">
          <input type="checkbox" name={name} value={o.id} defaultChecked={on.includes(o.id)} className="size-3.5 accent-primary outline-none" />{o.name}</label>))}</div>
    </fieldset>
  );
}

/** The checkboxes, folded away behind a line that says what is ticked, so results start on the first screen. */
export function MoreFilters({ picked, children }: { picked: string; children: React.ReactNode }) {
  return (
    <details className="group text-sm"><summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"><span className="font-medium underline decoration-input underline-offset-4"><span className="group-open:hidden">Change</span><span className="hidden group-open:inline">Hide</span> specialties and types</span> <span className="text-muted-foreground">{picked}</span></summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}
export const names = (options: readonly { id: string; name: string }[], on: string[]) =>
  on.length === 0 ? "None" : on.length === options.length ? "All" : options.filter((o) => on.includes(o.id)).map((o) => o.name).join(", ");
