"use client";
// The chat-first Tutor's way in (Chat.dc.html `.x-composerbox.x-homebox`): one
// message box on the page, and the suggestions under it as pills (`.x-pill`).
// The box is the composer's card (chat/ComposerFrames.tsx): it grows with what
// is typed, and its foot holds the "+" (Library files the chat starts with,
// chat/AttachPicker.tsx), the course and the round send.
import React, { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/Menu";
import { Icon } from "../../Icon";
import { COMPOSER_FIELD, ComposerCard, ROUND_QUIET, RoundSend, useAutoGrow } from "@/components/chat/ComposerFrames";
import { AttachButton, AttachedChips, useAttached, type AttachedFile, type AttachSource } from "@/components/chat/AttachPicker";
import {
  ScreenshotButton, ScreenshotThumbs, imageFilesOf, useScreenshots,
} from "@/components/chat/Screenshots";
import { dotColor } from "../tutor/sessions";

/** One course in the box's course menu. `name` is the course's full name when
 *  it has one beside its code. */
export type BoxCourseOption = { id: string; code: string; name: string | null; color: string; current: boolean };
/** The course the box starts in, shown beside Send. With more than one course
 *  it is a menu of them, and choosing one moves the box there. */
export type BoxCourse = { code: string; color: string; options: BoxCourseOption[]; onPick: (courseId: string) => void };

/** Send's height (the round send, 32px). The course chip takes it too, so the
 *  two sit on one line in the box's foot. */
const CONTROL_H = "h-8";
const DOT = "size-2.25 shrink-0 rounded-full bg-(--dot)";

function CoursePicker({ course, testId }: { course: BoxCourse; testId?: string }) {
  const dot = <span aria-hidden className={DOT} style={dotColor(course.color)} />;
  // One course: nothing to switch to, so it is a label, not a control.
  if (course.options.length < 2) {
    return (
      <span data-testid={testId}
        className={cn("inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-bg-panel px-3 text-sm font-medium text-text", CONTROL_H)}>
        {dot}
        {course.code}
      </span>
    );
  }
  const current = course.options.find((o) => o.current)?.id;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button aria-label={`Course: ${course.code}. Change course`} data-testid={testId} size="sm"
          className={cn("group shrink-0 rounded-full px-3 py-0", CONTROL_H)}>
          {dot}
          {course.code}
          <span aria-hidden className="grid text-text-muted transition-transform duration-[var(--dur-fast)] group-data-[state=open]:rotate-180 motion-reduce:transition-none">
            <Icon name="chevron-down" size={10} />
          </span>
        </Button>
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

export function MessageBox({ placeholder, busy, onSend, course, attach, screenshotUser, testId }: {
  placeholder: string;
  busy: boolean;
  /** What was typed, the Library files picked for it, and the screenshots
   *  pasted, dropped or picked: the chat starts with all of them. */
  onSend: (text: string, files: readonly AttachedFile[], imageIds: readonly string[]) => void;
  /** The course menu beside Send (New session's). */
  course?: BoxCourse | null;
  /** The "+": the Library files the first message can carry. */
  attach?: AttachSource | null;
  /** Whose screenshots the first message can carry; unset, it carries none
   *  (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  testId?: string;
}) {
  const [text, setText] = useState("");
  const attached = useAttached();
  const shots = useScreenshots(screenshotUser ?? "");
  const takesShots = !!screenshotUser;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(fieldRef, text);
  const ready = !busy && !!text.trim() && !shots.uploading;
  const send = () => {
    const t = text.trim();
    // A screenshot still uploading has no id yet: Send waits for it.
    if (!t || busy || shots.uploading) return;
    onSend(t, attached.picked, shots.ids);
  };
  return (
    <ComposerCard testId={testId}
      head={(
        <><AttachedChips files={attached.picked} onRemove={attached.remove} />
          <ScreenshotThumbs shots={shots.shots} onRemove={shots.remove} /></>
      )}
      left={(
        <>
          {attach && <AttachButton source={attach} picked={attached.picked} onToggle={attached.toggle} className={ROUND_QUIET} />}
          {takesShots && <ScreenshotButton onPick={shots.add} disabled={busy || shots.full} className={ROUND_QUIET} />}
        </>
      )}
      field={(
        <textarea
          ref={fieldRef} aria-label="Message" rows={2} value={text} placeholder={placeholder} data-testid={testId ? `${testId}-input` : undefined}
          className={cn(COMPOSER_FIELD, "pt-4 text-lg")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          onPaste={takesShots ? (e) => {
            const files = imageFilesOf(e.clipboardData);
            if (!files.length) return;
            e.preventDefault();
            shots.add(files);
          } : undefined}
        />
      )}
      right={(
        <>
          {course && <CoursePicker course={course} testId={testId ? `${testId}-course` : undefined} />}
          {/* aria-disabled, not disabled: Send stays in the tab order while it waits. */}
          <RoundSend ready={ready} ariaDisabled={!ready} onClick={send} testId={testId ? `${testId}-send` : undefined} />
        </>
      )} />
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
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim transition-colors enabled:hover:border-accent-border enabled:hover:text-text disabled:text-ink-400">
          {s.label}
        </button>
      ))}
    </div>
  );
}
