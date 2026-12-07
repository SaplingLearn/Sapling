import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  approveLoopPlan,
  answerLoopProbe,
  budgetPauseOf,
  closeLoopSession,
  fetchRetentionDue,
  getLoopPlan,
  markRetentionShown,
  getLoopCheckable,
  getLoopSessionStatus,
  listLoopSessions,
  listLoopSessionsFor,
  nextLoopCheck,
  nextLoopProbe,
  postLoopAttempt,
  requestLoopHint,
  requestLoopHintTurn,
  startLoopSession,
  streamLoopChat,
  streamLoopCheckAnswer,
  submitLoopRating,
} from './api';

function sseBody(blocks: string[]): ReadableStream {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const b of blocks) c.enqueue(enc.encode(b));
      c.close();
    },
  });
}
const ev = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const done = ev('done', { type: 'done', step: 'reply', message: '', data: { reply: 'ok', graph_update: {}, mastery_changes: [] } });
const fetchMock = () => globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
const urlOf = (i = 0) => String(fetchMock().mock.calls[i][0]);
const initOf = (i = 0) => fetchMock().mock.calls[i][1] as RequestInit;
const bodyOf = (i = 0) => JSON.parse(String(initOf(i).body));
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

afterEach(() => vi.restoreAllMocks());

