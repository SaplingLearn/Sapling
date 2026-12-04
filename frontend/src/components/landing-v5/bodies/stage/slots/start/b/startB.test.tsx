// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { START_CONCEPT_COUNT, START_COURSE, START_FILES, startGraph } from '@/lib/landing/slots/start-b/upload';
import { EVENTS, STEPS, STEP_MS, rowAt, uploadAt } from './timeline';
import { sequence, type SequenceState } from './useSequence';
import { Variant } from '../B';

const idle = (): SequenceState => ({ phases: ['idle', 'idle', 'idle'], startedAt: [null, null, null] });

describe('how it starts (b): the steps', () => {
  it('says each step in at most eight words', () => {
    for (const s of STEPS) expect(s.words.split(/\s+/).length).toBeLessThanOrEqual(8);
  });

  it('drops the files only after dragging them over the drop area', () => {
    expect(uploadAt(-1)).toEqual({ dragging: false, dropped: false });
    expect(uploadAt(EVENTS.upload[0])).toEqual({ dragging: true, dropped: false });
    expect(uploadAt(Infinity)).toEqual({ dragging: false, dropped: true });
  });

  it('reads every file through its own lines to done, the syllabus last', () => {
    const done = START_FILES.map((_, i) => EVENTS.read.find((t) => rowAt(i, t).status === 'processed') ?? Infinity);
    expect(Math.max(...done)).toBe(done[0]);
    expect(STEP_MS.read).toBeGreaterThan(done[0]);
    START_FILES.forEach((f, i) => {
      expect(rowAt(i, -1).status).toBe('pending');
      expect(rowAt(i, 0)).toEqual({ status: 'uploading', progress: f.progress[0] });
      expect(rowAt(i, Infinity)).toMatchObject({ status: 'processed', summary: f.summary, category: f.category });
    });
  });

  it('only says lines the backend stream sends, or the modal’s own first line', () => {
    const SENT = /^(Starting upload…|Document received\. Processing\.\.\.|Classifying document\.\.\.|Classified as (syllabus|slides)\.|Extracting summary, concepts( and syllabus)? in parallel\.\.\.|Extracted \d+ concept\(s\)\.|Merging concepts into the course graph\.\.\.)$/;
    for (const f of START_FILES) for (const line of f.progress) expect(line).toMatch(SENT);
  });

  it('accepts only the formats the modal does', () => {
    for (const f of START_FILES) expect(f.name).toMatch(/\.(pdf|docx|pptx)$/);
  });

  it('draws the new map with every concept unexplored', () => {
    const { nodes } = startGraph();
    const concepts = nodes.filter((n) => !n.is_subject_root);
    expect(concepts).toHaveLength(START_CONCEPT_COUNT);
    expect(nodes[0].is_subject_root).toBe(true);
    expect(concepts.every((n) => n.mastery_score === 0 && n.mastery_tier === 'unexplored')).toBe(true);
    expect(concepts.map((n) => n.name)).toEqual(START_FILES[0].concepts);
    expect(nodes.every((n) => n.course_id === START_COURSE.course_id)).toBe(true);
  });
});

describe('how it starts (b): the order', () => {
  it('plays a step once it is seen', () => {
    const s = sequence(idle(), { type: 'see', step: 0, now: 5 });
    expect(s.phases).toEqual(['play', 'idle', 'idle']);
    expect(s.startedAt[0]).toBe(5);
    expect(sequence(s, { type: 'see', step: 0, now: 9 })).toBe(s);
  });

  it('finishes every earlier step when a later one is seen', () => {
    const s = sequence(sequence(idle(), { type: 'see', step: 0, now: 0 }), { type: 'see', step: 2, now: 10 });
    expect(s.phases).toEqual(['done', 'done', 'play']);
  });

  it('ends a playing step once, and never replays it', () => {
    const playing = sequence(idle(), { type: 'see', step: 1, now: 0 });
    const done = sequence(playing, { type: 'finish', step: 1 });
    expect(done.phases).toEqual(['done', 'done', 'idle']);
    expect(sequence(done, { type: 'see', step: 1, now: 50 })).toBe(done);
    expect(sequence(done, { type: 'finish', step: 1 })).toBe(done);
  });

  it('shows every finished state at once under reduced motion', () => {
    expect(sequence(idle(), { type: 'end' }).phases).toEqual(['done', 'done', 'done']);
  });
});

describe('how it starts (b): the section', () => {
  it('is one heading and an ordered list of the three steps', () => {
    render(<Variant onBeta={() => {}} />);
    expect(screen.getByRole('heading', { level: 2, name: 'From your first upload to your map.' })).toBeInTheDocument();
    const steps = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(steps).toEqual(STEPS.map((s) => s.words));
    expect(screen.getByRole('list').tagName).toBe('OL');
    expect(screen.getByText(/replay/)).toBeInTheDocument();
  });
});
