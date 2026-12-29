import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { businessSearch, personSearch, type Business, type Person } from "@/lib/lookup";

function Out({ href, label, about, className }: { href: string; label: string; about: string; className?: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${about} (opens in a new tab)`} className={cn("inline-flex w-fit items-center gap-1 whitespace-nowrap text-muted-foreground underline hover:text-foreground", className)}>{label}<ExternalLink aria-hidden className="size-3" /></a>;
}
/** A web search for a practice's own site. */
export const FindBusiness = ({ className, ...b }: Business & { className?: string }) => <Out href={businessSearch(b)} label="Google" about={b.dba || b.name} className={className} />;
/** A web search for a person's LinkedIn profile. */
export const FindPerson = ({ className, ...p }: Person & { className?: string }) => <Out href={personSearch(p)} label="LinkedIn" about={p.name} className={className} />;