describe('loop JSON clients (routes/learn_loop.py shapes; no model_pref, spec §13 A15/A26)', () => {
  it('listLoopSessions reads GET /sessions and unwraps the list', async () => {
    const sessions = [{ session_id: 's1', topic: 't', started_at: '2026-09-20T10:00:00Z', phase: 'teach' }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ sessions }));
    await expect(listLoopSessions('u 1', 'c1')).resolves.toEqual(sessions);
    expect(urlOf()).toContain('/api/learn/loop/sessions?user_id=u+1&course_id=c1');
  });

  it('listLoopSessionsFor passes ?resume= and returns the named session with its course', async () => {
    const sessions = [{ session_id: 's1', topic: 't', started_at: '2026-09-20T10:00:00Z', phase: 'teach' }];
    const resume = { session_id: 's9', topic: 'x', started_at: '2026-09-01T10:00:00Z', phase: 'check', course_id: 'c2' };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ sessions, resume, complete: false }));
    // #866 K29: `complete` false — the course has open sessions past the list
    await expect(listLoopSessionsFor('u', 'c1', 's9')).resolves.toEqual({ sessions, resume, complete: false });
    expect(urlOf()).toContain('/api/learn/loop/sessions?user_id=u&course_id=c1&resume=s9');
  });

  it('listLoopSessionsFor without a resume id sends none and reads resume as null', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ sessions: [] }));
    // a server before #866 K29 sends no `complete`: its list is read as the whole set
    await expect(listLoopSessionsFor('u', 'c1', null)).resolves.toEqual({ sessions: [], resume: null, complete: true });
    expect(urlOf()).not.toContain('resume=');
  });

  it('getLoopSessionStatus reads GET /status (read-only; the resume restore)', async () => {
    const status = { active: true, session_id: 's', loop_phase: 'teach', phase: 'check', check: null };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(status));
    await expect(getLoopSessionStatus('s 1', 'u')).resolves.toEqual(status);
    expect(urlOf()).toContain('/api/learn/loop/status?user_id=u&session_id=s+1');
    expect(initOf().method ?? 'GET').toBe('GET');
  });

  it('getLoopCheckable reads GET /checkable: a chat\'s Check me concepts, its own read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ checkable_node_ids: ['n1', 'n2'] }));
    await expect(getLoopCheckable('s 1', 'u')).resolves.toEqual(['n1', 'n2']);
    expect(urlOf()).toContain('/api/learn/loop/checkable?user_id=u&session_id=s+1');
    expect(initOf().method ?? 'GET').toBe('GET');
  });

  it('startLoopSession sends a deep link\'s mode only when it is one the tutor knows', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ session_id: 's9', initial_message: '' }));
    await startLoopSession('u', 'c1', 'Recursion', 'expository');
    expect(bodyOf(0)).toEqual({ user_id: 'u', topic: 'Recursion', course_id: 'c1', mode: 'expository' });
    await startLoopSession('u', 'c1', 'Recursion', 'bogus');
    expect(bodyOf(1)).toEqual({ user_id: 'u', topic: 'Recursion', course_id: 'c1' });
  });

  it('startLoopSession names Send to tutor\'s note (from_note_id) only when given one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ session_id: 's9', initial_message: '' }));
    await startLoopSession('u', 'c1', 'Week 3 notes', null, undefined, 'note-1');
    expect(bodyOf(0)).toEqual({ user_id: 'u', topic: 'Week 3 notes', course_id: 'c1', from_note_id: 'note-1' });
    await startLoopSession('u', 'c1', 'Week 3 notes', null, undefined, null);
    expect(bodyOf(1)).toEqual({ user_id: 'u', topic: 'Week 3 notes', course_id: 'c1' });
  });

  it('startLoopSession posts user_id, topic and course_id only', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ session_id: 's9', initial_message: 'hi', graph_state: {} }));
    const r = await startLoopSession('u', 'c1', 'Intro CS');
    expect(r.session_id).toBe('s9');
    expect(urlOf()).toContain('/api/learn/loop/start-session');
    expect(bodyOf()).toEqual({ user_id: 'u', topic: 'Intro CS', course_id: 'c1' });
  });

  it('nextLoopProbe posts the session and user (the course is the session\'s, HANDOFF-08)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ done: true, phase: 'plan' }));
    await nextLoopProbe('s', 'u');
    expect(urlOf()).toContain('/api/learn/loop/probe/next');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u' });
  });

  it('answerLoopProbe sends LoopCheckAnswerBody field names (option, not selected_option)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ graded: true, correct: true }));
    await answerLoopProbe('s', 'u', 'qh', { option: 'B', reason: 'because', idk: false });
    expect(urlOf()).toContain('/api/learn/loop/probe/answer');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', option: 'B', reason: 'because', idk: false });
  });

  it('answerLoopProbe idk sends no answer text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ graded: true, correct: false }));
    await answerLoopProbe('s', 'u', 'qh', { idk: true });
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', idk: true });
  });

  it('getLoopPlan reads GET /plan by session and user', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ concepts: [], order: [] }));
    await getLoopPlan('s', 'u');
    expect(urlOf()).toContain('/api/learn/loop/plan?session_id=s&user_id=u');
  });

  it('approveLoopPlan posts the ids in order', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ phase: 'teach', concept_ids: ['b', 'a'] }));
    await approveLoopPlan('s', 'u', ['b', 'a']);
    expect(urlOf()).toContain('/api/learn/loop/plan/approve');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', concept_ids: ['b', 'a'] });
  });

  it('postLoopAttempt sends attempt_text (LoopAttemptBody)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ genuine: true, counted: true, attempts: 1, independent_s: 50 }));
    await postLoopAttempt('s', 'u', 'qh', 'my work');
    expect(urlOf()).toContain('/api/learn/loop/step/attempt');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', attempt_text: 'my work' });
  });

  it('markRetentionShown posts the displayed pose only (spec §13 A126)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ served: true }));
    await expect(markRetentionShown({ user_id: 'u', node_id: 'n', question_hash: 'qh' })).resolves.toEqual({ served: true });
    expect(urlOf()).toContain('/api/learn/loop/posttest/shown');
    expect(initOf().method).toBe('POST');
    expect(bodyOf()).toEqual({ user_id: 'u', node_id: 'n', question_hash: 'qh' });
  });

  it('fetchRetentionDue reads GET /posttest/due for the student (read-only, A126)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ due: true, course_ids: ['c1'] }));
    await expect(fetchRetentionDue('u 1')).resolves.toEqual({ due: true, course_ids: ['c1'] });
    expect(urlOf()).toContain('/api/learn/loop/posttest/due?user_id=u+1');
    expect(initOf()?.method ?? 'GET').toBe('GET');
  });

  it('nextLoopCheck posts "Check me" (A27)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ phase: 'teach', check: null, plan_done: true }));
    await expect(nextLoopCheck('s', 'u')).resolves.toEqual({ phase: 'teach', check: null, plan_done: true });
    expect(urlOf()).toContain('/api/learn/loop/check/next');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u' });
  });

  it('requestLoopHint moves the rung (no text)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ denied: 'dwell' }));
    await expect(requestLoopHint('s', 'u', 'qh')).resolves.toEqual({ denied: 'dwell' });
    expect(urlOf()).toContain('/api/learn/loop/hint');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh' });
  });

  it('requestLoopHintTurn runs the [ACTION: hint] turn over /action', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ reply: 'a nudge', phase: 'hint' }));
    await expect(requestLoopHintTurn('s', 'u')).resolves.toMatchObject({ reply: 'a nudge' });
    expect(urlOf()).toContain('/api/learn/loop/action');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', action_type: 'hint' });
  });

  it('submitLoopRating posts the session and the rating (the user is the cookie\'s)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ ok: true }));
    await expect(submitLoopRating('s', 'too_hard')).resolves.toEqual({ ok: true });
    expect(urlOf()).toContain('/api/learn/loop/rating');
    expect(initOf().method).toBe('POST');
    expect(bodyOf()).toEqual({ session_id: 's', rating: 'too_hard' });
  });

  it('closeLoopSession posts the session and returns the A60 shape', async () => {
    const close = { summary: 'S', self_eval: 'Q?', if_then: 'If a, then b.', concepts: [], misconceptions: [], model_written: false };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ close, model_written: false, close_phase: 'teach' }));
    await expect(closeLoopSession('s', 'u')).resolves.toEqual({ close, model_written: false, close_phase: 'teach' });
    expect(urlOf()).toContain('/api/learn/loop/close');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u' });
  });

  it('no loop client ever sends model_pref', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ sessions: [], session_id: 's' }));
    await startLoopSession('u', 'c', 't');
    await nextLoopProbe('s', 'u');
    await approveLoopPlan('s', 'u', ['a']);
    await requestLoopHintTurn('s', 'u');
    for (let i = 0; i < fetchMock().mock.calls.length; i++) {
      expect(String(initOf(i).body ?? '')).not.toContain('model_pref');
    }
  });
});

