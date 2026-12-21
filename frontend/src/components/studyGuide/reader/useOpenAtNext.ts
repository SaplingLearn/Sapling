"use client";
import React from "react";

import type { GuideDetail } from "@/lib/studyGuide/types";
import { READER_AT_NEXT, READER_AT_PARAM, editUrlInPlace } from "@/lib/toolHrefs";

import { sectionAnchor } from "./readerModel";

/**
 * `?at=next` (studyGuideReaderHref's `next`: the Study hub's Continue
 * reading, the New study guide dialog's Continue it): once the guide's
 * sections are on the page, scroll to the first one the student has not
 * marked read, and drop the marker so a reload opens at the top. A guide
 * whose outline is still being written waits for it; with every section read
 * (or the first one next) the page stays at the top.
 */
export function useOpenAtNext(guide: GuideDetail | null, enabled: boolean): void {
  const settled = React.useRef(false);
  React.useEffect(() => {
    if (!enabled || settled.current || !guide) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get(READER_AT_PARAM) !== READER_AT_NEXT) {
      settled.current = true;
      return;
    }
    const sections = guide.content.sections;
    if (sections.length === 0) return;
    settled.current = true;
    url.searchParams.delete(READER_AT_PARAM);
    editUrlInPlace(url);
    const at = sections.findIndex(section => !guide.read_sections.includes(section.id));
    if (at <= 0) return;
    document.getElementById(sectionAnchor(sections[at].id))?.scrollIntoView?.({ block: "start" });
  }, [guide, enabled]);
}
