// @vitest-environment jsdom
/**
 * The 'play' workspace does what its one sentence says: picking a concept
 * (a chip, or a click on its node) shows that concept's replay and quiz,
 * an answer moves the concept's node on the graph, and a concept with no
 * recording says so. Focus goes where a control sends the visitor. The
 * graph and the chat panel are stood in for (their
 * own suites cover them); what is tested is the wiring between them.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { GraphNode } from '@/lib/data';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { getMasteries, resetMastery } from '@/lib/landing/bodies/play/mastery';

vi.mock('@/components/graph/KnowledgeGraph', () => ({
  KnowledgeGraph: ({ nodes, highlightId }: { nodes: GraphNode[]; highlightId?: string }) => (
    <div data-testid="stub-graph" data-highlight={highlightId}>
      {nodes.map((n) => (
        <span key={n.id} data-testid="graph-node" data-node-id={n.id} data-tier={n.mastery_tier} data-color={n.color}>{n.name}</span>
      ))}
    </div>
  ),
}));
vi.mock('@/components/chat/ChatPanel', () => ({
  ChatPanel: ({ header, messages, placeholder }: { header: React.ReactNode; messages: { id: string; content: string }[]; placeholder: string }) => (
    <div>
      {header}
      {messages.map((m) => <p key={m.id}>{m.content}</p>)}
      <p>{placeholder}</p>
    </div>
  ),
}));

import { Workspace } from './Workspace';

afterEach(() => {
  cleanup();
  resetMastery();
});

const shownPanel = () => {
  const panes = [...document.getElementById('landing-play-panel')!.children].filter((p) => !p.hasAttribute('aria-hidden'));
  expect(panes).toHaveLength(1);
  return panes[0] as HTMLElement;
};
/** The pane's own text (a tutor pane also holds an unseen copy of its
 *  finished session, which reserves its height). */
const inPane = (text: string | RegExp) => within(shownPanel()).getAllByText(text)[0];
const graphNode = async (id: string) => (await screen.findAllByTestId('graph-node')).find((n) => n.getAttribute('data-node-id') === id)!;

