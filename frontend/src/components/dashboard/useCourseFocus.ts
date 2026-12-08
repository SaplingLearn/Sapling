"use client";

import React from "react";

/** The "My courses" key and the graph, wired together: hovering a course row
 *  fades the other courses; hovering a concept lights its course's row;
 *  clicking a row zooms the graph to that course, clicking it again zooms
 *  back out. */
export function useCourseFocus() {
  const [keyHoverCourse, setKeyHoverCourse] = React.useState<string | null>(null);
  const [graphHoverCourse, setGraphHoverCourse] = React.useState<string | null>(null);
  const [zoomRequest, setZoomRequest] = React.useState<{ courseId: string | null; seq: number } | null>(null);
  const zoomedCourse = zoomRequest?.courseId ?? null;
  const zoomToCourse = (courseId: string) =>
    setZoomRequest((r) => ({ courseId: r?.courseId === courseId ? null : courseId, seq: (r?.seq ?? 0) + 1 }));
  /** Zoom to a course without toggling (a `?course=` link, not a click). */
  const focusCourse = React.useCallback(
    (courseId: string) => setZoomRequest((r) => ({ courseId, seq: (r?.seq ?? 0) + 1 })),
    [],
  );
  return {
    keyHoverCourse, setKeyHoverCourse, graphHoverCourse, setGraphHoverCourse,
    zoomRequest, zoomedCourse, zoomToCourse, focusCourse,
  };
}

export type CourseFocus = ReturnType<typeof useCourseFocus>;
