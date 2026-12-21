"use client";
/**
 * Study guide options over the Study hub (design "More options" 4c): one
 * column for what the hub's tool bar does not set. The bar owns the goal, the
 * depth and Suggested / All files, and the hub's own pick (an exam, else the
 * whole course) is what the guide is for, so this dialog has no class, scope,
 * goal or depth fields: it opens on the hub's class and pick and sends the
 * settings' goal and depth with what it chooses here, which is the materials
 * by hand, the quiz-history switch, and the planned outline those choices
 * make. Save for next time keeps the choices without generating.
 *
 * The Study Guides page's New study guide dialog (NewGuideModal.tsx) is the
 * full form; this one is built from the same hooks (useNewGuide, usePlan,
 * useCreateGuide) and the same outline, so a guide made here is the one the
 * page would make from the same choices.
 */
import React from "react";

import { DocumentUploadModal } from "@/components/DocumentUploadModal";
import { StudyModal } from "@/components/study/StudyModal";
import { SetupFooter, SetupHeader } from "@/components/study/setup/SetupDialogFrame";
import { Button } from "@/components/ui";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";

import { GuideGlyph } from "./GuideGlyphs";
import { guideFor } from "./guideMatch";
import {
  HistoryRow, HubExistingBanner, HubMaterials, HubMaterialsLoading, HubMaterialsProblem,
} from "./HubGuideParts";
import type { GuideChoices } from "./NewGuideModal";
import { pickOf, scopeName } from "./newGuideModel";
import { PlannedOutline } from "./PlannedOutline";
import { useCreateGuide } from "./useCreateGuide";
import { useGuides } from "./useGuides";
import { useNewGuide, type NewGuide } from "./useNewGuide";
import { usePlan } from "./usePlan";

export interface HubGuideModalProps {
  /** The dialog is showing. Closed, it reads nothing; a new opening is a new
   *  mount (the caller keys it), so it opens on the settings every time. */
  open: boolean;
  userId: string;
  /** The student's courses: the hub's class is found among them. */
  courses: EnrolledCourse[];
  coursesReady: boolean;
  coursesFailed: boolean;
  onRetryCourses: () => void;
  /** The hub's class. */
  courseId: string;
  /** The hub's pick: an exam, or null for the whole course. */
  exam: { id: string; title: string } | null;
  /** The tool's settings: the goal and depth sent, and the choices opened on. */
  choices: GuideChoices;
  onClose: () => void;
  /** Keeps the choices (Save for next time, and Generate before it creates). */
  onSave: (choices: GuideChoices) => void;
  /** The guide's row exists: the reader takes it from here. */
  onCreated: (guideId: string) => void;
  /** The row was created after the dialog closed: it exists, unopened. */
  onCreatedLater: () => void;
  /** Opens the guide the hub's pick already has. */
  onContinue: (guideId: string) => void;
}

/** What the guide is for, as the header says it: the pick once the class's
 *  scopes are in (an exam the class no longer lists is the whole course). */
