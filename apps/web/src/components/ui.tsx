/* Small shadcn/ui-style primitives styled with the approved NoChase tokens. */
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "../lib/cn";

type Variant = "primary" | "accent" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-[#111] hover:bg-white",
  accent: "bg-accent text-on-accent hover:bg-accent2",
  ghost: "bg-card2 text-ink hover:bg-line",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  ({ className, variant = "primary", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "w-full rounded-lg border border-line bg-card px-3 py-2 text-[13px] text-ink placeholder:text-dim focus:border-accent2 focus:outline-none disabled:opacity-60",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("rounded-[var(--radius-panel)] bg-panel p-4", className)}>{children}</section>;
}

export function PanelTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <h3 className="mb-2.5 flex items-center justify-between text-xs font-medium text-muted">
      <span>{children}</span>
      {aside ? <span className="text-[11px] text-dim">{aside}</span> : null}
    </h3>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
      {hint ? <p className="text-[11px] text-dim">{hint}</p> : null}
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
  return <span className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold", tones[tone])}>{children}</span>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">{children}</p>;
}
