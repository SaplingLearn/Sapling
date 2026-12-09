/**
 * The 'stage' body's rules, without a browser: where each step stands on the
 * pinned scroll and when the camera moves, what the stage says about the
 * thread concept (honest about recordings and about a quiz that missed), the
 * stake's days, the pin's CSS twins, the quiz's fit in the shortest frame
 * that pins, the tutor's status line, and where Grow's callout goes.
 */
import { describe, expect, it } from 'vitest';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { STAGE_GUIDE, STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { DIAGONAL_EXCHANGE, STAGE_SESSION } from '@/lib/landing/bodies/stage/sessions';
import { NEXT_CONCEPT_ID, RECORDED_RUN, STEP_LINES, growCallout, growCase, growFoot, growTarget, hasAnswered, nextPick } from '@/lib/landing/bodies/stage/story';
import { SECOND_HOP, stageGraph } from '@/lib/landing/bodies/stage/graphData';
import { tierFor } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { THREAD_SESSIONS } from '@/lib/landing/threadSessions';
import { FIT_DENSITY, FIT_OPTION_GAP, FIT_PARTS, HEAD_SHORT, NAV_CLEAR, PIN_PAD, PIN_PAD_CLASSES, clampFor, partAt, pinnedFrameHeight } from './checkFit';
import { CAMERA_CLOSER, FADED_COURSES, LEAD_NAME, NAMED } from './graphClasses';
import { FRAME_ZONE } from '../../kit/constellationBeats';
import { placeLabel } from './GrowCallout';
import { CROSS } from './handOffTimeline';
import { LOOP_STEPS, MAP_UNZOOM_UP, MAP_ZOOM_AT, PINNED_SCREENS, TRACK_HEIGHT, WARM_AT, fillsAt, lineFor, stepAt, stepStart, zoomedAt } from './steps';
import { lastReplyAt, searchRow, searches } from './useLastReply';
import { HIDE_IF_PINS, PIN_QUERY, SHOW_IF_PINS } from './usePinnedLoop';

describe('the pinned scroll', () => {
  it('holds 3.3 screens, each step 0.6 to 0.8 of one, in a track one screen taller', () => {
    expect(PINNED_SCREENS).toBeCloseTo(3.3, 5);
    for (const s of LOOP_STEPS) {
      expect(s.weight).toBeGreaterThanOrEqual(0.6);
      expect(s.weight).toBeLessThanOrEqual(0.8);
    }
    expect(TRACK_HEIGHT).toBe(`h-[${Math.round((PINNED_SCREENS + 1) * 100)}vh]`);
  });

  it('picks the step and its progress, and fills the underlines behind it', () => {
    expect(stepAt(-1)).toEqual({ index: 0, local: 0 });
    expect(stepAt(0.8).index).toBe(1);
    expect(stepAt(9)).toEqual({ index: 4, local: 1 });
    expect(fillsAt(0.8 + 0.3)).toEqual([1, expect.closeTo(0.5, 9), 0, 0, 0]);
  });

  it('holds the semester past the hand-off’s landing, then moves Map’s camera, and mounts the later views after the move', () => {
    // The semester is the hand-off's picture: it holds, still, through the
    // zone's last stretch and a breath of Map (one picture lands before the
    // next move), then the camera leaves it, and the rest of Map is the
    // course.
    const held = (1 - CROSS[1]) * FRAME_ZONE + MAP_ZOOM_AT * LOOP_STEPS[0].weight;
    expect(held).toBeGreaterThanOrEqual(0.25);
    expect(held).toBeLessThanOrEqual(0.4);
    expect((1 - MAP_ZOOM_AT) * LOOP_STEPS[0].weight).toBeGreaterThanOrEqual(0.65);
    // Ask, Check and Grow mount once the camera has moved, well before Ask.
    expect(WARM_AT).toBeGreaterThan(MAP_ZOOM_AT);
    expect((1 - WARM_AT) * LOOP_STEPS[0].weight).toBeGreaterThanOrEqual(0.5);
  });

  it('leaves MA 242 sooner on the way back up, so the camera is home before the hand-off', () => {
    expect(zoomedAt(0, MAP_ZOOM_AT, 1, false)).toBe(true);
    expect(zoomedAt(0, MAP_ZOOM_AT - 0.01, 1, true)).toBe(false);
    expect(zoomedAt(2, 0, -1, true)).toBe(true);
    // Up: home at MAP_UNZOOM_UP, and not back on MA 242 until the reader turns down again.
    expect(zoomedAt(0, MAP_UNZOOM_UP + 0.01, -1, true)).toBe(true);
    expect(zoomedAt(0, MAP_UNZOOM_UP - 0.01, -1, true)).toBe(false);
    expect(zoomedAt(0, 0.9, -1, false)).toBe(false);
    // A camera move takes 700 ms: going home starts ~0.3 screen before the zone.
    expect(MAP_UNZOOM_UP * LOOP_STEPS[0].weight).toBeGreaterThanOrEqual(0.28);
    expect(MAP_UNZOOM_UP).toBeLessThan(1);
  });

  it('lands a jump just inside its step', () => {
    LOOP_STEPS.forEach((_, i) => expect(stepAt(stepStart(i))).toEqual({ index: i, local: expect.closeTo(0.08, 5) }));
  });
});

describe('the app’s scoring', () => {
  it('moves the concept as the backend’s knowledge tracing does (learning/bkt.py, mc channel, full weight)', () => {
    // learning.bkt.update(p, 'mc', c, learn=last) folded over the answers in
    // question order, from 0.26, rounded to the hundredth: only the last
    // answer takes the learn step (learning.bkt.learn_steps).
    const from = (o: boolean[]) => masteryAfterSubmit(THREAD_START_MASTERY, o);
    expect(from([true, true, false])).toBe(0.47);
    expect(from([true, false, true])).toBe(0.47);
    expect(from([false, true, true])).toBe(0.47);
    expect(from([true, true, true])).toBe(0.95);
    expect(from([true, false, false])).toBe(0.17);
    expect(from([false, true, false])).toBe(0.17);
    expect(from([false, false, true])).toBe(0.17);
    expect(from([false, false, false])).toBe(0.15);
  });

  it('never lands a three-answer quiz back on the opening mastery (hasAnswered compares values)', () => {
    const outcomes = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [4, 2, 1].map((bit) => (n & bit) !== 0));
    outcomes.forEach((o) => expect(hasAnswered(masteryAfterSubmit(THREAD_START_MASTERY, o))).toBe(true));
  });
});