describe('streamLoopChat', () => {
  it('dispatches phase/check/hint_offer/learner_state/budget and returns leak_redacted', async () => {
    const check = { question_hash: 'qh', format: 'free', difficulty: 2 };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([
      ev('phase', { type: 'phase', step: 'loop', message: '', data: { phase: 'check' } }),
      ev('token', { type: 'token', step: 'reply', message: '', data: { delta: 'Hi' } }),
      ev('check', { type: 'check', step: 'loop', message: '', data: check }),
      ev('hint_offer', { type: 'hint_offer', step: 'loop', message: '', data: { rung: 1 } }),
      ev('learner_state', { type: 'learner_state', step: 'loop', message: '', data: { node_id: 'n', p_known: 0.5, band: 'develop' } }),
      ev('budget', { type: 'budget', step: 'loop', message: '', data: { level: 'hard', reset_at: '2026-09-27T00:00:00Z', scope: 'daily_usd', session_capped: false } }),
      ev('done', { type: 'done', step: 'reply', message: '', data: { reply: 'Hi [redacted]', graph_update: {}, mastery_changes: [], leak_redacted: true } }),
    ])));
    const seen: string[] = [];
    const res = await streamLoopChat('s', 'u', 'm', {
      onToken: (d) => seen.push(`token:${d}`),
      onPhase: (p) => seen.push(`phase:${p}`),
      onCheck: (i) => seen.push(`check:${i.question_hash}`),
      onHintOffer: (r) => seen.push(`offer:${r}`),
      onLearnerState: (s) => seen.push(`state:${s.node_id}:${s.p_known}`),
      onBudget: (b) => seen.push(`budget:${b.level}:${b.reset_at}:${b.session_capped}`),
    });
    // Tokens type out through the stream pacer (its own chunking and timing);
    // every other event dispatches in arrival order.
    expect(seen.filter((x) => !x.startsWith('token:'))).toEqual(['phase:check', 'check:qh', 'offer:1', 'state:n:0.5', 'budget:hard:2026-09-27T00:00:00Z:false']);
    expect(seen.filter((x) => x.startsWith('token:')).map((x) => x.slice(6)).join('')).toBe('Hi');
    expect(res.reply).toBe('Hi [redacted]');
    expect(res.leak_redacted).toBe(true);
    expect(urlOf()).toContain('/api/learn/loop/chat/stream');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', message: 'm' }); // no model_pref (A15/A26)
  });

  it.each(['retry', 'transform'])('A46: retract {reason: %s} reaches onRetract between tokens', async (reason) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([
      ev('token', { type: 'token', step: 'reply', message: '', data: { delta: 'The answer is 4' } }),
      ev('retract', { type: 'retract', step: 'reply', message: '', data: { reason } }),
      ev('token', { type: 'token', step: 'reply', message: '', data: { delta: 'Think about it.' } }),
      done,
    ])));
    const seen: string[] = [];
    await streamLoopChat('s', 'u', 'm', {
      onToken: (d) => seen.push(`token:${d}`),
      onRetract: (r) => seen.push(`retract:${r}`),
    });
    // Tokens type out through the stream pacer: the retract DROPS whatever was
    // still queued (never released after it), and only the retried text follows.
    // Anything released before the retract arrived is the UI's to clear (onRetract).
    expect(seen.filter((x) => x.startsWith('retract:'))).toEqual([`retract:${reason}`]);
    const after = seen.slice(seen.indexOf(`retract:${reason}`) + 1);
    expect(after.every((x) => x.startsWith('token:'))).toBe(true);
    expect(after.map((x) => x.slice(6)).join('')).toBe('Think about it.');
  });

  it('a budget event without session_capped reads as false (A39)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([
      ev('budget', { type: 'budget', step: 'loop', message: '', data: { level: 'soft', reset_at: null } }),
      done,
    ])));
    const seen: unknown[] = [];
    await streamLoopChat('s', 'u', 'm', { onBudget: (b) => seen.push(b) });
    expect(seen).toEqual([{ level: 'soft', reset_at: null, scope: null, session_capped: false }]);
  });

  it('an artifact the message asked for: progress(artifact) to onArtifactMaking, then onArtifact, and done.artifact', async () => {
    const made = { status: 'made', kind: 'sheet', label: 'Cheat sheet', id: 'a1', title: 'Recursion', topic: 'recursion',
      concept: null, row: { id: 'a1', course_id: 'c', session_id: 's', kind: 'sheet', title: 'Recursion', topic: 'recursion', content: {}, created_at: null } };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([
      ev('progress', { type: 'progress', step: 'artifact', message: '', data: { kind: 'sheet', label: 'Cheat sheet' } }),
      ev('artifact', { type: 'artifact', step: 'artifact', message: '', data: made }),
      ev('phase', { type: 'phase', step: 'loop', message: '', data: { phase: 'teach' } }),
      ev('done', { type: 'done', step: 'reply', message: '', data: { reply: 'Ready.', graph_update: {}, mastery_changes: [], artifact: made } }),
    ])));
    const seen: string[] = [];
    const res = await streamLoopChat('s', 'u', 'make me a cheat sheet', {
      onProgress: (step) => seen.push(`progress:${step}`),
      onArtifactMaking: (m) => seen.push(`making:${m.kind}`),
      onArtifact: (a) => seen.push(`artifact:${a.status}`),
    });
    expect(seen).toEqual(['making:sheet', 'artifact:made']);
    expect(res.artifact).toEqual(made);
  });
});

