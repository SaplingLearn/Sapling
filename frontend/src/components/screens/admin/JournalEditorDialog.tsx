"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { useToast } from "@/components/ToastProvider";
import { ART_STYLES } from "@/components/journal/styles";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { fieldClass } from "@/components/ui/field";
import { adminSaveJournalArticle, type AdminJournalArticle } from "@/lib/api";
import { cn } from "@/lib/cn";
import { humanizeError } from "@/lib/errorMessage";
import { ARTICLE_CATEGORIES } from "@/lib/journal/validate";
import type { ArtMotif } from "@/lib/landing/journalArticles";
import { sentenceCase } from "@/lib/sentenceCase";
import { useConfirm } from "@/lib/useConfirm";
import { JournalBlocksEditor } from "./JournalBlocksEditor";
import {
  LIMITS, draftOf, importDraft, newDraft, problems, slugify, toWrite, type ArticleDraft,
} from "./journalDraft";

/**
 * Admin → Journal: write a new article, or change one. Saving replaces the
 * whole article at its link (PUT /api/admin/journal/{slug}); the link is the
 * article's key, so it is fixed once the article exists. A save needs the
 * admin step-up, since a published article is on the public site at once.
 *
 * "Paste JSON" loads an article written elsewhere (the wire shape of
 * GET /api/journal) into the form, where it can be read and fixed before it
 * is saved.
 */

export type JournalEditorTarget = { kind: "new" } | { kind: "edit"; article: AdminJournalArticle };

/** The drawings this build has (components/journal/ArticleArt.tsx). */
const MOTIFS = [
  "graph", "spacing", "teachback", "syllabus", "canopy", "loop", "guide", "vault", "approach", "context", "waitlist",
] as const satisfies readonly ArtMotif[];

const LABEL = "text-sm text-text-dim";
const HINT = "text-sm text-text-muted";
const WIDTH = "min(880px, calc(100vw - 32px))";

export function JournalEditorDialog({ target, taken, onClose, onSaved }: {
  target: JournalEditorTarget | null;
  /** Links already in use, so a new article cannot silently replace one. */
  taken: string[];
  onClose: () => void;
  onSaved: (article: AdminJournalArticle) => void;
}) {
  if (!target) return null;
  const key = target.kind === "edit" ? target.article.slug : "new";
  return <OpenJournalEditor key={key} target={target} taken={taken} onClose={onClose} onSaved={onSaved} />;
}

/** What the save button does, given what the article is now. */
function saveLabel(publish: boolean, live: boolean): string {
  if (publish) return live ? "Save" : "Save and publish";
  return live ? "Save and unpublish" : "Save draft";
}

function ImportPanel({ onLoad }: { onLoad: (draft: ArticleDraft) => void }) {
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const load = () => {
    const out = importDraft(text);
    if (!out.ok) {
      setError(out.error);
      return;
    }
    setError(null);
    setText("");
    onLoad(out.draft);
  };

  return (
    <div className="flex flex-col gap-2 border border-border rounded-md p-3" data-testid="admin-journal-import">
      <label className="flex flex-col gap-1">
        <span className={LABEL}>Article JSON</span>
        <textarea className={cn(fieldClass, "font-code resize-y")} rows={6} value={text}
          placeholder='{"title": "…", "deck": "…", "body": [{"t": "p", "text": "…"}]}'
          onChange={(e) => setText(e.target.value)} data-testid="admin-journal-import-text" />
      </label>
      {error && <p className="text-sm text-err m-0" role="alert" data-testid="admin-journal-import-error">{error}</p>}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={HINT}>Loading replaces what is in the form. Nothing is saved until you save.</span>
        <Button size="sm" disabled={!text.trim()} onClick={load} data-testid="admin-journal-import-load">
          Load into the form
        </Button>
      </div>
    </div>
  );
}