describe('what the stage says', () => {
  it('replays a recorded run scored by the app’s rule: 26% to 47%, struggling to learning', () => {
    expect(RECORDED_RUN.after).toBe(masteryAfterSubmit(THREAD_START_MASTERY, [true, true, false]));
    expect(RECORDED_RUN.after).toBeCloseTo(0.47, 5);
    expect(growTarget(THREAD_START_MASTERY)).toBe(RECORDED_RUN.after);
    expect(growCase(THREAD_START_MASTERY)).toBe('recording');
    expect(growFoot(THREAD_START_MASTERY)).toEqual({
      title: 'Eigenvalues, now learning',
      detail: 'A recorded quiz took it from 26% to 47%',
      actions: ['your-turn'],
    });
  });

  it('names the visitor’s own result once they have one, and points back round the loop when it did not lift a tier', () => {
    const all = masteryAfterSubmit(THREAD_START_MASTERY, [true, true, true]);
    const one = masteryAfterSubmit(THREAD_START_MASTERY, [true, false, false]);
    const none = masteryAfterSubmit(THREAD_START_MASTERY, [false, false, false]);
    expect([all, one, none].every(hasAnswered)).toBe(true);
    expect(growCase(all)).toBe('gained');
    expect(growFoot(all)).toMatchObject({ detail: 'Your quiz took it from 26% to 95%', actions: [] });
    // One right of three: the app lowers the concept, and the page says so.
    expect(growCase(one)).toBe('slipped');
    expect(growFoot(one)).toMatchObject({ title: 'Eigenvalues, still struggling', detail: 'Your quiz took it from 26% to 17%', actions: ['ask-tutor', 'try-again'] });
    expect(growCase(none)).toBe('slipped');
    expect(growFoot(none).detail).toBe('Your quiz took it from 26% to 15%');
    // Up, but inside the tier.
    expect(growCase(0.28)).toBe('raised');
  });

  it('writes the change in sentence case, one line', () => {
    expect(growCallout(THREAD_START_MASTERY).text).toBe('Struggling to learning');
    expect(growCallout(masteryAfterSubmit(THREAD_START_MASTERY, [false, false, false])).text).toBe('Still struggling');
  });

  it('claims nothing the quiz does not do: one short line per step', () => {
    const words = LOOP_STEPS.map((s) => lineFor(s.key)).join(' ');
    expect(words).not.toMatch(/adapt|next question/i);
    expect(STEP_LINES.check).toBe('Quiz yourself, no hints');
    expect(LOOP_STEPS.every((s) => lineFor(s.key).split(' ').length <= 6)).toBe(true);
  });

  it('puts next what Eigenvalues leads to once it has moved up a tier, else Eigenvalues again', () => {
    // The recording, and a quiz that lifted it a tier: Diagonalization.
    for (const m of [THREAD_START_MASTERY, RECORDED_RUN.after]) {
      expect(nextPick(m).id).toBe(NEXT_CONCEPT_ID);
      expect(nextPick(m).title).toBe('Next: Diagonalization');
      expect(nextPick(m).moved).toBe(true);
    }
    // A quiz that left it struggling: it stays first.
    const still = nextPick(THREAD_START_MASTERY + 0.02);
    expect(still.id).toBe(THREAD_CONCEPT_ID);
    expect(still.title).toBe(`Next: ${THREAD_CONCEPT} again`);
    expect(still.moved).toBe(false);
    expect(nextPick(0.1).id).toBe(THREAD_CONCEPT_ID);
  });

  it('runs the week forward: the guide under the stage is Grow’s Saturday, written after the quiz', () => {
    // Grow is Saturday's: the exam is the Tuesday after.
    expect(daysUntil(STAGE_GUIDE.due_date, STAGE_GUIDE_READ_ON)).toBe(3);
    const tierOf = (concept: string) => STAGE_GUIDE.content.sections.find((s) => s.concept === concept)?.tier;
    expect(tierOf(THREAD_CONCEPT)).toBe(tierFor(RECORDED_RUN.after));
    expect(STAGE_GUIDE.mastery[THREAD_CONCEPT]).toBe('learning');
    expect(STAGE_GUIDE.bars.find((b) => b.title.startsWith(THREAD_CONCEPT))?.tier).toBe('learning');
    // Once the visitor has a result, the guide has the concept where Grow left it.
    expect(stageGuide(0.2).mastery[THREAD_CONCEPT]).toBe('struggling');
    expect(stageGuide(0.97).mastery[THREAD_CONCEPT]).toBe('mastered');
    // A formula never breaks in the middle.
    expect(STAGE_GUIDE.content.takeaways.join(' ')).toContain('det(A\u00a0−\u00a0λI)\u00a0=\u00a00');
  });
});

