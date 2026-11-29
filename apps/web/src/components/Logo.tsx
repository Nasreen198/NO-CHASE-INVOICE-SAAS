/**
 * NoChase logo 15B (approved 2026-11-24): an N and fast-forward arrows on a rounded tile.
 * Colours follow set F (D56, 2026-11-28): midnight-blue tile, gold N, light arrows; the same shape as before.
 * `onDark` is for the midnight-blue sidebar (light word mark); otherwise the word mark uses the text colour.
 */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x=".75" y=".75" width="30.5" height="30.5" rx="9" fill="#14213d" stroke="#f2a900" strokeWidth="1.5" />
      <path d="M8 22V10l7 8V10" fill="none" stroke="#f2a900" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 11l5 5-5 5M22 11l5 5-5 5" fill="none" stroke="#f1f4f9" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ size = 30, onDark = false, markOnly = false }: { size?: number; onDark?: boolean; markOnly?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={size} />
      {markOnly ? <span className="sr-only">NoChase</span> : (
        <span className={onDark ? "text-[19px] font-bold tracking-tight text-side-ink" : "text-[19px] font-bold tracking-tight"}>
          No<span className={onDark ? "text-side-gold" : "text-accent2"}>Chase</span>
        </span>
      )}
    </span>
  );
}