describe('the play workspace', () => {
  it('opens on Eigenvalues: its chip pressed, its node ringed, its recorded session shown as a replay', async () => {
    render(<Workspace />);
    expect(screen.getByRole('group', { name: 'Sample semester' })).toBeTruthy();
    const chip = await screen.findByTestId('landing-play-concept-sample-ma242');
    expect(chip.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radiogroup', { name: 'Concept' })).toBeTruthy();
    expect((await screen.findByTestId('stub-graph')).getAttribute('data-highlight')).toBe('sample-ma242:Eigenvalues');
    expect(inPane('Recorded Socratic session')).toBeTruthy();
    expect(inPane('A recorded session, replayed')).toBeTruthy();
  });

  it('a right answer in the quiz moves the concept’s node on the graph', async () => {
    render(<Workspace />);
    expect((await graphNode('sample-ma242:Eigenvalues')).getAttribute('data-tier')).toBe('struggling');
    fireEvent.click(screen.getByTestId('landing-play-tab-quiz'));
    const quiz = shownPanel();
    fireEvent.click(within(quiz).getByText('The factor that A scales v by'));
    fireEvent.click(within(quiz).getByTestId('landing-play-primary'));
    expect(within(quiz).getByTestId('landing-play-change').textContent).toBe('Eigenvalues: up to Learning, 46%. Next question: Medium.');
    expect(getMasteries().get('sample-ma242:Eigenvalues')).toBe(0.46);
    expect((await graphNode('sample-ma242:Eigenvalues')).getAttribute('data-tier')).toBe('learning');
  });

  it('the chips are one radio group: arrows move the choice and the focus', async () => {
    render(<Workspace />);
    const first = await screen.findByTestId('landing-play-concept-sample-ma242');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const avl = screen.getByTestId('landing-play-concept-sample-cs112');
    expect(avl.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(avl);
    expect(screen.getByTestId('stub-graph').getAttribute('data-highlight')).toBe('sample-cs112:AVL rotations');
    expect(first.tabIndex).toBe(-1);
    expect(avl.tabIndex).toBe(0);
  });

  it('names the tutor’s concept as a heading, and mounts every concept’s panes from the start', async () => {
    render(<Workspace />);
    await screen.findByTestId('stub-graph');
    expect(within(shownPanel()).getByRole('heading', { level: 3, name: /Eigenvalues/ })).toBeTruthy();
    // A tutor and a quiz pane per concept, so the wide panel holds the
    // tallest of them from arrival.
    expect(document.getElementById('landing-play-panel')!.children).toHaveLength(6);
  });

  it('reads in the wide layout’s order: chips, graph, toggle, panel', async () => {
    render(<Workspace />);
    const graph = await screen.findByTestId('stub-graph');
    const order = [
      screen.getByRole('radiogroup', { name: 'Concept' }),
      graph,
      screen.getByTestId('landing-play-tab-tutor'),
      document.getElementById('landing-play-panel')!,
    ];
    order.slice(1).forEach((el, i) => {
      expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('below lg, a quiz brings the graph above the question and holds it there; the tutor keeps it under the panel', async () => {
    render(<Workspace />);
    await screen.findByTestId('stub-graph');
    // The graph's column: its lane, then the canvas in it.
    const lane = screen.getByTestId('landing-play-graph').parentElement!.parentElement!;
    expect(lane.className).toContain('max-lg:order-5');
    fireEvent.click(screen.getByTestId('landing-play-tab-quiz'));
    expect(lane.className).toContain('max-lg:order-3');
    expect(lane.className).toContain('max-lg:sticky');
  });

  it('draws every course hub in the one hub colour, never a tier’s', async () => {
    render(<Workspace />);
    const hubs = (await screen.findAllByTestId('graph-node')).filter((n) => n.getAttribute('data-node-id')!.startsWith('subject_root__'));
    expect(hubs).toHaveLength(3);
    hubs.forEach((h) => expect(h.getAttribute('data-color')).toBe(MASTERY_PALETTE.hub));
  });

  it('“Answer its quiz” is there from arrival: it opens the quiz and hands focus to the question', async () => {
    render(<Workspace />);
    await screen.findByTestId('stub-graph');
    fireEvent.click(within(shownPanel()).getByTestId('landing-play-to-quiz'));
    expect(screen.getByTestId('landing-play-tab-quiz').getAttribute('aria-pressed')).toBe('true');
    const stem = document.getElementById('landing-play-stem-sample-ma242')!;
    expect(document.activeElement).toBe(stem);
    expect(within(shownPanel()).getByRole('radiogroup', { name: stem.textContent! })).toBeTruthy();
  });

  it('“Start again” keeps the visitor’s progress on the graph', async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByTestId('landing-play-tab-quiz'));
    const quiz = shownPanel();
    const primary = () => within(quiz).getByTestId('landing-play-primary');
    for (let i = 0; i < 3; i++) {
      fireEvent.click(within(quiz).getByTestId('landing-play-option-A'));
      fireEvent.click(primary());
      expect(within(quiz).getByTestId('landing-play-change')).toBeTruthy();
      fireEvent.click(primary());
    }
    expect(primary().textContent).toBe('Submit');
    // Wrong, wrong, right from 31%: the run ends at 36%, and so does the restart.
    const after = getMasteries().get('sample-ma242:Eigenvalues')!;
    expect(after).toBe(0.36);
    expect(quiz.textContent).toContain('Eigenvalues is Struggling, at 36%.');
    expect((await graphNode('sample-ma242:Eigenvalues')).getAttribute('data-tier')).toBe(tierFor(after));
  });

  it('a chip picks another concept, with its own session, and keeps the tab', async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByTestId('landing-play-tab-quiz'));
    fireEvent.click(screen.getByTestId('landing-play-concept-sample-cs112'));
    expect(screen.getByTestId('stub-graph').getAttribute('data-highlight')).toBe('sample-cs112:AVL rotations');
    expect(within(shownPanel()).getByText(/In an AVL tree/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('landing-play-tab-tutor'));
    expect(inPane('Recorded Teach-back session')).toBeTruthy();
  });

  it('a click on a concept with no recording says so honestly, and offers the way back', async () => {
    render(<Workspace />);
    fireEvent.click(await graphNode('sample-ma242:Determinants'));
    const other = within(shownPanel()).getByTestId('landing-play-other');
    expect(other.textContent).toContain('no recorded session');
    expect(other.textContent).toContain('Leads to');
    fireEvent.click(within(other).getByRole('button', { name: 'Back to Eigenvalues' }));
    expect(inPane('Recorded Socratic session')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('landing-play-concept-sample-ma242'));
  });
});