describe('streamLoopCheckAnswer (spec §13 A16: explicit submissions only)', () => {
  it('free text posts the answer to /check/answer/stream, never /chat/stream', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { answer: 'my answer', idk: false });
    expect(urlOf()).toContain('/api/learn/loop/check/answer/stream');
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', answer: 'my answer', idk: false });
  });
  it('mc_reason posts the option and the reason', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { option: 'B', reason: 'slope is constant', idk: false });
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', option: 'B', reason: 'slope is constant', idk: false });
  });
  // W2.3: optional free/teachback reasoning — never graded; omitted when empty
  it('posts optional reasoning with a free answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', {
      answer: 'my answer', idk: false, reasoning: '  because the base case  ',
    });
    expect(bodyOf()).toEqual({
      session_id: 's', user_id: 'u', question_hash: 'qh',
      answer: 'my answer', idk: false, reasoning: 'because the base case',
    });
  });
  it('omits empty reasoning', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { answer: 'my answer', idk: false, reasoning: '   ' });
    expect(bodyOf()).not.toHaveProperty('reasoning');
  });
  it('idk posts idk: true and no answer text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { idk: true });
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', idk: true });
  });
  // spec §13 A127: the stated confidence, only when chosen and never with an idk
  it('a chosen confidence is posted with the answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { answer: 'my answer', idk: false, confidence: 'fairly_sure' });
    expect(bodyOf()).toEqual({
      session_id: 's', user_id: 'u', question_hash: 'qh', answer: 'my answer', idk: false, confidence: 'fairly_sure',
    });
  });
  it.each([null, undefined])('no confidence (%s) posts no confidence field', async (confidence) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(sseBody([done])));
    await streamLoopCheckAnswer('s', 'u', 'qh', { answer: 'my answer', idk: false, confidence });
    expect(bodyOf()).not.toHaveProperty('confidence');
  });
  it('an idk never posts a confidence', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ graded: true, correct: false }));
    await answerLoopProbe('s', 'u', 'qh', { idk: true, confidence: 'sure' });
    expect(bodyOf()).toEqual({ session_id: 's', user_id: 'u', question_hash: 'qh', idk: true });
  });
});

