/**
 * NoChase logo 15B (approved 2026-11-24): an orange N and fast-forward arrows on a soft peach tile.
 * The arrows use the text colour, so they are black in light mode and off-white in dark mode.
 */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x=".75" y=".75" width="30.5" height="30.5" rx="9" fill="var(--color-need)" stroke="var(--color-c2)" strokeWidth="1.5" />
      <path d="M8 22V10l7 8V10" fill="none" stroke="var(--color-c4)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 11l5 5-5 5M22 11l5 5-5 5" fill="none" stroke="var(--color-ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={size} />
      <span className="text-[19px] font-bold tracking-tight">No<span className="text-c5">Chase</span></span>
    </span>
  );
}
