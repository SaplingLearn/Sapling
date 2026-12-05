"use client";

/**
 * The chart a `data` question is about (Phase 3 step 6; spec §4.5).
 *
 * **Drawn from data, never an image.** The payload carries series and
 * categories; this draws SVG from them. An image would be unreadable to a
 * screen reader, unreadable at any other size, and — since a model would
 * have had to produce it — unverifiable.
 *
 * **Every chart carries a text description.** A bar chart a student cannot
 * see is a question they cannot answer, and "chart" as the alt text is the
 * same as nothing. The description lists what is plotted and the actual
 * values, because the values ARE the question: §4.5 asks students to read
 * the data, and a sighted student reads them off the bars.
 */

import React from "react";

import { asArray, asRecord } from "./contract";

export interface Series {
  name: string;
  values: number[];
}

export interface ChartSpec {
  kind: "bar" | "line" | "table" | "scatter";
  title?: string;
  series: Series[];
  categories: string[];
  units?: string;
}

const KINDS = ["bar", "line", "table", "scatter"] as const;

export function parseChart(value: unknown): ChartSpec | null {
  const record = asRecord(value);
  const kind = String(record.kind ?? "");
  if (!KINDS.includes(kind as ChartSpec["kind"])) return null;
  const series = asArray(record.series)
    .map((s) => {
      const row = asRecord(s);
      return {
        name: String(row.name ?? ""),
        values: asArray(row.values).map((v) => Number(v)).filter((v) => Number.isFinite(v)),
      };
    })
    .filter((s) => s.values.length > 0);
  if (series.length === 0) return null;
  return {
    kind: kind as ChartSpec["kind"],
    title: record.title ? String(record.title) : undefined,
    series,
    categories: asArray(record.categories).map((c) => String(c ?? "")),
    units: record.units ? String(record.units) : undefined,
  };
}

/**
 * The chart in words.
 *
 * Read by screen readers INSTEAD of the drawing, so it has to carry the
 * same information a sighted student gets: what kind of chart, what is on
 * it, and every value. A summary ("sales rise over time") would answer part
 * of the question for them.
 */
export function describeChart(chart: ChartSpec): string {
  const unit = chart.units ? ` ${chart.units}` : "";
  const rows = chart.series.map((s) => {
    const points = s.values
      .map((v, i) => `${chart.categories[i] ?? `point ${i + 1}`}: ${v}${unit}`)
      .join(", ");
    return chart.series.length > 1 ? `${s.name} — ${points}` : points;
  });
  const head = `${chart.kind === "table" ? "Table" : `${chart.kind} chart`}${
    chart.title ? `: ${chart.title}` : ""
  }`;
  return `${head}. ${rows.join(". ")}.`;
}

function maxValue(chart: ChartSpec): number {
  const all = chart.series.flatMap((s) => s.values);
  return Math.max(1, ...all);
}

function BarChart({ chart }: { chart: ChartSpec }) {
  const max = maxValue(chart);
  const values = chart.series[0]?.values ?? [];
  return (
    <div className="flex h-36 items-end gap-2" data-testid="quiz-v2-chart-bar">
      {values.map((value, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <span
            className="w-full rounded-t-xs bg-accent"
            // Runtime: the bar's height is the datum.
            style={{ height: `${(value / max) * 100}%` }}
          />
          <span className="text-2xs text-text-muted">{chart.categories[i] ?? i + 1}</span>
        </div>
      ))}
    </div>
  );
}

function LineChart({ chart }: { chart: ChartSpec }) {
  const max = maxValue(chart);
  const scatter = chart.kind === "scatter";
  return (
    <svg viewBox="0 0 100 60" className="h-36 w-full" data-testid="quiz-v2-chart-line">
      <path d="M4 56 L98 56 M4 56 L4 2" className="stroke-border" fill="none" strokeWidth="0.8" />
      {chart.series.map((s, si) => {
        const points = s.values.map((v, i) => {
          const x = 4 + (i / Math.max(1, s.values.length - 1)) * 92;
          const y = 56 - (v / max) * 52;
          return [x, y] as const;
        });
        return scatter ? (
          <g key={si}>
            {points.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="1.6" className="fill-accent" />
            ))}
          </g>
        ) : (
          <polyline
            key={si}
            points={points.map(([x, y]) => `${x},${y}`).join(" ")}
            className="stroke-accent"
            fill="none"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

function TableChart({ chart }: { chart: ChartSpec }) {
  return (
    <table className="w-full border-collapse text-md" data-testid="quiz-v2-chart-table">
      <caption className="sr-only">{chart.title ?? "Data"}</caption>
      <thead>
        <tr>
          <th scope="col" className="border-b border-border p-1 text-left text-text-muted" />
          {chart.categories.map((c, i) => (
            <th key={i} scope="col" className="border-b border-border p-1 text-left text-text-muted">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {chart.series.map((s, si) => (
          <tr key={si}>
            <th scope="row" className="border-b border-border p-1 text-left font-normal text-text">
              {s.name}
            </th>
            {s.values.map((v, i) => (
              <td key={i} className="border-b border-border p-1 text-text">
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Chart({ chart }: { chart: ChartSpec }) {
  const description = describeChart(chart);
  return (
    <figure className="flex flex-col gap-2" data-testid="quiz-v2-chart">
      {chart.title && <figcaption className="text-md font-medium text-text">{chart.title}</figcaption>}
      {chart.kind === "table" ? (
        // A table is already readable: it needs no parallel description,
        // and giving it one would have a screen reader say everything twice.
        <TableChart chart={chart} />
      ) : (
        <>
          <div role="img" aria-label={description}>
            {chart.kind === "bar" ? <BarChart chart={chart} /> : <LineChart chart={chart} />}
          </div>
          {/* Visible to nobody, but present for any reader that prefers the
              text to the labelled image. */}
          <p className="sr-only" data-testid="quiz-v2-chart-description">
            {description}
          </p>
        </>
      )}
    </figure>
  );
}
