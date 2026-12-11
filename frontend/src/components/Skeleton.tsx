"use client";
import React from "react";
import { cn } from "@/lib/cn";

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
      className={cn(`skeleton ${className || ""}`.trim(), "block")}
      aria-hidden
      style={{ width, height, borderRadius: r, ...style }}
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
    <div className="flex flex-col" style={{ gap }}>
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

