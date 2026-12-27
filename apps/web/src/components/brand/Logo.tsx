import { cn } from "@/lib/utils";

/**
 * The brand in the interface is the wordmark alone (owner's decision of 2026-12-22): „mojgrad" in ink and „.ba" in
 * the brand colour, as text, so it is also the link's accessible name. The tree-and-home mark (ADR 025,
 * `mark-path.ts`) lives on only as the app icon and the favicon, which apps/web/scripts/generate-icons.mjs renders
 * (docs/DESIGN_SYSTEM.md §1.1, §1.5).
 */
export function Wordmark({ className, inverse = false }: { className?: string; inverse?: boolean }) {
  return (
    <span
      className={cn(
        "font-display text-[1.25rem] leading-none font-extrabold tracking-[-0.035em]",
        inverse ? "text-white" : "text-ink-900",
        className,
      )}
    >
      mojgrad<span className={inverse ? "text-brand-200" : "text-brand-600"}>.ba</span>
    </span>
  );
}

/** The wordmark where the brand stands: the sidebar, the headers, the auth pages and the footer. */
export function Logo({ className, inverse = false, compact = false }: { className?: string; inverse?: boolean; compact?: boolean }) {
  return <Wordmark inverse={inverse} className={cn(compact && "text-[1.0625rem]", className)} />;
}
