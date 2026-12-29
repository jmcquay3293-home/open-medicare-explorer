import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { Shell } from "@/components/shell";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Open Medicare Explorer", template: "%s | Open Medicare Explorer" },
  description: "New outpatient practices and clinicians from the NPI registry, how practices code Medicare claims, and what Medicare pays for each code.",
};

/** Runs before the first paint, so a saved theme never flashes. */
const THEME = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        <Shell footer={<Disclaimers />}>{children}</Shell>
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
