"use client";
import React from "react";
import s from "../Admin.module.css";

/** Admin → Analytics' daily-count sparkline (moved out of Admin.tsx). */

/** The sparkline's drawing box (viewBox units; the SVG stretches to the
 *  card's width and --admin-spark-h), its inset, and its marks. */
const SPARK = { w: 600, h: 80, pad: 4, stroke: 2, dot: 2 } as const;

export function Sparkline({ points, accent }: { points: { date: string; count: number }[]; accent?: boolean }) {
  if (points.length === 0) return <div className={s.note}>No data.</div>;
  const { w, h, pad } = SPARK;
  const max = Math.max(1, ...points.map(p => p.count));
  const stepX = (w - pad * 2) / Math.max(1, points.length - 1);
  const path = points.map((p, i) => {
    const x = pad + i * stepX;
    const y = h - pad - (p.count / max) * (h - pad * 2);
    return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  const stroke = accent ? "var(--accent)" : "var(--text-dim)";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={s.spark}>
      <path d={path} fill="none" stroke={stroke} strokeWidth={SPARK.stroke} />
      {points.map((p, i) => (
        <circle key={p.date} cx={pad + i * stepX} cy={h - pad - (p.count / max) * (h - pad * 2)} r={SPARK.dot} fill={stroke}>
          <title>{`${p.date}: ${p.count}`}</title>
        </circle>
      ))}
    </svg>
  );
}
