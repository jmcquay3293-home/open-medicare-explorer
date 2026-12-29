export function Boxes({ legend, name, options, on }: { legend: string; name: string; options: readonly { id: string; name: string }[]; on: string[] }) {
  return (
    <fieldset><legend className="text-[0.8125rem] font-medium text-muted-foreground">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{options.map((o) => (
        <label key={o.id} className="flex h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-[0.8125rem] text-muted-foreground hover:bg-accent has-checked:border-input has-checked:bg-accent has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring lg:h-8">
          <input type="checkbox" name={name} value={o.id} defaultChecked={on.includes(o.id)} className="size-3.5 accent-primary outline-none" />{o.name}</label>))}</div>
    </fieldset>
  );
}
