"use client";
// A section of the course page (board 1's `.hf-lh`): the Tutor's section
// label (`tutor/sectionLabel`, with an optional quiet hint after it) and an action on its right
// (`tutor/SectionAction`), then the section's content. Each section is one item of the page's entrance stagger
// (useMotionPresets' `list`), so the page arrives in order on first show.
import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { SECTION_HINT, SECTION_LABEL } from "../../tutor/sectionLabel";

export function CourseSection({ label, labelId, hint, action, children, testId, className }: {
  label: string;
  labelId: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const m = useMotionPresets();
  return (
    <motion.section variants={m.list.item} aria-labelledby={labelId} data-testid={testId} className={cn("flex min-w-0 flex-col", className)}>
      <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
        <h2 id={labelId} className={SECTION_LABEL}>
          {label}
          {hint && <span className={`ml-2.5 ${SECTION_HINT}`}>{hint}</span>}
        </h2>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

/** A section's empty line. */
export function CourseNote({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-sm leading-normal text-text-muted">{children}</p>;
}