describe('budgetPauseOf (spec §3.5 / A20 429 body, A39 session_capped)', () => {
  const body = { detail: 'ai budget reached', reset_at: '2026-09-27T00:00:00Z' };
  it("reads a JSON route's ApiError", () => {
    expect(budgetPauseOf(new ApiError('ai budget reached', 429, { body }))).toEqual({ resetAt: body.reset_at, sessionCapped: false });
  });
  it("reads a stream route's Error (sse.ts: message = raw body, .status set)", () => {
    expect(budgetPauseOf(Object.assign(new Error(JSON.stringify(body)), { status: 429 }))).toEqual({ resetAt: body.reset_at, sessionCapped: false });
  });
  it('carries session_capped when the body says so', () => {
    const capped = { ...body, scope: 'session_requests', session_capped: true };
    expect(budgetPauseOf(new ApiError('x', 429, { body: capped }))).toEqual({ resetAt: body.reset_at, sessionCapped: true, scope: 'session_requests' });
  });
  it("says when the hard level holds novice checks too (#866 K35)", () => {
    const held = { ...body, scope: 'daily_usd', session_capped: false, pause_novice: true };
    expect(budgetPauseOf(new ApiError('x', 429, { body: held }))).toEqual({ resetAt: body.reset_at, sessionCapped: false, scope: 'daily_usd', pauseNovice: true });
  });
  it("keeps the cap's scope, so a monthly reset is never read as tonight's (#866 K18)", () => {
    const monthly = { ...body, reset_at: '2026-12-01T00:00:00+00:00', scope: 'monthly_usd', session_capped: false };
    expect(budgetPauseOf(new ApiError('x', 429, { body: monthly }))).toEqual({ resetAt: monthly.reset_at, sessionCapped: false, scope: 'monthly_usd' });
  });
  it('ignores other statuses and other 429s', () => {
    expect(budgetPauseOf(new ApiError('boom', 503, { body }))).toBeNull();
    expect(budgetPauseOf(new ApiError('slow down', 429, { body: { detail: 'too many requests' } }))).toBeNull();
    expect(budgetPauseOf(Object.assign(new Error('not json'), { status: 429 }))).toBeNull();
    expect(budgetPauseOf(new Error('network'))).toBeNull();
    expect(budgetPauseOf(null)).toBeNull();
  });
});