function ArtFields({ draft, set }: {
  draft: ArticleDraft;
  set: <K extends keyof ArticleDraft>(k: K, v: ArticleDraft[K]) => void;
}) {
  // An article may name a drawing or style this build does not have; keep it selectable.
  const motifs: string[] = (MOTIFS as readonly string[]).includes(draft.motif) ? [...MOTIFS] : [...MOTIFS, draft.motif];
  const styles = Object.keys(ART_STYLES);
  const styleOptions = !draft.style || styles.includes(draft.style) ? styles : [...styles, draft.style];
  return (
    <div className="flex flex-col gap-2">
      <span className={LABEL} id="admin-journal-art-label">Cover</span>
      <SegmentedControl labelledBy="admin-journal-art-label" testid="admin-journal-art" value={draft.artKind}
        onChange={(v) => set("artKind", v)}
        options={[{ value: "motif", label: "Drawing" }, { value: "photo", label: "Image" }]} />
      {draft.artKind === "photo" ? (
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Image path</span>
          <input className={cn(fieldClass, "font-code")} value={draft.artSrc} maxLength={LIMITS.src}
            placeholder="/journal/ten-months-hero.webp" onChange={(e) => set("artSrc", e.target.value)}
            data-testid="admin-journal-art-src" />
          <span className={HINT}>A file under frontend/public, added by a pull request. Cards crop it to 16 by 10.</span>
        </label>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Drawing</span>
            <select className={fieldClass} value={draft.motif} onChange={(e) => set("motif", e.target.value)}
              data-testid="admin-journal-motif">
              {motifs.map((m) => <option key={m} value={m}>{sentenceCase(m)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Style</span>
            <select className={fieldClass} value={draft.style} onChange={(e) => set("style", e.target.value)}
              data-testid="admin-journal-style">
              <option value="">Site default</option>
              {styleOptions.map((s) => <option key={s} value={s}>{sentenceCase(s)}</option>)}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

function OpenJournalEditor({ target, taken, onClose, onSaved }: {
  target: JournalEditorTarget;
  taken: string[];
  onClose: () => void;
  onSaved: (article: AdminJournalArticle) => void;
}) {
  const toast = useToast();
  const editing = target.kind === "edit" ? target.article : null;
  const [first] = React.useState<ArticleDraft>(() => (editing ? draftOf(editing) : newDraft()));
  const [draft, setDraft] = React.useState<ArticleDraft>(first);
  // A new article's link follows its title until the admin types a link.
  const [slugTyped, setSlugTyped] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const titleRef = React.useRef<HTMLInputElement>(null);
  const discard = useConfirm(onClose);

  const set = <K extends keyof ArticleDraft>(k: K, v: ArticleDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = draft !== first;
  const slug = draft.slug.trim();
  const found = problems(draft);
  if (!editing && taken.includes(slug)) found.push("An article already uses this link. Open that one to change it.");

  const setTitle = (title: string) =>
    setDraft((d) => ({ ...d, title, slug: editing || slugTyped ? d.slug : slugify(title) }));

  const load = (loaded: ArticleDraft) => {
    // The link of an article that exists is its key: an import keeps it.
    setDraft(editing ? { ...loaded, slug: editing.slug } : loaded);
    setSlugTyped(true);
    setImporting(false);
  };

  const save = async () => {
    setTried(true);
    if (found.length) return;
    setSaving(true);
    try {
      const out = await adminSaveJournalArticle(slug, toWrite(draft));
      toast.success(out.article.published ? `Published "${out.article.title}"` : `Saved "${out.article.title}" as a draft`);
      onSaved(out.article);
      onClose();
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't save the article. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} dismissible={!saving && !dirty} width={WIDTH} initialFocusRef={titleRef}
      title={editing ? `Edit "${editing.title}"` : "New article"}>
      <form className="flex flex-col gap-4" data-testid="admin-journal-form" noValidate
        onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" aria-expanded={importing} onClick={() => setImporting((v) => !v)}
            data-testid="admin-journal-import-toggle">
            {importing ? "Hide JSON" : "Paste JSON"}
          </Button>
        </div>
        {importing && <ImportPanel onLoad={load} />}

        <label className="flex flex-col gap-1">
          <span className={LABEL}>Title</span>
          <input ref={titleRef} className={fieldClass} value={draft.title} maxLength={LIMITS.title}
            onChange={(e) => setTitle(e.target.value)} data-testid="admin-journal-title" />
        </label>

        <label className="flex flex-col gap-1">
          <span className={LABEL}>Link</span>
          <div className="flex items-center gap-2">
            <span className="text-md text-text-muted font-code">/news/</span>
            <input className={cn(fieldClass, "font-code")} value={draft.slug} maxLength={LIMITS.slug}
              readOnly={!!editing} aria-readonly={!!editing}
              onChange={(e) => { setSlugTyped(true); set("slug", e.target.value); }} data-testid="admin-journal-slug" />
          </div>
          {editing && <span className={HINT}>The link is fixed once an article exists.</span>}
        </label>

        <label className="flex flex-col gap-1">
          <span className={LABEL}>Summary (the line under the title, and the card text)</span>
          <textarea className={cn(fieldClass, "resize-y")} rows={2} value={draft.deck} maxLength={LIMITS.deck}
            onChange={(e) => set("deck", e.target.value)} data-testid="admin-journal-deck" />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className={LABEL} id="admin-journal-cat-label">Filed under (the /news filter)</span>
            <SegmentedControl labelledBy="admin-journal-cat-label" testid="admin-journal-cat" value={draft.cat}
              onChange={(v) => set("cat", v)}
              options={ARTICLE_CATEGORIES.map((c) => ({ value: c, label: sentenceCase(c) }))} />
          </div>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Tag (the label on the card)</span>
            <input className={fieldClass} value={draft.tag} maxLength={LIMITS.tag}
              onChange={(e) => set("tag", e.target.value)} data-testid="admin-journal-tag" />
          </label>
        </div>

        <label className="flex flex-col gap-1 max-w-56">
          <span className={LABEL}>Date shown</span>
          <input type="date" className={fieldClass} value={draft.publishedAt}
            onChange={(e) => set("publishedAt", e.target.value)} data-testid="admin-journal-date" />
        </label>

        <ArtFields draft={draft} set={set} />

        <div className="flex flex-col gap-2">
          <span className={LABEL}>Body</span>
          <JournalBlocksEditor blocks={draft.blocks} onChange={(blocks) => set("blocks", blocks)} />
        </div>

        <div className="flex items-center gap-2 text-md">
          <Switch checked={draft.published} onChange={(v) => set("published", v)} label="Published"
            testid="admin-journal-published" />
          <span aria-hidden>
            {draft.published ? "Published: on /news as soon as you save" : "Draft: only admins can see it"}
          </span>
        </div>

        {tried && found.length > 0 && (
          <div className="border border-err rounded-md p-3" role="alert" data-testid="admin-journal-problems">
            <p className="text-md font-medium m-0">Fix these before saving:</p>
            <ul className="text-md mt-1 mb-0 pl-5">
              {found.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={saving} data-testid="admin-journal-cancel"
            onClick={() => (dirty ? discard.trigger() : onClose())}>
            {discard.armed ? "Click again to discard" : "Cancel"}
          </Button>
          <Button type="submit" variant="primary" disabled={saving} data-testid="admin-journal-save">
            {saving ? "Saving…" : saveLabel(draft.published, !!editing?.published)}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
