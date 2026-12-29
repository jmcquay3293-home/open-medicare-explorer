import Link from "next/link";

export function Boxes({ legend, name, options, on }: { legend: string; name: string; options: readonly { id: string; name: string }[]; on: string[] }) {
  return (
    <fieldset><legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{options.map((o) => (
        <label key={o.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={o.id} defaultChecked={on.includes(o.id)} className="size-4 accent-primary" />{o.name}</label>))}</div>
    </fieldset>
  );
}

export function ProspectTabs({ on }: { on: "new" | "established" }) {
  const tab = (id: typeof on, href: string, label: string) => (
    <Link href={href} aria-current={on === id ? "page" : undefined} className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${on === id ? "border-primary!" : "border-transparent! text-muted-foreground hover:text-foreground"}`}>{label}</Link>
  );
  return <nav aria-label="Prospect lists" className="flex gap-6 border-b">{tab("new", "/prospects", "New and growing")}{tab("established", "/prospects/established", "Established")}</nav>;
}
