/* NoChase's shared UI pieces, styled with the approved midnight-blue + gold tokens (D56) in the redesign (D77). */
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "../lib/cn";

type Variant = "primary" | "accent" | "ghost" | "outline";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-panel hover:opacity-90",
  accent: "bg-accent text-on-accent hover:brightness-105",
  ghost: "bg-card2 text-ink hover:bg-line",
  outline: "border border-edge bg-transparent text-ink hover:bg-card",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  ({ className, variant = "primary", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-[background-color,opacity,transform,filter] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100",
        variants[variant],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";

/** One look for every text box, dropdown and text area (D77): same height, corners, border and focus colour. */
export const fieldClass = "w-full min-h-10 rounded-xl border border-field bg-card px-3 py-2 text-[13px] text-ink transition-colors placeholder:text-dim hover:border-muted focus:border-accent2 disabled:opacity-60 disabled:hover:border-field";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(fieldClass, className)}
    {...props}
  />
));
Input.displayName = "Input";

/** A card: thin border, soft corners (D77). */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("rounded-[var(--radius-panel)] border border-edge bg-panel p-4", className)}>{children}</section>;
}

export function PanelTitle({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="mb-3 flex scroll-mt-28 items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
      <span className="flex items-center gap-2"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />{children}</span>
      {aside ? <span className="text-[11px] font-medium text-dim">{aside}</span> : null}
    </h2>
  );
}

/**
 * A labelled field. `need` marks it required (a *, shown only: the control's own `required` tells screen readers) or optional; `error` shows a message under it, with the id
 * `${htmlFor}-err` (point the control's aria-describedby at it).
 */
export function Field({ label, hint, children, htmlFor, need, error }: { label: string; hint?: string; children: ReactNode; htmlFor: string; need?: "required" | "optional"; error?: string | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className={cn("text-xs font-medium text-muted", need === "required" && "after:ml-0.5 after:text-due after:content-['*']")}>
        {label}
        {need === "optional" ? <span className="font-normal text-dim"> (optional)</span> : null}
      </label>
      {children}
      {error ? <p id={`${htmlFor}-err`} className="text-[11.5px] font-semibold text-due">{error}</p> : hint ? <p className="text-[11px] text-dim">{hint}</p> : null}
    </div>
  );
}

/** Status is always text (plus colour), never colour alone (REQ-UI-002). */
export function Pill({ tone = "neutral", children }: { tone?: "neutral" | "accent" | "warn" | "ok"; children: ReactNode }) {
  const tones = {
    neutral: "bg-card2 text-ink",
    accent: "bg-accent text-on-accent",
    warn: "bg-warn/15 text-warn",
    ok: "bg-ok/15 text-ok",
  };
  return <span className={cn("inline-block max-w-full break-words rounded-full px-2.5 py-1 text-[11px] font-semibold", tones[tone])}>{children}</span>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">{children}</p>;
}

/* ---------------- loading, empty and error states (D77) ---------------- */

/** A grey shimmering block in the shape of what is loading. Hidden from screen readers; pair with LoadingNote. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block h-3", className)} />;
}

/** What screen readers hear while skeletons are showing. */
export function LoadingNote({ children = "Loading…" }: { children?: ReactNode }) {
  return <span role="status" className="sr-only">{children}</span>;
}

/** Placeholder rows for a list or table: same height as real rows, so nothing jumps when they arrive. */
export function SkeletonRows({ rows = 4, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <div className="flex flex-col">
      <LoadingNote>{label}</LoadingNote>
      {Array.from({ length: rows }, (_, k) => (
        <div key={k} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-1/4" /></span>
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

/** A figure card while its number loads. */
export function SkeletonFigure() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-2.5 w-20" />
    </div>
  );
}

/** A chart area while its data loads. */
export function SkeletonChart({ height = 140 }: { height?: number }) {
  const bars = [38, 62, 45, 80, 52, 70, 48, 66, 40, 58];
  return (
    <div className="flex items-end gap-1.5" style={{ height }} aria-hidden>
      {bars.map((h, k) => (
        <span key={k} className="flex h-full flex-1 items-end"><span className="skeleton block w-full rounded-md" style={{ height: `${h}%` }} /></span>
      ))}
    </div>
  );
}

/** A whole page while its file or its first answer loads: a heading card, then two cards of rows. */
export function PageSkeleton({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex flex-col gap-2.5">
      <LoadingNote>{label}</LoadingNote>
      <Panel>
        <div className="flex items-start justify-between gap-3"><span className="flex flex-1 flex-col gap-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-3 w-56 max-w-full" /></span><Skeleton className="h-6 w-24 rounded-full" /></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><Skeleton className="h-14 rounded-xl" /><Skeleton className="h-14 rounded-xl" /></div>
      </Panel>
      <div className="grid gap-2.5 lg:grid-cols-2">
        {[0, 1].map((k) => (
          <Panel key={k}>
            <Skeleton className="mb-4 h-3 w-28" />
            <div className="flex flex-col gap-3">{[0, 1, 2, 3].map((r) => <span key={r} className="flex justify-between gap-6"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-3 w-20" /></span>)}</div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

/** A form while its saved values load. */
export function FormSkeleton({ label = "Loading…", fields = 6 }: { label?: string; fields?: number }) {
  return (
    <Panel>
      <LoadingNote>{label}</LoadingNote>
      <Skeleton className="mb-5 h-4 w-36" />
      <div className="grid gap-4 sm:grid-cols-2">{Array.from({ length: fields }, (_, k) => <span key={k} className="flex flex-col gap-2"><Skeleton className="h-2.5 w-24" /><Skeleton className="h-10 rounded-xl" /></span>)}</div>
    </Panel>
  );
}

/** Before the account is known: the top bar and a page, both as skeletons. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-full flex-col">
      <div aria-hidden className="flex h-16 items-center gap-3 bg-side px-5"><span className="h-8 w-8 rounded-lg bg-side-on" /><span className="h-3 w-24 rounded bg-side-on" /><span className="ml-auto h-9 w-9 rounded-full bg-side-on" /></div>
      <main className="mx-auto w-full max-w-[1480px] p-3 sm:p-5"><PageSkeleton label="Loading your account…" /></main>
    </div>
  );
}

/** Nothing to show yet: say what goes here and what to do. */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 py-8 text-center">
      {icon ? <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-card text-dim">{icon}</span> : null}
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      {children ? <p className="max-w-sm text-[12px] text-muted">{children}</p> : null}
      {action}
    </div>
  );
}

/** Something failed to load: say so plainly, with a way to try again. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">
      <span>{message}</span>
      {onRetry ? <button type="button" onClick={onRetry} className="font-semibold underline">Try again</button> : null}
    </div>
  );
}

/**
 * True while the window matches a media query (e.g. "(min-width: 1280px)"), so a page renders either its cards or its
 * table, never both (no duplicate ids or links). Without matchMedia (tests) it answers `fallback`.
 */
export function useMedia(query: string, fallback = true): boolean {
  const get = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : fallback);
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const change = () => setOn(mq.matches);
    change();
    if (mq.addEventListener) mq.addEventListener("change", change); else mq.addListener(change);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", change); else mq.removeListener(change); };
  }, [query]);
  return on;
}
