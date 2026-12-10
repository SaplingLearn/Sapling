// The one way the app writes a dollar amount (admin cost panels, AI plans).

/** Dollars: cents from $1 up, three significant digits below so a sub-cent
 *  cost stays readable ("$0.0123", "$0.148"), never fewer than two decimals
 *  ("$0.50", not "$0.5"), and a floor below $0.0001. Zero is "$0"; no value
 *  is "—". */
export function fmtUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v === 0) return "$0";
  if (Math.abs(v) < 0.0001) return v > 0 ? "<$0.0001" : ">-$0.0001";
  if (Math.abs(v) >= 1) return `$${v.toFixed(2)}`;
  const sig = String(Number(v.toPrecision(3)));
  return `$${(sig.split(".")[1]?.length ?? 0) < 2 ? v.toFixed(2) : sig}`;
}
