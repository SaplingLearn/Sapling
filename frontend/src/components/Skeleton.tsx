"use client";
import React from "react";

// The skeleton primitives. A page's own loading skeleton lives beside the
// page and mirrors its stylesheet (e.g. dashboard/DashboardSkeleton.tsx);
// most are built from SkeletonBlock, sized by the page's CSS module.

type SkeletonProps = {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  circle?: boolean;
  style?: React.CSSProperties;
  className?: string;
};

export function Skeleton({
  width = "100%",
  height = 14,
  radius,
  circle = false,
  style,
  className,
}: SkeletonProps) {
  const r = circle ? "999px" : radius ?? "var(--r-sm)";
  return (
    <div
      className={`skeleton ${className || ""}`.trim()}
      aria-hidden
      style={{
        width,
        height,
        borderRadius: r,
        display: "block",
        ...style,
      }}
    />
  );
}

export function SkeletonText({
  lines = 3,
  lastWidth = "60%",
  gap = 8,
  lineHeight = 12,
}: {
  lines?: number;
  lastWidth?: number | string;
  gap?: number;
  lineHeight?: number;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap }}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          height={lineHeight}
          width={i === lines - 1 ? lastWidth : "100%"}
        />
      ))}
    </div>
  );
}
