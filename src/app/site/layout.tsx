import type { Metadata } from "next"
import { Archivo } from "next/font/google"

// Archivo has a width axis: condensed for headlines (scoreboard, kit lettering), normal for reading.
const archivo = Archivo({
  variable: "--font-site",
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
})

export const metadata: Metadata = {
  title: { absolute: "Starko: commercial operations for sports clubs" },
  description:
    "Contracts become deliverables, partners use their own hub for artwork and tickets, and when a match moves, everything tied to it moves too.",
}

export default function SiteLayout({ children }: LayoutProps<"/site">) {
  return (
    <div
      className={`${archivo.variable} site min-h-screen bg-[var(--paper)] text-[var(--ink)] [font-family:var(--font-site),system-ui,sans-serif]`}
      style={
        {
          "--ink": "#17212B",
          "--ink-soft": "#4A5662",
          "--paper": "#EEF1F0",
          "--line": "#CFD8D5",
          "--teal": "#2E6B73",
          "--teal-dark": "#24565D",
          "--amber": "#F3D98A",
          "--amber-ink": "#7A5600",
        } as React.CSSProperties
      }
    >
      {children}
    </div>
  )
}