describe('explicit learning goals and versioned planning', () => {
  it('sends confirmed targets and objective without inferring scope from text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ session_id: 's9', initial_message: '', goal: { text: 'Prepare for the exam', target_node_ids: ['n2'] }, goal_version: 1 }));
    const result = await startLoopSession('u', 'c1', 'Course', undefined, { text: 'Prepare for the exam', target_node_ids: ['n2'] });
    expect(bodyOf()).toEqual({ user_id: 'u', course_id: 'c1', topic: 'Course', goal: { text: 'Prepare for the exam', target_node_ids: ['n2'] } });
    expect(result.goal?.target_node_ids).toEqual(['n2']);
  });

  it('updates scope through the goal endpoint and can explicitly clear it', async () => {
    const { setLoopGoal } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ phase: 'probe', goal: null, goal_version: 2, diagnosis: { status: 'not_assessed', stop_reason: null, skills: [] } }));
    await setLoopGoal('s1', 'u', { text: '', target_node_ids: ['n2'] });
    expect(urlOf()).toContain('/api/learn/loop/goal');
    expect(bodyOf()).toEqual({ session_id: 's1', user_id: 'u', goal: { text: '', target_node_ids: ['n2'] } });
    await setLoopGoal('s1', 'u', null);
    expect(bodyOf(1)).toEqual({ session_id: 's1', user_id: 'u', goal: null });
  });

  it('approves the exact returned goal version and propagates stale-plan rejection', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ phase: 'teach', concept_ids: ['n1'] }))
      .mockResolvedValueOnce(json({ detail: 'goal changed; reload the plan' }, 409));
    await approveLoopPlan('s1', 'u', ['n1'], 3);
    expect(bodyOf()).toEqual({ session_id: 's1', user_id: 'u', concept_ids: ['n1'], goal_version: 3 });
    await expect(approveLoopPlan('s1', 'u', ['n1'], 2)).rejects.toMatchObject({ status: 409 });
  });
});

describe('explicit delayed retention checks', () => {
  it('opens only the selected course and sends no clock or eligibility override', async () => {
    const { startRetentionCheck } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items: [] }));
    expect(await startRetentionCheck('u', 'c1')).toEqual({ items: [] });
    expect(urlOf()).toContain('/api/learn/loop/posttest/start');
    expect(bodyOf()).toEqual({ user_id: 'u', course_id: 'c1' });
  });
  it('submits only the posed hash/node and the learner answer, without a chat fallback', async () => {
    const { answerRetentionCheck } = await import('./api');
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ detail: 'not a post-test item' }, 409));
    await expect(answerRetentionCheck({ user_id: 'u', node_id: 'n1', question_hash: 'qh', idk: true })).rejects.toMatchObject({ status: 409 });
    expect(urlOf()).toContain('/api/learn/loop/posttest/answer');
    expect(bodyOf()).toEqual({ user_id: 'u', node_id: 'n1', question_hash: 'qh', idk: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('Report this question and the review queue (spec §13 A113)', () => {
  it('POSTs the report as given: enums and ids only', async () => {
    const { reportCheckItem } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ reported: true, first: true, quarantined: false }));
    const loop = { surface: 'loop', user_id: 'u', session_id: 's1', question_hash: 'qh', reason: 'unclear' } as const;
    expect(await reportCheckItem(loop)).toEqual({ reported: true, first: true, quarantined: false });
    expect(urlOf()).toContain('/api/learn/loop/report');
    expect(initOf().method).toBe('POST');
    expect(bodyOf()).toEqual(loop);
  });
  it("a review report names the student's local day (#866 K17)", async () => {
    const { reportCheckItem } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ reported: true, first: true, quarantined: false }));
    const tz = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(240);
    const review = { surface: 'review', user_id: 'u', session_id: 's1', item_id: 'ci-1', reason: 'unclear' } as const;
    await reportCheckItem(review);
    expect(bodyOf()).toEqual({ ...review, tz_offset_min: 240 });
    tz.mockRestore();
  });
  it('the admin queue reads GET /queue and decides by item id', async () => {
    const { adminApproveCheckItem, adminCheckItemQueue, adminRetireCheckItem } = await import('./api');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ items: [], count: 0, page_size: 100, quarantine_min_reporters: 2 }))
      .mockResolvedValueOnce(json({ id: 'i/1', status: 'approved' }))
      .mockResolvedValueOnce(json({ id: 'i/1', status: 'retired', items: 1 }));
    await adminCheckItemQueue();
    await adminApproveCheckItem('i/1');
    await adminRetireCheckItem('i/1');
    expect(urlOf(0)).toContain('/api/admin/check-items/queue');
    expect(urlOf(1)).toContain('/api/admin/check-items/i%2F1/approve');
    expect(urlOf(2)).toContain('/api/admin/check-items/i%2F1/retire');
    expect(initOf(1).method).toBe('POST');
    expect(initOf(2).method).toBe('POST');
  });
});

