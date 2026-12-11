"use client";
/**
 * The Study guide tool's Start. With a guide for the hub's exam (or the whole
 * course), it opens that guide in the reader at the first section not read
 * yet. Without one, it makes a new guide exactly as the New study guide
 * dialog's Generate does: reads the class's scopes and materials, picks the
 * materials the settings ask for, creates the guide's row, and hands it to
 * the reader, which writes it.
 */
import React from "react";

import { humanizeError } from "@/lib/errorMessage";
import { invalidateReads, useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { createGuide, getGuideOptions } from "@/lib/studyGuide/api";
import type { GuideRequest } from "@/lib/studyGuide/types";
import { studyGuideReaderHref } from "@/lib/toolHrefs";

import { buildRequest, pickedIds, scopeName, targetScope } from "../../studyGuide/home/newGuideModel";
import { examGuide, type GuideSettings } from "./guideModel";
import type { ToolContext, ToolStart } from "./types";

/** Why a new guide cannot be made from the settings, or the request it is. */
export type NewGuidePlan = { request: GuideRequest } | { error: string };

/** The class's options read, the settings' request for the hub's exam. */
export async function planNewGuide(settings: GuideSettings, ctx: Pick<ToolContext, "userId" | "courseId" | "exam">): Promise<NewGuidePlan> {
  const options = await getGuideOptions(ctx.userId, ctx.courseId, null);
  const scope = targetScope(options.scopes, ctx.exam?.id ?? null);
  if (options.materials.length === 0) {
    return { error: "This class has no materials yet. Add one to your Library to make a guide." };
  }
  const materialIds = pickedIds(settings.materials, scope, options.materials);
  if (materialIds.length === 0) {
    return { error: `Nothing in this class is suggested for ${scopeName(scope)} yet. Open the guide's setup to choose its materials.` };
  }
  return {
    request: buildRequest({
      courseId: ctx.courseId, semester: "", scope,
      goal: settings.goal, depth: settings.depth, useHistory: settings.useHistory, materialIds,
    }),
  };
}

export function useGuideStart(settings: GuideSettings, ctx: ToolContext): ToolStart {
  const { userId } = ctx;
  const read = useRead(userId ? reads.guides(userId) : null);
  // Until the list answers, Start cannot tell carrying on from starting over.
  const listing = read.data === undefined && !read.error;
  const guide = examGuide(read.data?.guides ?? [], ctx);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const running = React.useRef(false);

  const start = () => {
    if (running.current || listing) return;
    if (guide) {
      ctx.onNavigate(studyGuideReaderHref(guide.id, { next: true }));
      return;
    }
    // The list could not be read: a guide for this exam may well exist, and
    // a new one would cost a generation run. Read it again; Start says why.
    if (read.error) {
      setError("Couldn't check your guides. Try again.");
      invalidateReads([reads.guides(userId).key]);
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const plan = await planNewGuide(settings, ctx);
        if ("error" in plan) {
          setError(plan.error);
          setBusy(false);
          running.current = false;
          return;
        }
        const { id } = await createGuide(userId, plan.request);
        invalidateReads([reads.guides(userId).key]);
        // Busy stays on: the hub is on its way to the reader.
        ctx.onNavigate(studyGuideReaderHref(id));
      } catch (err) {
        console.error("study guide start failed", err);
        setError(humanizeError(err, "Couldn't start the guide. Try again."));
        setBusy(false);
        running.current = false;
      }
    })();
  };

  return { start, busy: busy || listing, error };
}
