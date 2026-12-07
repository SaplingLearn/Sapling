"use client";

import React, { useCallback, useState } from "react";
import { submitFeedback } from "@/lib/api";
import { useUser } from "@/context/UserContext";
import Dialog from "@/components/Dialog";
import { useToast } from "./ToastProvider";
import { LONG_TEXT_MAX } from "@/lib/inputLimits";
// Numeric scale — the brand's tone is "quiet library," not emoji reactions —
// with its two ends labelled under it (shared with the Tutor's wrap-up).
import { SessionRatingScale } from "./learn/SessionRatingScale";
import { ChipPicker, FRICTION, HELPFULNESS, toggled } from "./sessionFeedbackOptions";
import { cn } from "@/lib/cn";

/** The follow-up's steps: rating, what worked, friction, a note. */
const STEPS = [0, 1, 2, 3];

export interface SessionFeedbackContext {
  sessionId?: string;
  topic?: string;
}

interface SessionFeedbackFlowProps {
  open: boolean;
  context?: SessionFeedbackContext;
  onClose: () => void;
}

export function SessionFeedbackFlow({ open, context, onClose }: SessionFeedbackFlowProps) {
  const { userId } = useUser();
  const toast = useToast();

  const [step, setStep] = useState(0);
  const [rating, setRating] = useState<number | null>(null);
  const [helpful, setHelpful] = useState<string[]>([]);
  const [friction, setFriction] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);


  // Pacing (cooldown, one prompt per session) is recorded by the opener when
  // the prompt opens — lib/feedbackPacing.ts — so every close here counts.
  const close = useCallback(() => {
    setStep(0);
    setRating(null);
    setHelpful([]);
    setFriction([]);
    setComment("");
    onClose();
  }, [onClose]);

  const toggle = (list: string[], setList: (v: string[]) => void, v: string) => setList(toggled(list, v));

  const submit = async () => {
    if (!userId || rating === null) return;
    setSubmitting(true);
    try {
      await submitFeedback({
        user_id: userId,
        type: "session",
        rating,
        selected_options: [...helpful, ...friction],
        comment: comment.trim() || undefined,
        session_id: context?.sessionId,
        topic: context?.topic,
      });
      toast.success("Thanks — this helps tune your tutor.");
      close();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit.");
    } finally {
      setSubmitting(false);
    }
  };

  const canNext = step === 0 ? rating !== null : true;

  return (
    <Dialog
      open={open}
      onClose={() => { if (!submitting) close(); }}
      labelledBy="session-feedback-title"
      width="440px"
      zIndex={200}
      showCloseButton={false}
    >
        <div className="flex justify-between items-center mb-3">
          <div id="session-feedback-title" className="h-serif text-2xl">How was that session?</div>
          <button className="btn btn--ghost btn--sm" onClick={() => close()} aria-label="Close">×</button>
        </div>

        {context?.topic && (
          <div className="text-sm text-text-muted mb-4">
            on <span className="text-text-dim">{context.topic}</span>
          </div>
        )}

        <div className="flex gap-1.5 mb-5">
          {STEPS.map(i => (
            <div
              key={i}
              className={cn("flex-1 h-1 rounded-[var(--r-full)]", i <= step ? "bg-accent" : "bg-bg-soft")}
            />
          ))}
        </div>

        <div>
          {step === 0 && (
            <div>
              <div className="label-micro mb-2">How did it feel?</div>
              <SessionRatingScale value={rating} onSelect={setRating} />
            </div>
          )}

          {step === 1 && (
            <ChipPicker
              label="What worked?"
              options={HELPFULNESS}
              selected={helpful}
              onToggle={v => toggle(helpful, setHelpful, v)}
            />
          )}

          {step === 2 && (
            <ChipPicker
              label="Any friction?"
              options={FRICTION}
              selected={friction}
              onToggle={v => toggle(friction, setFriction, v)}
            />
          )}

          {step === 3 && (
            <div>
              <div className="label-micro mb-1.5">Anything else to add?</div>
              <textarea
                value={comment}
                maxLength={LONG_TEXT_MAX}
                onChange={e => setComment(e.target.value)}
                placeholder="Optional note…"
                rows={4}
                className="w-full py-2.5 px-3.5 text-md border border-border rounded-sm bg-bg-input [font-family:inherit] resize-y"
              />
            </div>
          )}
        </div>

        <div className="flex gap-2 justify-between mt-4.5">
          {step > 0 ? (
            <button className="btn" onClick={() => setStep(step - 1)} disabled={submitting}>Back</button>
          ) : (
            <button className="btn btn--ghost" onClick={() => close()} disabled={submitting}>Skip</button>
          )}
          {step < 3 ? (
            <button className="btn btn--primary" onClick={() => setStep(step + 1)} disabled={!canNext || submitting}>
              Next
            </button>
          ) : (
            <button className="btn btn--primary" onClick={submit} disabled={rating === null || submitting}>
              {submitting ? "Sending…" : "Submit"}
            </button>
          )}
        </div>
    </Dialog>
  );
}
