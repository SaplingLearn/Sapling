import React from "react";
import type { AnalyticsQuery } from "@/lib/useAdminAnalytics";
import { StatValueSkeleton } from "./AdminPageSkeletons";
import t from "./adminTable.module.css";

/** An admin headline figure: a micro label over the value. Lay several out in
 *  an `adminTable.module.css` `.stats` row. With `query`, the value is a
 *  skeleton block until that query's first read lands. Admin → Analytics and
 *  the AI usage dialog. */
export function Stat({ label, value, query }: {
  label: string;
  value: React.ReactNode;
  query?: Pick<AnalyticsQuery<unknown>, "data" | "error">;
}) {
  return (
    <div>
      <div className="label-micro">{label}</div>
      <div className={t.statValue}>{query && !query.data && !query.error ? <StatValueSkeleton /> : value}</div>
    </div>
  );
}
