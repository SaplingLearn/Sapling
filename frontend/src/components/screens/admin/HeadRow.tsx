import React from "react";
import s from "../Admin.module.css";

/** The admin console's table head cells (Users, Roles, Audit, Feedback). */
export function HeadRow({ cols }: { cols: string[] }) {
  return (
    <thead>
      <tr className={s.theadRow}>
        {cols.map(h => <th key={h} className={s.th}>{h}</th>)}
      </tr>
    </thead>
  );
}
