/**
 * Small SVG charts for the dashboard (design v7, approved 2026-11-24). No chart library.
 * Every chart has its numbers as text next to it, so nothing depends on colour or hover alone.
 */
import { useId, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";

/** Arc path for a donut slice, angles in turns (0..1). */
function arc(r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => [Math.cos(2 * Math.PI * a - Math.PI / 2) * r, Math.sin(2 * Math.PI * a - Math.PI / 2) * r];
  const big = a1 - a0 > 0.5 ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${big} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${big} 0 ${x3} ${y3}Z`;
}

export interface Slice { key: string; label: string; value: number; color: string }

/**
 * Donut of counts with a legend. Hovering (or focusing a legend row) shows a tooltip with the count and share, and the
 * centre shows that group; clicking a slice or a row selects it (to show its details). The legend carries every number.
 */
export function Donut({ slices, label, selected, onSelect, unit = "" }: { slices: Slice[]; label: string; selected?: string | null; onSelect?: (key: string) => void; unit?: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const hot = hover ?? selected ?? null;
  const total = slices.reduce((s, x) => s + x.value, 0);
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  let a = 0;
  const arcs = slices.filter((s) => s.value > 0).map((s) => {
    const a0 = a, a1 = a + s.value / total; a = a1;
    const mid = (a0 + a1) / 2;
    return { s, a0, a1, tipX: Math.cos(2 * Math.PI * mid - Math.PI / 2) * 0.8, tipY: Math.sin(2 * Math.PI * mid - Math.PI / 2) * 0.8 };
  });
  const tip = hover ? arcs.find((x) => x.s.key === hover) : undefined;
  const focus = hot ? slices.find((s) => s.key === hot) : undefined;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0">
        <svg width="148" height="148" viewBox="-1 -1 2 2" role="img" aria-label={`${label}: ${slices.map((s) => `${s.label} ${s.value}`).join(", ")}`}>
          {total === 0 ? <circle r=".8" fill="none" stroke="var(--color-track)" strokeWidth=".36" /> : null}
          {arcs.map(({ s, a0, a1 }) => {
            const d = a1 - a0 >= 0.9999 ? arc(0.64, 0.98, 0, 0.49999) + arc(0.64, 0.98, 0.5, 0.99999) : arc(0.64, 0.98, a0 + 0.005, a1 - 0.005);
            return <path key={s.key} d={d} fill={s.color} opacity={hot && hot !== s.key ? 0.35 : 1} className={cn("transition-opacity duration-150", onSelect && "cursor-pointer")}
              onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} onClick={() => onSelect?.(s.key)} />;
          })}
          <text y={focus ? ".04" : ".1"} textAnchor="middle" fontSize=".34" fontWeight="700" fill="var(--color-ink)" className="num">{focus ? focus.value : total}</text>
          <text y={focus ? ".3" : ".34"} textAnchor="middle" fontSize=".13" fill="var(--color-muted)">{focus ? `${pct(focus.value)}%` : unit}</text>
        </svg>
        {tip ? (
          <div role="tooltip" className="pointer-events-none absolute z-10 w-max max-w-[180px] -translate-x-1/2 -translate-y-[calc(100%+6px)] rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] text-panel shadow-lg"
            style={{ left: `${((tip.tipX + 1) / 2) * 100}%`, top: `${((tip.tipY + 1) / 2) * 100}%` }}>
            <b>{tip.s.label}</b><br />{tip.s.value}{unit ? ` ${unit}` : ""} · {pct(tip.s.value)}% of {total}
          </div>
        ) : null}
      </div>
      <ul className="flex min-w-[160px] flex-1 flex-col gap-0.5 text-[12px]">
        {slices.map((s) => (
          <li key={s.key}>
            <button type="button" aria-pressed={selected === s.key} disabled={!onSelect}
              onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s.key)} onBlur={() => setHover(null)} onClick={() => onSelect?.(s.key)}
              className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors", hot === s.key ? "bg-card2" : "hover:bg-card")}>
              <i className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span className="num text-[11px] text-dim">{pct(s.value)}%</span>
              <b className="num w-7 text-right">{s.value}</b>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface Ring { key: string; label: string; share: number; color: string; right: ReactNode }

/** Concentric rings: each ring's arc is its share of the whole. The amounts are in the legend. */
export function Rings({ rings, center, label }: { rings: Ring[]; center: string; label: string }) {
  const [hot, setHot] = useState<string | null>(null);
  const size = 200, c = size / 2;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="shrink-0">
        {rings.map((r, i) => {
          const rad = 92 - i * 15, len = 2 * Math.PI * rad;
          return (
            <g key={r.key} opacity={hot && hot !== r.key ? 0.35 : 1} onMouseEnter={() => setHot(r.key)} onMouseLeave={() => setHot(null)}>
              <circle cx={c} cy={c} r={rad} fill="none" stroke="var(--color-track)" strokeWidth="10" />
              {r.share > 0 ? (
                <circle cx={c} cy={c} r={rad} fill="none" stroke={r.color} strokeWidth="10" strokeLinecap="round"
                  strokeDasharray={`${Math.max(r.share * len, 2)} ${len}`} transform={`rotate(-90 ${c} ${c})`} />
              ) : null}
            </g>
          );
        })}
        <text x={c} y={c + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--color-ink)">{center}</text>
      </svg>
      <ul className="flex min-w-[220px] flex-1 flex-col gap-1 text-[12px]">
        {rings.map((r) => (
          <li key={r.key} onMouseEnter={() => setHot(r.key)} onMouseLeave={() => setHot(null)}
            className={`grid grid-cols-[10px_1fr_auto] items-center gap-2.5 rounded-md px-1.5 py-1 ${hot === r.key ? "bg-card2" : ""}`}>
            <i className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
            <span>{r.label}</span><b className="tabular-nums">{r.right}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small line for a KPI card (decoration; the number beside it carries the meaning). */
export function Spark({ values, color, fill, small }: { values: number[]; color: string; fill?: string; small?: boolean }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), w = small ? 64 : 80, h = small ? 26 : 34;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - (v / max) * (h - 8)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="hidden shrink-0 sm:block">
      {fill ? <path d={`${d}L${w} ${h}L0 ${h}Z`} fill={fill} /> : null}
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

/** Small progress ring for a share (0..1). */
export function ShareRing({ share }: { share: number }) {
  const r = 15, len = 2 * Math.PI * r;
  return (
    <svg width="40" height="40" viewBox="0 0 36 36" aria-hidden className="shrink-0">
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-track)" strokeWidth="5" />
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-c3)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${Math.max(share * len, 0.01)} ${len}`} transform="rotate(-90 18 18)" />
    </svg>
  );
}

