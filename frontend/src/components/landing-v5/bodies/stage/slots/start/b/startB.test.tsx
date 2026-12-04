// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { START_CONCEPT_COUNT, START_COURSE, START_FILE, startGraph } from '@/lib/landing/slots/start-b/upload';
import { MAX_SPOKES } from '@/lib/graph/radialLayout';
import { EVENTS, STEPS, STEP_MS, rowAt, uploadAt } from './timeline';
import { freshSequence, sequence, type SequenceState } from './useSequence';
import { Variant } from '../B';

const see = (s: SequenceState, step: number, now = 0) => sequence(s, { type: 'see', step, now });
const finish = (s: SequenceState, step: number, now = 0) => sequence(s, { type: 'finish', step, now });

describe('how it starts (b): the steps', () => {
  it('says each step in at most five words', () => {
    for (const s of STEPS) expect(s.words.split(/\s+/).length).toBeLessThanOrEqual(5);
  });

  it('drops the file only after dragging it over the drop area', () => {
    expect(uploadAt(-1)).toEqual({ dragging: false, dropped: false });
    expect(uploadAt(EVENTS.upload[0])).toEqual({ dragging: true, dropped: false });
    expect(uploadAt(Infinity)).toEqual({ dragging: false, dropped: true });
  });

  it('reads the file through each of its lines, in order, to done', () => {
    expect(rowAt(-1).status).toBe('pending');
    const shown = EVENTS.read.map((t) => rowAt(t).progress).filter(Boolean);
    expect(shown).toEqual(START_FILE.progress.map(([line]) => line));
    expect(rowAt(Infinity)).toMatchObject({ status: 'processed', summary: START_FILE.summary, category: 'syllabus' });
    expect(STEP_MS.read).toBeGreaterThan(EVENTS.read[EVENTS.read.length - 1]);
  });

  it('only says lines the backend stream sends, or the modal’s own first line', () => {
    // services/documents/stream.py:65, services/document_pipeline.py:50-67,
    // DocumentUploadModal startUpload ("Starting upload…").
    const SENT = /^(Starting upload…|Document received\. Processing\.\.\.|Classifying document\.\.\.|Classified as syllabus\.|Extracting summary, concepts and syllabus in parallel\.\.\.|Extracted 6 concept\(s\)\.|Merging concepts into the course graph\.\.\.)$/;
    for (const [line] of START_FILE.progress) expect(line).toMatch(SENT);
  });

  it('keeps the whole run short (it can be skipped: WCAG 2.2.2)', () => {
    expect(STEP_MS.upload + STEP_MS.read + STEP_MS.map).toBeLessThan(6000);
  });

  it('draws the new map as the upload leaves it: spokes only, every concept unexplored', () => {
    const { nodes, edges } = startGraph();
    const root = nodes[0];
    const concepts = nodes.slice(1);
    expect(root.is_subject_root).toBe(true);
    expect(concepts).toHaveLength(START_CONCEPT_COUNT);
    expect(concepts.every((n) => n.mastery_score === 0 && n.mastery_tier === 'unexplored')).toBe(true);
    expect(root.mastery_score).toBe(0);
    expect(new Set(concepts.map((n) => n.name))).toEqual(new Set(START_FILE.concepts));
    // The app's graph links a hub to at most MAX_SPOKES concepts: more, and
    // one would float unlinked.
    expect(START_CONCEPT_COUNT).toBeLessThanOrEqual(MAX_SPOKES);
    expect(edges).toHaveLength(START_CONCEPT_COUNT);
    expect(new Set(edges.map((e) => e.target))).toEqual(new Set(concepts.map((n) => n.id)));
    expect(edges.every((e) => e.source === root.id && e.relationship_type === 'related')).toBe(true);
    expect(nodes.every((n) => n.course_id === START_COURSE.course_id)).toBe(true);
  });
});

describe('how it starts (b): the order', () => {
  it('plays a step once it is seen, and only once', () => {
    const s = see(freshSequence(), 0, 5);
    expect(s.phases).toEqual(['play', 'idle', 'idle']);
    expect(s.startedAt[0]).toBe(5);
    expect(see(s, 0, 9)).toBe(s);
  });

  it('runs side-by-side steps one after another', () => {
    let s = see(see(see(freshSequence(), 0), 1), 2);
    expect(s.phases).toEqual(['play', 'idle', 'idle']);
    s = finish(s, 0, 100);
    expect(s.phases).toEqual(['done', 'play', 'idle']);
    expect(s.startedAt[1]).toBe(100);
    s = finish(s, 1, 200);
    expect(s.phases).toEqual(['done', 'done', 'play']);
    expect(finish(s, 2).phases).toEqual(['done', 'done', 'done']);
  });

  it('finishes an unseen earlier step when a later one is seen first', () => {
    expect(see(freshSequence(), 2).phases).toEqual(['done', 'done', 'play']);
  });

  it('starts over on replay, and reports again', () => {
    const done = sequence(freshSequence(), { type: 'end' });
    const again = sequence(done, { type: 'replay' });
    expect(again.phases).toEqual(['idle', 'idle', 'idle']);
    expect(again.seen).toEqual([false, false, false]);
    expect(again.run).toBe(done.run + 1);
  });

  it('rewinds once the reader has left, unless nothing has played', () => {
    const fresh = freshSequence();
    expect(sequence(fresh, { type: 'rewind' })).toBe(fresh);
    const played = see(fresh, 0);
    const back = sequence(played, { type: 'rewind' });
    expect(back.phases).toEqual(['idle', 'idle', 'idle']);
    expect(back.run).toBe(played.run + 1);
  });

  it('holds each progress line long enough to read', () => {
    const gaps = EVENTS.read.slice(1).map((t, i) => t - EVENTS.read[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1100);
  });

  it('shows every finished state at once under reduced motion', () => {
    expect(sequence(freshSequence(), { type: 'end' }).phases).toEqual(['done', 'done', 'done']);
  });
});

describe('how it starts (b): the section', () => {
  it('is one heading and an ordered list of the three steps; still under reduced motion, so no replay', () => {
    render(<Variant onBeta={() => {}} />);
    expect(screen.getByRole('heading', { level: 2, name: 'From your syllabus to your map.' })).toBeInTheDocument();
    const steps = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(steps).toEqual(STEPS.map((s) => s.words));
    expect(screen.getByRole('list').tagName).toBe('OL');
    expect(screen.getByText(/sample syllabus/)).toBeInTheDocument();
    // vitest.setup.ts: reduced motion is on, so the steps are at their ends
    // and there is nothing to replay.
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
  });
});
