/* Sign-in and onboarding frame (D77): the same card, logo and quiet midnight glow on both pages. */
import type { ReactNode } from "react";
import { Logo } from "./Logo";

export function AuthFrame({ children, footer, wide }: { children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <main className="nc-auth grid min-h-full place-items-center px-4 py-10">
      <div className={wide ? "w-full max-w-md" : "w-full max-w-sm"}>
        <div className="mb-6 flex justify-center"><Logo size={34} /></div>
        <section className="rounded-[var(--radius-panel)] border border-edge bg-panel p-6 shadow-[0_24px_60px_-32px_rgba(8,12,24,0.65)] sm:p-7">{children}</section>
        {footer}
        <p className="mt-6 text-center text-[11px] text-dim">Demo mode · synthetic data · test inboxes only</p>
      </div>
    </main>
  );
}