export interface WavePoint { label: string; value: number; tip: ReactNode }

/**
 * "Money coming in": each day's payments smoothed into a wave (Gaussian blur over the days, then a
 * Catmull-Rom curve). Dots on the base line mark the days money actually arrived. Moving along the
 * chart shows a line and the exact figures for that day.
 */
export function Wave({ points, label }: { points: WavePoint[]; label: string }) {
  const gid = `wave${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const W = 1100, H = 190, x0 = 46, x1 = 1090, top = 22, base = 156;
  const sigma = Math.max(1.2, n / 22);
  const smooth = points.map((_, i) => points.reduce((s, p, j) => s + p.value * Math.exp(-((i - j) ** 2) / (2 * sigma * sigma)), 0));
  const max = Math.max(...smooth, 1e-9);
  const X = (i: number) => x0 + (n > 1 ? (i / (n - 1)) * (x1 - x0) : 0);
  const Y = (v: number) => base - (v / max) * (base - top);
  const P = smooth.map((v, i) => [X(i), Y(v)] as const);
  let d = P.length ? `M${P[0]![0]} ${P[0]![1]}` : "";
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] ?? P[i]!, p1 = P[i]!, p2 = P[i + 1]!, p3 = P[i + 2] ?? p2;
    d += `C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6},${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6},${p2[0]} ${p2[1]}`;
  }
  const ticks = n > 1 ? 6 : 0;
  const move = (clientX: number, box: DOMRect) => {
    const x = ((clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((x - x0) / (x1 - x0)) * (n - 1)))));
  };
  const hp = hover !== null ? points[hover] : null;
  return (
    <div className="relative">
      <span aria-hidden className="absolute left-0 top-[14px] text-[10.5px] text-dim">More</span>
      <span aria-hidden className="absolute left-0 top-[138px] text-[10.5px] text-dim">Less</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[190px] w-full cursor-crosshair touch-none" role="img" aria-label={label}
        onMouseMove={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())}
        onTouchMove={(e) => e.touches[0] && move(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-teal)" stopOpacity=".32" />
            <stop offset="1" stopColor="var(--color-teal)" stopOpacity=".03" />
          </linearGradient>
        </defs>
        {[top, (top + base) / 2, base].map((y) => <line key={y} x1={x0} x2={x1} y1={y} y2={y} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />)}
        {d ? <path d={`${d}L${x1} ${base}L${x0} ${base}Z`} fill={`url(#${gid})`} /> : null}
        {d ? <path d={d} fill="none" stroke="var(--color-teal)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /> : null}
        {points.map((p, i) => (p.value > 0 ? <circle key={i} cx={X(i)} cy={base} r="3.5" fill="var(--color-teal)" /> : null))}
        {hover !== null ? (
          <>
            <line x1={X(hover)} x2={X(hover)} y1={top - 6} y2={base} stroke="var(--color-ink)" strokeOpacity=".35" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <circle cx={X(hover)} cy={P[hover]![1]} r="5" fill="var(--color-panel)" stroke="var(--color-teal)" strokeWidth="2.5" />
          </>
        ) : null}
      </svg>
      {/* dates under the chart, as text so they stay readable on a phone: fewer of them when it's narrow */}
      <div aria-hidden className="relative -mt-5 h-4 text-[10.5px] text-dim">
        {Array.from({ length: ticks + 1 }, (_, k) => {
          const i = Math.round((k * (n - 1)) / ticks);
          return (
            <span key={k} className={cn("num absolute whitespace-nowrap", k % 2 === 1 && "max-sm:hidden")}
              style={{ left: `${(X(i) / W) * 100}%`, transform: k === 0 ? "none" : k === ticks ? "translateX(-100%)" : "translateX(-50%)" }}>{points[i]?.label}</span>
          );
        })}
      </div>
      {hp ? (
        <div className="pointer-events-none absolute top-1 z-10 max-w-[240px] rounded-lg bg-ink px-2.5 py-1.5 text-[12px] text-panel shadow"
          style={{ left: `${(X(hover!) / W) * 100}%`, transform: `translateX(${X(hover!) > W * 0.7 ? "-105%" : "8px"})` }}>
          {hp.tip}
        </div>
      ) : null}
    </div>
  );
}
