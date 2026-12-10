-- The Sapling Journal (the /news articles on the landing site) in the database.
--
-- What this adds
-- --------------
-- public.journal_articles: one row per article, the same shape as the
-- frontend's `JournalArticle` (frontend/src/lib/landing/journalArticles.ts),
-- which used to be the only copy. Served by routes/journal.py:
--   GET /api/journal          published rows, newest first (public, no session)
--   GET /api/journal/{slug}   one published row, else 404
-- and edited at /api/admin/journal (list incl. drafts, upsert, delete).
--
--   slug          the URL segment of /news/[slug]: lowercase kebab, the key.
--   tag           the display label on the card and article header.
--   category      the /news filter bucket (`cat` on the wire).
--   published_at  the article's date (`publishedAt`, ISO day on the wire).
--   art           {kind:'photo', src} | {kind:'motif', motif}. The motif set
--                 belongs to the frontend (components/journal/ArticleArt.tsx),
--                 so it is any string here.
--   title, deck   headline and one-line standfirst.
--   body          a JSON array of blocks ({t:'h2'|'p', text} | {t:'ul', items});
--                 the block shapes are validated by models/journal.py.
--   published     false = draft: only the admin sees it.
--
-- Not user data: no user_id, nothing encrypted, nothing the account wipe,
-- purge or copy touches. Service-only like newsletter_emails and
-- job_applications (RLS on, no policy, nothing for anon/authenticated): the
-- public read is the backend's, as the service role, published rows only.
--
-- No rows are seeded here; the current articles arrive in a separate seed
-- migration.
--
-- Idempotent (IF NOT EXISTS / guarded DO blocks) and additive.
--
-- Reverse (by hand, as the migration role), after deploying a backend that
-- no longer reads it:
--   DROP TABLE IF EXISTS public.journal_articles;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.journal_articles (
    slug         TEXT NOT NULL,
    tag          TEXT NOT NULL,
    category     TEXT NOT NULL,
    published_at DATE NOT NULL,
    art          JSONB NOT NULL,
    title        TEXT NOT NULL,
    deck         TEXT NOT NULL,
    body         JSONB NOT NULL DEFAULT '[]'::jsonb,
    published    BOOLEAN NOT NULL DEFAULT false,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT journal_articles_pkey PRIMARY KEY (slug),
    CONSTRAINT journal_articles_slug_check
        CHECK (char_length(slug) <= 120 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT journal_articles_category_check
        CHECK (category IN ('founding', 'perspective', 'product', 'release')),
    CONSTRAINT journal_articles_tag_check CHECK (char_length(btrim(tag)) BETWEEN 1 AND 40),
    CONSTRAINT journal_articles_title_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    CONSTRAINT journal_articles_deck_check CHECK (char_length(btrim(deck)) BETWEEN 1 AND 600),
    -- COALESCE: a missing key reads NULL, and a CHECK that evaluates to NULL passes.
    CONSTRAINT journal_articles_art_check CHECK (COALESCE(
        jsonb_typeof(art) = 'object'
        AND (
            (art->>'kind' = 'photo' AND jsonb_typeof(art->'src') = 'string'
                AND char_length(art->>'src') > 0)
            OR (art->>'kind' = 'motif' AND jsonb_typeof(art->'motif') = 'string'
                AND char_length(art->>'motif') > 0)
        ),
        false
    )),
    CONSTRAINT journal_articles_body_check CHECK (jsonb_typeof(body) = 'array')
);

COMMENT ON TABLE public.journal_articles IS
    'The Sapling Journal (/news): one row per article. Public read of published rows via GET /api/journal (backend, service role); edited at /api/admin/journal. Service-only.';
COMMENT ON COLUMN public.journal_articles.category IS
    'The /news filter bucket; `cat` on the wire.';
COMMENT ON COLUMN public.journal_articles.art IS
    '{"kind":"photo","src":...} or {"kind":"motif","motif":...}; the motif set is the frontend''s.';
COMMENT ON COLUMN public.journal_articles.body IS
    'JSON array of blocks: {"t":"h2"|"p","text":...} or {"t":"ul","items":[...]} (models/journal.py).';
COMMENT ON COLUMN public.journal_articles.published IS
    'false = draft, shown to the admin only.';

-- The public list: published rows, newest first.
CREATE INDEX IF NOT EXISTS idx_journal_articles_published
    ON public.journal_articles (published_at DESC, slug)
    WHERE published;

-- updated_at through the shared trigger function (its search_path is pinned
-- by 20261203101453_schema_hardening_security.sql).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
         WHERE tgname = 'trg_journal_articles_updated_at'
           AND tgrelid = 'public.journal_articles'::regclass
    ) THEN
        CREATE TRIGGER trg_journal_articles_updated_at
            BEFORE UPDATE ON public.journal_articles
            FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
    END IF;
END $$;

-- ── access: service-only ────────────────────────────────────────────────────

ALTER TABLE public.journal_articles ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.journal_articles FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.journal_articles TO service_role;
    END IF;
END $$;