describe('the segment prequestion and self-explanation prompts (spec §13 A138, A139)', () => {
  it('a multiple-choice guess posts the option (and a reason only when given) to its own stream, never /chat/stream', async () => {
    const { streamLoopPrequestionAnswer } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(sseBody([done])));
    await streamLoopPrequestionAnswer('s', 'u', 'pq', { option: 'B', reason: 'it repeats', no_idea: false });
    await streamLoopPrequestionAnswer('s', 'u', 'pq', { option: 'B', no_idea: false });
    expect(urlOf(0)).toContain('/api/learn/loop/prequestion/answer/stream');
    expect(urlOf(0)).not.toContain('/chat/stream');
    expect(bodyOf(0)).toEqual({ session_id: 's', user_id: 'u', question_hash: 'pq', option: 'B', reason: 'it repeats', no_idea: false });
    expect(bodyOf(1)).toEqual({ session_id: 's', user_id: 'u', question_hash: 'pq', option: 'B', no_idea: false });
  });
  it('a typed guess posts the answer; "No idea" and the owed explanation post no guess at all', async () => {
    const { streamLoopPrequestionAnswer } = await import('./api');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(sseBody([done])));
    await streamLoopPrequestionAnswer('s', 'u', 'pq', { answer: 'a base case', no_idea: false });
    await streamLoopPrequestionAnswer('s', 'u', 'pq', { answer: 'ignored', option: 'A', no_idea: true });
    await streamLoopPrequestionAnswer('s', 'u', 'pq', { no_idea: false });
    expect(bodyOf(0)).toEqual({ session_id: 's', user_id: 'u', question_hash: 'pq', answer: 'a base case', no_idea: false });
    expect(bodyOf(1)).toEqual({ session_id: 's', user_id: 'u', question_hash: 'pq', no_idea: true });
    expect(bodyOf(2)).toEqual({ session_id: 's', user_id: 'u', question_hash: 'pq', no_idea: false });
  });
  it('a "why" reply posts the reply; a skip posts no reply text', async () => {
    const { postLoopSelfExplain } = await import('./api');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ recorded: true, status: 'replied' }))
      .mockResolvedValueOnce(json({ recorded: true, status: 'skipped' }));
    expect(await postLoopSelfExplain('s', 'u', 'se-1', { reply: 'Because it repeats.', skip: false }))
      .toEqual({ recorded: true, status: 'replied' });
    await postLoopSelfExplain('s', 'u', 'se-1', { reply: 'not sent', skip: true });
    expect(urlOf(0)).toContain('/api/learn/loop/self-explain');
    expect(initOf(0).method).toBe('POST');
    expect(bodyOf(0)).toEqual({ session_id: 's', user_id: 'u', prompt_id: 'se-1', reply: 'Because it repeats.', skip: false });
    expect(bodyOf(1)).toEqual({ session_id: 's', user_id: 'u', prompt_id: 'se-1', skip: true });
  });
});
