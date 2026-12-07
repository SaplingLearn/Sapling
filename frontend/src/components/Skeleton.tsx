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

/** The calendar while its dates load: the Agenda's rows (date, title, countdown). */
export function CalendarAgendaSkeleton() {
  return (
    <div className="py-6 px-8 flex flex-col gap-3" data-testid="calendar-skeleton">
      <Skeleton width={160} height={18} />
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="card p-4 flex items-center gap-4">
          <Skeleton width={36} height={36} radius="var(--r-sm)" />
          <div className="flex-1 flex flex-col gap-2">
            <Skeleton width={i % 2 ? "40%" : "55%"} height={14} />
            <Skeleton width="20%" height={10} />
          </div>
          <Skeleton width={72} height={12} />
        </div>
      ))}
    </div>
  );
}

export function SettingsFormSkeleton() {
  return (
    <div className="max-w-150">
      <Skeleton width={120} height={22} className="mb-2" />
      <Skeleton width={260} height={11} className="mb-5.5" />
      <div className="flex gap-4.5 items-center mb-5">
        <Skeleton width={72} height={72} circle />
        <div className="flex flex-col gap-1.5">
          <Skeleton width={120} height={28} radius="var(--r-sm)" />
          <Skeleton width={140} height={11} />
        </div>
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-1.5 pb-4">
          <Skeleton width={100} height={11} />
          <Skeleton width="100%" height={34} radius="var(--r-sm)" />
        </div>
      ))}
    </div>
  );
}