describe('the graph’s presentation', () => {
  it('names real nodes and courses of the sample semester in its selectors', () => {
    expect(NAMED.concept).toBe(THREAD_CONCEPT_ID);
    expect(LEAD_NAME).toContain(`"${THREAD_CONCEPT_ID}"`);
    const courses = [...new Set(SAMPLE_GRAPH.nodes.map((n) => n.course_id))].sort();
    expect([...NAMED.courses].sort()).toEqual(courses);
    for (const c of NAMED.courses) {
      // While the camera is on a course, every node not of it leaves.
      expect(FADED_COURSES).toContain(`data-[course=${c}]:[&_[data-testid=graph-node]:not([data-node-id*=${c}])]:!opacity-0`);
      // A course's node ids all name it.
      for (const n of SAMPLE_GRAPH.nodes.filter((x) => x.course_id === c)) expect(n.id).toContain(c);
    }
    expect(CAMERA_CLOSER).toContain(`data-[course=${THREAD_COURSE_ID}]`);
  });

  it('never writes an underscore inside a selector value (Tailwind reads it as a space)', () => {
    const values = [FADED_COURSES, LEAD_NAME].join(' ').match(/\[data-[a-z-]+[$^*]?=("[^"]*"|[^\]]*)\]/g) ?? [];
    expect(values.length).toBeGreaterThan(5);
    for (const v of values) expect(v).not.toContain('_');
  });
});

describe('the graph’s views', () => {
  it('draws the semester, one course, or the concept’s neighbourhood, never the same picture twice', () => {
    const semester = stageGraph('semester', 0.26);
    const course = stageGraph('course', 0.26);
    const near = stageGraph('neighbourhood', 0.26);
    expect(semester.nodes.length).toBeGreaterThan(course.nodes.length);
    expect(course.nodes.length).toBeGreaterThan(near.nodes.length);
    expect(near.nodes.some((n) => n.is_subject_root)).toBe(false);
    // Eigenvalues, its three neighbours, and one concept further out on two
    // sides, each a real neighbour of one of them; never the whole course.
    expect(near.nodes).toHaveLength(6);
    const touches = (a: string, b: string) => SAMPLE_GRAPH.edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
    const first = near.nodes.filter((n) => n.id !== THREAD_CONCEPT_ID && touches(n.id, THREAD_CONCEPT_ID)).map((n) => n.id);
    expect(first).toHaveLength(3);
    for (const id of SECOND_HOP) {
      expect(touches(id, THREAD_CONCEPT_ID)).toBe(false);
      expect(first.some((f) => touches(f, id))).toBe(true);
    }
    expect(course.nodes.filter((n) => !n.is_subject_root).length).toBeGreaterThan(near.nodes.length);
    for (const g of [semester, course, near]) {
      expect(g.nodes.find((n) => n.id === THREAD_CONCEPT_ID)?.mastery_score).toBe(0.26);
      const ids = new Set(g.nodes.map((n) => n.id));
      for (const e of g.edges) expect(ids.has(e.source) && ids.has(e.target)).toBe(true);
    }
  });
});

describe('the pin', () => {
  it('asks the same question in CSS as in script, motion allowed', () => {
    const condition = PIN_QUERY.replace(/\s+/g, '').replace(/\)and\(/g, ')_and_(');
    expect(HIDE_IF_PINS).toContain(`[@media${condition}_and_(prefers-reduced-motion:no-preference)]:hidden`);
    expect(SHOW_IF_PINS).toContain(`[@media${condition}_and_(prefers-reduced-motion:no-preference)]:block`);
  });

  it('keeps the frame clear of the page’s bar, whose height is 80 to 88 px', () => {
    expect(PIN_PAD.top[0]).toBe(NAV_CLEAR);
    expect(NAV_CLEAR).toBeGreaterThanOrEqual(88 + 12);
    expect(PIN_PAD_CLASSES).toContain(`pt-[clamp(${PIN_PAD.top[0]}px,_${PIN_PAD.top[1]}svh,_${PIN_PAD.top[2]}px)]`);
    expect(PIN_PAD_CLASSES).toContain(`pb-[clamp(${PIN_PAD.bottom[0]}px,_${PIN_PAD.bottom[1]}svh,_${PIN_PAD.bottom[2]}px)]`);
  });

  it('fits the quiz, answered wrong, in the shortest frame that pins', () => {
    for (const part of Object.keys(FIT_PARTS) as (keyof typeof FIT_PARTS)[]) {
      expect(`${FIT_DENSITY} ${FIT_OPTION_GAP}`).toContain(clampFor(part));
    }
    // The shortest window that pins: 680 px tall.
    const h = pinnedFrameHeight(680);
    // Padding, header, a two-line stem with its margins, four rows, the
    // verdict card (two lines of explanation), the least grow, the footer.
    const need = (f: number) => 2 * partAt('padY', f) + 30 + 2 * partAt('stemMargin', f) + partAt('stemMin', f) + 4 * 56 + 3 * partAt('optionGap', f) + partAt('feedbackTop', f) + 96 + 12 + 48;
    expect(need(h)).toBeLessThanOrEqual(h);
    // And the shortest window with the section's opening over the stage.
    expect(need(pinnedFrameHeight(HEAD_SHORT + 1))).toBeLessThanOrEqual(pinnedFrameHeight(HEAD_SHORT + 1));
    // And in every frame up to the tallest.
    for (let f = h; f <= 820; f += 10) expect(need(f)).toBeLessThanOrEqual(f);
  });
});

describe('the tutor’s replay', () => {
  it('searches the course files only before a reply that draws on them, in the real trail’s words', () => {
    expect(searches(STAGE_SESSION.turns[lastReplyAt(STAGE_SESSION.turns)].text)).toBe(true);
    expect(searches('Yes. A matrix that is not diagonal needs a method.')).toBe(false);
    expect(searchRow(false)).toMatchObject({ kind: 'files', status: 'running', label: 'Searching your course files' });
    expect(searchRow(true)).toMatchObject({ kind: 'files', status: 'done', label: 'Searched your course files', count: 1, detail: '1 file' });
  });

  it('opens on everything but the tutor’s last reply', () => {
    const at = lastReplyAt(STAGE_SESSION.turns);
    expect(STAGE_SESSION.turns[at].role).toBe('assistant');
    expect(STAGE_SESSION.turns.slice(at + 1).every((t) => t.role === 'user')).toBe(true);
  });

  it('replays the kit’s Expository session, a question longer and ending on the kit’s reply', () => {
    const kit = THREAD_SESSIONS.find((x) => x.id === 'expository')!;
    expect(STAGE_SESSION.turns.at(-1)).toEqual(kit.turns.at(-1));
    expect(STAGE_SESSION.turns.length - kit.turns.length).toBe(DIAGONAL_EXCHANGE.length);
    // Turns alternate, the student and the tutor.
    STAGE_SESSION.turns.slice(1).forEach((t, i) => expect(t.role).not.toBe(STAGE_SESSION.turns[i].role));
  });
});

describe('Grow’s callout', () => {
  const lane = { left: 0, top: 0, right: 600, bottom: 400 };
  const node = { left: 290, top: 190, right: 310, bottom: 210 };
  const own = { left: 260, top: 185, right: 340, bottom: 235 };

  it('keeps clear of a link it could cover, and of the lane’s edge', () => {
    // A link running out to the right of the node, through the first choice.
    const link = { x1: 300, y1: 200, x2: 600, y2: 200 };
    const { x, y } = placeLabel(lane, node, own, [], [link], 160, 32);
    const box = { left: x, top: y, right: x + 160, bottom: y + 32 };
    expect(box.top > 200 || box.bottom < 200 || box.right < 300).toBe(true);
    expect(box.left).toBeGreaterThanOrEqual(10);
    expect(box.right).toBeLessThanOrEqual(590);
  });

  it('never covers the concept itself or its name', () => {
    const { x, y } = placeLabel(lane, node, own, [], [], 160, 32);
    const box = { left: x, top: y, right: x + 160, bottom: y + 32 };
    const clear = box.right <= own.left || box.left >= own.right || box.bottom <= own.top || box.top >= own.bottom;
    expect(clear).toBe(true);
  });
});
