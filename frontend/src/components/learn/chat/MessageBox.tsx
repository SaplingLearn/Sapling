"use client";
// The chat-first Tutor's way in (Chat.dc.html `.x-composerbox.x-homebox`): one
// message box on the page, and the suggestions under it as pills (`.x-pill`).
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/Menu";
import { Icon } from "../../Icon";
import { dotColor } from "../tutor/sessions";
import { BOX, BOX_SEND, BOX_TEXT } from "../tutor/pageTransition";

/** One course in the box's course menu. `name` is the course's full name when
 *  it has one beside its code. */
export type BoxCourseOption = { id: string; code: string; name: string | null; color: string; current: boolean };
/** The course the box starts in, shown beside Send. With more than one course
 *  it is a menu of them, and choosing one moves the box there. */
export type BoxCourse = { code: string; color: string; options: BoxCourseOption[]; onPick: (courseId: string) => void };

/** Send's height: a 14px icon in `.btn--sm`'s 5px padding and 1px border. The
 *  course chip takes it too, so the two sit on one line in the box's bottom row. */
const CONTROL_H = "h-6.5";
const DOT = "size-2.25 shrink-0 rounded-full bg-(--dot)";

function CoursePicker({ course, testId }: { course: BoxCourse; testId?: string }) {
  const dot = <span aria-hidden className={DOT} style={dotColor(course.color)} />;
  // One course: nothing to switch to, so it is a label, not a control.
  if (course.options.length < 2) {
    return (
      <span data-testid={testId}
        className={cn("inline-flex shrink-0 items-center gap-2 rounded-sm border border-border bg-bg-panel px-2.5 text-sm font-medium text-text", CONTROL_H)}>
        {dot}
        {course.code}
      </span>
    );
  }
  const current = course.options.find((o) => o.current)?.id;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" aria-label={`Course: ${course.code}. Change course`} data-testid={testId}
          className={cn("btn btn--sm group shrink-0 py-0", CONTROL_H)}>
          {dot}
          {course.code}
          <span aria-hidden className="grid text-text-muted transition-transform duration-[var(--dur-fast)] group-data-[state=open]:rotate-180 motion-reduce:transition-none">
            <Icon name="chevron-down" size={10} />
          </span>
        </button>
      </MenuTrigger>
      <MenuContent label="Course" align="end" width="w-72">
        <MenuRadioGroup value={current} onValueChange={(id) => { if (id !== current) course.onPick(id); }}>
          {course.options.map((o) => (
            <MenuRadioItem key={o.id} value={o.id} check={<Icon name="check" size={14} />}
              data-testid={testId ? `${testId}-${o.id}` : undefined}>
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span aria-hidden className={DOT} style={dotColor(o.color)} />
                <span className="shrink-0">{o.code}</span>
                {o.name && <span className="min-w-0 truncate text-md font-normal text-text-muted">{o.name}</span>}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

export function MessageBox({ placeholder, busy, onSend, course, testId }: {
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
  /** The course menu beside Send (New session's). */
  course?: BoxCourse | null;
  testId?: string;
}) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
  };
  return (
    <div className={cn("flex items-end gap-2.5 rounded-lg border border-border bg-bg-panel px-4 py-3.5 shadow-sm transition-colors focus-within:border-accent", BOX)} data-testid={testId}>
      <textarea
        aria-label="Message" rows={2} value={text} placeholder={placeholder} data-testid={testId ? `${testId}-input` : undefined}
        className={cn("max-h-40 min-h-13 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 font-sans text-lg leading-normal text-text outline-none", BOX_TEXT)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
      />
      {course && <CoursePicker course={course} testId={testId ? `${testId}-course` : undefined} />}
      <button type="button" aria-label="Send" className={cn("btn btn--primary btn--sm shrink-0", CONTROL_H, BOX_SEND)} aria-disabled={busy || !text.trim()} onClick={send} data-testid={testId ? `${testId}-send` : undefined}>
        <Icon name="send" size={14} />
      </button>
    </div>
  );
}

export function Suggestions({ items, disabled, center = false }: {
  items: { id: string; label: string; go: () => void }[];
  disabled?: boolean;
  center?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", center && "justify-center")} data-testid="chat-suggestions">
      {items.map((s) => (
        <button key={s.id} type="button" disabled={disabled} onClick={s.go} data-testid={`chat-suggest-${s.id}`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim transition-colors hover:border-accent-border hover:text-text disabled:opacity-50">
          {s.label}
        </button>
      ))}
    </div>
  );
}
