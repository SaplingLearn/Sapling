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

import { SERIES_COLORS } from "@/lib/chartSeries";

import { cn } from "@/lib/cn";

import { asArray, asRecord } from "./contract";
import { QUIET_BOX } from "./shared";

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

/**
 * A grouped bar chart (`Quiz Simulation.dc.html`, the `data` frame).
 *
 * Grouped, not single-series: a `data` question routinely compares two
 * treatments across the same stages, and drawing only `series[0]` drops
 * the comparison the question is about.
 */
function BarChart({ chart }: { chart: ChartSpec }) {
  const max = maxValue(chart);
  return (
    <>
      {/*
       * The plot area, with a baseline under it. A bar chart with no axis
       * is a row of coloured blocks: the baseline is what says the bars
       * are measured from zero, and it is the first thing a student's eye
       * uses to compare two of them.
       */}
      <div
        // One equal column per category, so the labels under the baseline
        // line up with their groups at any width.
        className="grid h-44 auto-cols-fr grid-flow-col gap-2 border-b border-text-dim px-2"
        data-testid="quiz-v2-chart-bar"
      >
        {chart.categories.map((_, i) => (
          <div key={i} className="flex min-w-0 justify-center gap-1.5" data-testid="quiz-v2-chart-group">
            {chart.series.map((series, si) => (
              <Bar
                key={si}
                value={series.values[i] ?? 0}
                max={max}
                colour={SERIES_COLORS[si % SERIES_COLORS.length]}
              />
            ))}
          </div>
        ))}
      </div>
      {/*
       * The category labels, BELOW the baseline rather than inside the
       * plot. Inside, they ate the height the bars were measured against
       * and sat under bars they did not line up with.
       */}
      <div aria-hidden="true" className="grid auto-cols-fr grid-flow-col gap-2 px-2">
        {chart.categories.map((category, i) => (
          <span key={i} className="min-w-0 text-center text-sm font-medium break-words text-text-dim">
            {category}
          </span>
        ))}
      </div>
    </>
  );
}

/**
 * One bar, with its value written above it.
 *
 * The number is printed because §4.5 asks a student to READ the data, and
 * reading a value off an unlabelled bar is a guess at a pixel height — a
 * second, accidental question on top of the one being asked.
 */
function Bar({ value, max, colour }: { value: number; max: number; colour: string }) {
  const height = `${(value / max) * 100}%`;
  return (
    // `pt-6`: room over the track for the tallest bar's number.
    <span className="flex max-w-8 min-w-0 flex-1 flex-col items-center pt-6">
      {/*
       * The track the bar is measured against, and the reason it is here:
       * a percentage height resolves against the PARENT'S height, and the
       * parent has to have one. The bars used to sit straight in a row
       * under `items-end`, which sizes a column to its content rather than
       * stretching it — so the percentage had nothing to resolve against,
       * every bar came out 0px, and the question was a caption, two labels
       * and 144px of nothing. The data WAS the question.
       */}
      <span className="relative w-full flex-1">
        <span
          // ON the bar, not at the top of the plot: the number used to head
          // the column, so a short bar's value floated a hundred pixels
          // over it, level with every other bar's.
          className="absolute inset-x-0 flex justify-center pb-1 text-sm font-bold whitespace-nowrap text-text-dim"
          // Runtime: where the bar ends is the datum.
          style={{ bottom: height }}
          data-testid="quiz-v2-chart-value"
        >
          {value}
        </span>
        <span
          className="absolute inset-x-0 bottom-0 rounded-t-xs"
          // Runtime: the bar's height is the datum, and its colour is its
          // series' — both are data, neither can be a class.
          style={{ height, background: colour }}
          data-testid="quiz-v2-chart-fill"
        />
      </span>
    </span>
  );
}

/** Which colour is which series (§4.5). Only drawn when there is more than
 *  one, because a legend for a single series names a colour that carries
 *  no information. */
function Legend({ chart }: { chart: ChartSpec }) {
  if (chart.series.length < 2) return null;
  return (
    <ul className="flex flex-wrap items-center gap-4" data-testid="quiz-v2-chart-legend">
      {chart.series.map((series, i) => (
        <li key={i} className="flex items-center gap-1.5 text-md text-text-dim">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-xs"
            // Runtime: the swatch IS the series' colour.
            style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }}
          />
          {series.name}
        </li>
      ))}
    </ul>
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
    <figure
      // The quiet box every piece of reading material sits in: the chart is
      // the question's SUBJECT, and a drawing loose in the card reads as
      // decoration rather than the thing being asked about.
      className={cn(QUIET_BOX, "m-0 flex flex-col gap-2")}
      data-testid="quiz-v2-chart"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {chart.title && <figcaption className="text-base font-medium text-text">{chart.title}</figcaption>}
        {chart.kind !== "table" && <Legend chart={chart} />}
      </div>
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
