"use client";
import React from "react";
import { RetryAlert } from "@/components/RetryAlert";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Switch } from "@/components/ui/Switch";
import {
  adminDeleteJournalArticle, adminJournalArticles, adminSaveJournalArticle, type AdminJournalArticle,
} from "@/lib/api";
import { cn } from "@/lib/cn";
import { humanizeError } from "@/lib/errorMessage";
import { dateLabel } from "@/lib/landing/journalArticles";
import { useAnalyticsQuery } from "@/lib/useAdminAnalytics";
import { useConfirm } from "@/lib/useConfirm";
import { AiSpendTableSkeleton } from "./AdminSkeletons";
import { relativeTime } from "./flagLabels";
import { JournalEditorDialog, type JournalEditorTarget } from "./JournalEditorDialog";
import { draftOf, toWrite } from "./journalDraft";

/**
 * Admin → Journal: the Sapling Journal's articles (/news), drafts included.
 * Write a new one, edit one, publish or unpublish it with the switch, or
 * delete it. Backend: routes/admin_journal.py over services/journal/. Every
 * write needs the admin step-up, because a published article is public.
 *
 * Images are not uploaded here: a cover or body image is a file under
 * frontend/public, added by a pull request, and the article names its path.
 */

const TH = "py-2.5 px-4 font-medium text-text-muted whitespace-nowrap text-left";
const TD = "py-2.5 px-4";

export function JournalTab() {
  const toast = useToast();
  const list = useAnalyticsQuery(adminJournalArticles, toast.error, "Couldn't load the articles.");
  const [editor, setEditor] = React.useState<JournalEditorTarget | null>(null);

  if (!list.data && !list.error) return <AiSpendTableSkeleton />;
  const articles = list.data?.articles;

  /** Show a saved article at once; the reload then confirms the order and times. */
  const put = (saved: AdminJournalArticle) => {
    if (!articles) return;
    const known = articles.some((a) => a.slug === saved.slug);
    list.set({ articles: known ? articles.map((a) => (a.slug === saved.slug ? saved : a)) : [saved, ...articles] });
    list.reload();
  };

  const drop = (slug: string) => {
    if (articles) list.set({ articles: articles.filter((a) => a.slug !== slug) });
    list.reload();
  };

  return (
    <div className="flex flex-col gap-6" data-testid="admin-journal">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <p className="text-sm text-text-dim m-0">
          The articles on /news. A draft is visible only here; a published one is on the public site at once.
        </p>
        <Button variant="primary" disabled={!articles} onClick={() => setEditor({ kind: "new" })}
          data-testid="admin-journal-new">
          New article
        </Button>
      </div>

      {!articles ? (
        <RetryAlert message={list.error ?? ""} onRetry={list.reload} testid="admin-journal-retry" />
      ) : articles.length === 0 ? (
        <div className="card p-6 text-md text-text-muted" data-testid="admin-journal-empty">No articles yet.</div>
      ) : (
        <div className="card p-0 overflow-x-auto" aria-busy={list.loading || undefined}>
          <table className="w-full border-collapse text-md" data-testid="admin-journal-table">
            <thead>
              <tr className="bg-bg-subtle">
                <th scope="col" className={TH}>Article</th>
                <th scope="col" className={TH}>Published</th>
                <th scope="col" className={TH}>Tag</th>
                <th scope="col" className={TH}>Date shown</th>
                <th scope="col" className={TH}>Changed</th>
                <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {articles.map((article) => (
                <JournalRow key={article.slug} article={article} onSaved={put} onDeleted={drop}
                  onEdit={() => setEditor({ kind: "edit", article })} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <JournalEditorDialog target={editor} taken={(articles ?? []).map((a) => a.slug)}
        onClose={() => setEditor(null)} onSaved={put} />
    </div>
  );
}

function JournalRow({ article, onSaved, onDeleted, onEdit }: {
  article: AdminJournalArticle;
  onSaved: (next: AdminJournalArticle) => void;
  onDeleted: (slug: string) => void;
  onEdit: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const { slug, title } = article;

  const setPublished = async (published: boolean) => {
    setBusy(true);
    try {
      // The API replaces an article whole, so the switch sends it back as it is.
      const out = await adminSaveJournalArticle(slug, { ...toWrite(draftOf(article)), published });
      toast.success(published ? `Published "${title}"` : `"${title}" is a draft again`);
      onSaved(out.article);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't change the article. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await adminDeleteJournalArticle(slug);
      toast.success(`Deleted "${title}"`);
      onDeleted(slug);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't delete the article. Try again."));
      setBusy(false);
    }
  };
  const del = useConfirm(() => void remove());

  return (
    <tr className="border-t border-t-border" data-testid={`admin-journal-row-${slug}`}>
      <td className={cn(TD, "max-w-96")}>
        <div className="truncate font-medium" title={title}>{title}</div>
        <div className="truncate text-sm text-text-muted font-code">/news/{slug}</div>
      </td>
      <td className={cn(TD, "whitespace-nowrap")}>
        <div className="flex items-center gap-2">
          <Switch checked={article.published} onChange={(v) => void setPublished(v)} disabled={busy}
            label={`"${title}" is published`} testid={`admin-journal-toggle-${slug}`} />
          {!article.published && <Chip variant="warn">Draft</Chip>}
        </div>
      </td>
      <td className={cn(TD, "whitespace-nowrap")}>{article.tag}</td>
      <td className={cn(TD, "whitespace-nowrap text-text-dim")}>{dateLabel(article.publishedAt)}</td>
      <td className={cn(TD, "whitespace-nowrap text-text-dim")}>
        {article.updatedAt ? relativeTime(article.updatedAt) : "—"}
      </td>
      <td className={cn(TD, "text-right whitespace-nowrap")}>
        {article.published && (
          <a className="btn btn--sm btn--ghost" href={`/news/${slug}`} target="_blank" rel="noreferrer"
            data-testid={`admin-journal-view-${slug}`}>
            View
          </a>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onEdit} data-testid={`admin-journal-edit-${slug}`}>
          Edit
        </Button>
        <Button size="sm" variant={del.armed ? "danger" : "ghost"} disabled={busy} onClick={del.trigger}
          data-testid={`admin-journal-delete-${slug}`}>
          {del.armed ? "Click again to delete" : "Delete"}
        </Button>
      </td>
    </tr>
  );
}
