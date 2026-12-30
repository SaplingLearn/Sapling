/**
 * lib/journal/server.ts: the backend read never throws. A failure is an empty
 * list (null for one article) and one log line per outage; a success clears
 * the outage. `fetch` is stubbed; the module is re-imported per test so its
 * outage flag starts clear.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';

type ServerModule = typeof import('./server');

const fetchMock = vi.fn<typeof fetch>();
let warn: ReturnType<typeof vi.spyOn>;
let server: ServerModule;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const ENV_KEYS = ['DEPLOY_ENV', 'BACKEND_URL', 'NEXT_PUBLIC_API_URL'] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(async () => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.env.BACKEND_URL = 'https://api.example.test/';
  vi.stubGlobal('fetch', fetchMock);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.resetModules();
  server = await import('./server');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe('getJournalArticles', () => {
  it('reads /api/journal on the resolved backend origin, cached 300 s under the journal tag', async () => {
    fetchMock.mockResolvedValue(json({ articles: JOURNAL_FIXTURES }));
    expect(await server.getJournalArticles()).toEqual(JOURNAL_FIXTURES);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.test/api/journal');
    expect(init).toMatchObject({ next: { revalidate: 300, tags: ['journal'] } });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('follows DEPLOY_ENV over an explicit BACKEND_URL, as the middleware does', async () => {
    process.env.DEPLOY_ENV = 'staging';
    fetchMock.mockResolvedValue(json({ articles: [] }));
    await server.getJournalArticles();
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.staging.saplinglearn.com/api/journal');
  });

  it('with no backend origin configured makes no request and returns []', async () => {
    delete process.env.BACKEND_URL;
    expect(await server.getJournalArticles()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('drops malformed articles and keeps the rest', async () => {
    const [a, b] = JOURNAL_FIXTURES;
    fetchMock.mockResolvedValue(json({ articles: [a, { ...b, publishedAt: 'yesterday' }] }));
    expect((await server.getJournalArticles()).map((x) => x.slug)).toEqual([a.slug]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ['a timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['a 500', () => Promise.resolve(json({ detail: 'boom' }, 500))],
    ['a 503', () => Promise.resolve(new Response('unavailable', { status: 503 }))],
    ['a non-JSON body', () => Promise.resolve(new Response('<html>', { status: 200 }))],
    ['the wrong shape', () => Promise.resolve(json([JOURNAL_FIXTURES[0]]))],
  ])('returns [] on %s and logs it', async (_label, respond) => {
    fetchMock.mockImplementation(respond);
    expect(await server.getJournalArticles()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('on a failure serves the last list in the fetch cache, without a second request', async () => {
    // Next answers a cached read before it looks at the signal; a miss reaches
    // the network, where an aborted signal rejects.
    fetchMock.mockImplementation((_url, init) =>
      init?.signal?.aborted
        ? Promise.resolve(json({ articles: JOURNAL_FIXTURES }))
        : Promise.reject(new TypeError('fetch failed')),
    );
    expect(await server.getJournalArticles()).toEqual(JOURNAL_FIXTURES);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs once per outage, and again after a recovery', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await server.getJournalArticles();
    await server.getJournalArticles();
    await expect(server.getJournalArticle('why-we-built-sapling')).rejects.toBeInstanceOf(server.JournalUnavailableError);
    expect(warn).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(json({ articles: [] }));
    await server.getJournalArticles();
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await server.getJournalArticles();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('getJournalArticle', () => {
  const article = JOURNAL_FIXTURES[1];

  it('reads /api/journal/{slug} and returns the article', async () => {
    fetchMock.mockResolvedValue(json(article));
    expect(await server.getJournalArticle(article.slug)).toEqual(article);
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.example.test/api/journal/${article.slug}`);
  });

  it('is null on a 404, without logging', async () => {
    fetchMock.mockResolvedValue(json({ detail: 'Not found' }, 404));
    expect(await server.getJournalArticle('no-such-post')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('throws JournalUnavailableError, logged, on a 5xx, a 429 or a network error (not a 404)', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 502));
    await expect(server.getJournalArticle(article.slug)).rejects.toBeInstanceOf(server.JournalUnavailableError);
    fetchMock.mockResolvedValueOnce(json({ detail: 'slow down' }, 429));
    await expect(server.getJournalArticle(article.slug)).rejects.toBeInstanceOf(server.JournalUnavailableError);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(server.getJournalArticle(article.slug)).rejects.toBeInstanceOf(server.JournalUnavailableError);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is null for a malformed article or one under another slug', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...article, body: 'nope' }));
    expect(await server.getJournalArticle(article.slug)).toBeNull();
    fetchMock.mockResolvedValueOnce(json(JOURNAL_FIXTURES[0]));
    expect(await server.getJournalArticle(article.slug)).toBeNull();
  });

  it('makes no request for a slug the backend could not hold', async () => {
    for (const slug of ['../admin', 'Has Spaces', '', 'café']) {
      expect(await server.getJournalArticle(slug)).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
