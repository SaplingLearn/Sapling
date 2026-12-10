import { SERIES_COLORS } from "@/lib/chartSeries";
import type { ChartBlock, ChartMarker } from "@/lib/studyGuide/types";

import s from "./blocks.module.css";
import { CHART, chartScale, linePath, shownIn, tickLabels, ticks, type ChartScale, type ChartView } from "./chartModel";

/** One colour per series, in order. Defined in `lib/chartSeries` now, and
 *  re-exported here so this file's existing importers are unchanged: the
 *  quiz's data questions draw series too, and two lists would drift. */
export { SERIES_COLORS };

const { left, right, top, bottom } = CHART;

/** Grid lines and the two axes. The numbers are left off an illustrative chart. */
function Axes({ block, scale }: { block: ChartBlock; scale: ChartScale }) {
  const numbered = !block.illustrative;
  const ys = ticks(scale.yDomain, 5);
  const yLabels = tickLabels(ys);
  const xs = ticks(scale.xDomain, 3);
  const xLabels = tickLabels(xs);
  return (
    <>
      {ys.slice(1).map((value, i) => (
        <g key={value}>
          <line x1={left} x2={right} y1={scale.y(value)} y2={scale.y(value)} className={s.chartGrid} />
          {numbered && (
            <text x={left - 8} y={scale.y(value) + 4} textAnchor="end" className={s.chartTick}>
              {yLabels[i + 1]}
            </text>
          )}
        </g>
      ))}
      {numbered &&
        xs.map((value, i) => (
          <text key={value} x={scale.x(value)} y={bottom + 18} textAnchor="middle" className={s.chartTick}>
            {xLabels[i]}
          </text>
        ))}
      <line x1={left} x2={right} y1={bottom} y2={bottom} className={s.chartAxis} />
      <line x1={left} x2={left} y1={bottom} y2={top} className={s.chartAxis} />
      <text x={right} y={bottom + 36} textAnchor="end" className={s.chartAxisLabel}>
        {block.x_label}
      </text>
      {/* From the drawing's left edge, over the margin above the plot. Ending
          it at the axis put any label past ~9 characters off the left edge,
          and a label may run to 32. */}
      <text x={8} y={top - 6} textAnchor="start" className={s.chartAxisLabel}>
        {block.y_label}
      </text>
    </>
  );
}

/** A labelled point, with dashed guides down to both axes. */
function Marker({ marker, scale }: { marker: ChartMarker; scale: ChartScale }) {
  const x = scale.x(marker.x);
  const y = scale.y(marker.y);
  const after = marker.state === "after";
  return (
    <g className={after ? s.chartEnter : undefined}>
      <line x1={left} x2={x} y1={y} y2={y} className={s.chartGuide} />
      <line x1={x} x2={x} y1={y} y2={bottom} className={s.chartGuide} />
      <circle cx={x} cy={y} r={7} className={after ? s.chartDotAfter : s.chartDot} />
      <text x={left + 8} y={y - 6} className={s.chartMarkLabel}>
        {marker.y_label}
      </text>
      <text x={x + 6} y={bottom - 8} className={s.chartMarkLabel}>
        {marker.x_label}
      </text>
    </g>
  );
}

/** The chart itself. `alt` is its accessible name: the drawing has no other. */
export function ChartSvg({ block, view }: { block: ChartBlock; view: ChartView }) {
  const scale = chartScale(block);
  return (
    <svg role="img" aria-label={block.alt} viewBox={`0 0 ${CHART.width} ${CHART.height}`} className={s.chart}>
      <Axes block={block} scale={scale} />
      {block.series.map(
        (series, i) =>
          shownIn(series.state, view) && (
            <path
              key={i}
              d={linePath(series.points, scale)}
              stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
              className={series.state === "after" ? `${s.chartLine} ${s.chartLineAfter} ${s.chartEnter}` : s.chartLine}
            />
          ),
      )}
      {block.markers.map((marker, i) => shownIn(marker.state, view) && <Marker key={i} marker={marker} scale={scale} />)}
    </svg>
  );
}