function forName(guide: NewGuide, exam: HubGuideModalProps["exam"]): string {
  if (guide.form.scope || (guide.course && !guide.loading)) return scopeName(guide.form.scope);
  return exam?.title || "the whole course";
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Why Generate cannot run yet, or null when it can. */
export function whyNot(guide: NewGuide, coursesAnswered: boolean): string | null {
  if (!guide.course) return coursesAnswered ? "This class could not be read, so nothing can be generated yet." : "";
  if (guide.loading) return "";
  if (guide.failed) return "This class's materials could not be read, so nothing can be generated yet.";
  if (guide.materials.length === 0) return "Add a material to make a guide.";
  if (guide.form.materialIds.length === 0) return "Pick at least one material to make a guide.";
  return null;
}

/** The choices as the settings keep them: the bar's goal and depth, this dialog's history and materials. */
const choicesOf = (guide: NewGuide): GuideChoices => ({
  goal: guide.form.goal,
  depth: guide.form.depth,
  useHistory: guide.form.useHistory,
  materials: pickOf(guide.form.materialIds, guide.form.scope, guide.materials),
});

/** The dialog's `open` as a ref, for a create that answers after it closed. */
function useOpenRef(open: boolean) {
  const ref = React.useRef(open);
  React.useEffect(() => { ref.current = open; }, [open]);
  return ref;
}

export function HubGuideModal(props: HubGuideModalProps) {
  const { open, courses, courseId, exam, choices, onClose, onSave } = props;
  // Closed, nothing is read (the dialog may be mounted ahead of an opening).
  const userId = open ? props.userId : "";
  const guide = useNewGuide({
    userId, courses, semester: "",
    initialTarget: { courseId, assignmentId: exam?.id ?? null },
    initialChoices: choices,
  });
  const plan = usePlan(userId, guide.request);
  const openRef = useOpenRef(open);
  const create = useCreateGuide(
    props.userId,
    id => (openRef.current ? props.onCreated(id) : props.onCreatedLater()),
    props.onCreatedLater,
  );
  const [uploading, setUploading] = React.useState(false);
  const coursesAnswered = props.coursesReady || props.coursesFailed;
  const loading = guide.loading || (!guide.course && !coursesAnswered);
  const blocked = whyNot(guide, coursesAnswered);
  const name = forName(guide, exam);

  const generate = () => {
    if (!guide.request) return;
    onSave(choicesOf(guide));
    void create.submit(guide.request);
  };
  const save = () => {
    onSave(choicesOf(guide));
    onClose();
  };

  return (
    <>
      <StudyModal open={open} onClose={onClose} label="Study guide options" width={600} maxHeight={720} top={48} gap={0}>
        {/* The modal's card pads itself; the header, body and footer run edge
            to edge, so this frame takes the padding back. */}
        <div data-testid="study-setup-guide" className="-mx-6 -my-5.5 flex min-h-0 flex-col">
          <Header subtitle={`For ${name}, as picked on the Study page`} onClose={onClose} />
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-5.5 py-5">
            <Existing userId={userId} guide={guide} name={capital(name)} onContinue={props.onContinue} />
            <Materials {...props} guide={guide} loading={loading} onUpload={() => setUploading(true)} />
            <HistoryRow on={guide.form.useHistory} onChange={guide.setUseHistory} />
            <PlannedOutline ready={guide.request !== null} loading={loading} state={plan} />
          </div>
          <SetupFooter note={<FooterLine error={create.error} blocked={blocked} summary={`A guide for ${name} from ${plural(guide.form.materialIds.length, "material")}`} />}>
            <Button variant="ghost" data-testid="guide-new-cancel" onClick={onClose}>Cancel</Button>
            <Button data-testid="guide-new-save" disabled={!guide.course || guide.loading || guide.failed} onClick={save}>
              Save for next time
            </Button>
            <Button variant="primary" data-testid="guide-new-generate" disabled={!guide.request || create.submitting} onClick={generate}>
              <GuideGlyph name="play" size={15} />
              {create.submitting ? "Starting…" : "Generate guide"}
            </Button>
          </SetupFooter>
        </div>
      </StudyModal>
      {/* Beside the dialog, not inside it: its keys must not reach the
          dialog's Escape and focus trap. */}
      <DocumentUploadModal
        open={uploading}
        userId={props.userId}
        courses={guide.course ? [guide.course] : []}
        onClose={() => setUploading(false)}
        onComplete={() => { void guide.refreshMaterials(); }}
      />
    </>
  );
}

function Header({ subtitle, onClose }: { subtitle: string; onClose: () => void }) {
  return <SetupHeader title="Study guide options" from={subtitle} fromTestId="guide-new-for" onClose={onClose} closeTestId="guide-new-close" />;
}

/** What Generate will make, read out as it changes; or why it cannot yet; or why the last try made nothing. */
function FooterLine({ error, blocked, summary }: { error: string | null; blocked: string | null; summary: string }) {
  if (error) return <p className="m-0 text-md text-err" role="alert" data-testid="guide-new-error">{error}</p>;
  return (
    <span aria-live="polite" data-testid="guide-new-summary" className={cn("text-md", blocked ? "text-warn" : "text-text-dim")}>
      {blocked ?? summary}
    </span>
  );
}

/** The banner, when the hub's pick already has a guide of this class. */
function Existing({ userId, guide, name, onContinue }: { userId: string; guide: NewGuide; name: string; onContinue: (guideId: string) => void }) {
  const { guides } = useGuides(userId);
  const scope = guide.form.scope;
  const found = scope && guide.course ? guideFor(guides, guide.form.courseId, { id: scope.id, title: scope.title }) : null;
  return found ? <HubExistingBanner guide={found} name={name} onContinue={onContinue} /> : null;
}

/** The class's materials, or why there are none to show yet. */
function Materials({ guide, loading, onUpload, coursesFailed, onRetryCourses }: HubGuideModalProps & { guide: NewGuide; loading: boolean; onUpload: () => void }) {
  if (loading) return <HubMaterialsLoading />;
  if (!guide.course) {
    return coursesFailed
      ? <HubMaterialsProblem text="Couldn't load your classes." onRetry={onRetryCourses} retryTestId="guide-new-class-retry" />
      : <HubMaterialsProblem text="This class is not one of your courses any more." />;
  }
  if (guide.failed) {
    return <HubMaterialsProblem text="Couldn't load this class's materials." onRetry={guide.retry} retryTestId="guide-new-options-retry" />;
  }
  return (
    <HubMaterials
      materials={guide.materials}
      selected={guide.form.materialIds}
      suggested={guide.form.scope?.suggested_material_ids ?? []}
      onToggle={guide.toggleMaterial}
      onSuggested={guide.pickSuggested}
      onAll={guide.pickAll}
      onNone={guide.pickNone}
      onUpload={onUpload}
    />
  );
}
