import React from "react";
import type { DayPointValue } from "@/lib/daySeries";
import t from "./adminTable.module.css";
import s from "../AdminAnalytics.module.css";

/** "View data" table twin for the day-series charts (#122 a11y): the chart
 * tooltip is pointer-hover only, so every plotted day/value pair also needs a
 * keyboard/screen-reader path. Rows follow the first non-empty series' dates
 * (callers zero-fill every series over the same range, so domains align);
 * a column with no value for a date renders an em dash. Used under every
 * DayLineChart: Admin → Analytics and the AI usage dialog. */
export function DaySeriesTable({ label, columns }: {
  label: string;
  columns: { label: string; points: DayPointValue[]; format?: (v: number) => string }[];
}) {
  const dates = columns.find((c) => c.points.length)?.points.map((p) => p.date) ?? [];
  if (dates.length === 0) return null;
  const byDate = columns.map((c) => new Map(c.points.map((p) => [p.date, p.value])));
  return (
    <details className={s.details}>
      <summary className={s.summary}>View data: {label}</summary>
      <div className={t.scrollX}>
        <table className={`${t.table} ${t.minDaySeries} ${s.detailsTable}`}>
          <thead>
            <tr>
              <th className={t.th}>Date</th>
              {columns.map((c) => (
                <th key={c.label} className={`${t.th} ${t.num}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => (
              <tr key={date}>
                <td className={t.td}>{date}</td>
                {columns.map((c, i) => {
                  const value = byDate[i].get(date);
                  return (
                    <td key={c.label} className={`${t.td} ${t.num}`}>
                      {value == null ? "—" : (c.format ?? String)(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
