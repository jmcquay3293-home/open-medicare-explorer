import type { Metadata } from "next";
import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Open Medicare Explorer", template: "%s | Open Medicare Explorer" },
  description: "New outpatient practices and clinicians from the NPI registry, how practices code Medicare claims, and what Medicare pays for each code.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <header className="border-b bg-card">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="font-semibold">Open Medicare Explorer</Link>
            <nav aria-label="Main" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <Link href="/" className="hover:underline">Dashboard</Link>
              <Link href="/prospects" className="hover:underline">Prospects</Link>
              <Link href="/providers" className="hover:underline">Providers</Link>
              <Link href="/coding" className="hover:underline">Coding patterns</Link>
              <Link href="/calculator" className="hover:underline">Calculator</Link>
              <Link href="/methodology" className="hover:underline">Methodology</Link>
              <a href="https://github.com/jmcquay3293-home/open-medicare-explorer" className="hover:underline">Source code</a>
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t text-xs leading-relaxed text-muted-foreground">
          <div className="mx-auto max-w-5xl space-y-1 px-4 py-6"><Disclaimers /></div>
        </footer>
      </body>
    </html>
  );
}

function Disclaimers() {
  return (
    <>
      <p>For information and research only. This is not medical, coding, billing or legal advice.</p>
      <p>CPT copyright 2025, 2026 American Medical Association (AMA). All rights reserved. CPT® is a registered trademark of the AMA. CPT codes, descriptions and other CPT data are the property of the AMA.</p>
      <p>RVUs, conversion factors and fees come from the Centers for Medicare &amp; Medicaid Services (CMS). They are not part of CPT, and the AMA does not set or recommend them. This site shows Medicare short descriptors only, not CPT long descriptions. It is a personal project, not affiliated with or endorsed by the AMA or CMS.</p>
    </>
  );
}
