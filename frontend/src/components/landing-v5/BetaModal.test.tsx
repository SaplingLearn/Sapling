// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';


import { BetaModal } from './BetaModal';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderModal(props: Partial<React.ComponentProps<typeof BetaModal>> = {}) {
  const handlers = { onEmail: vi.fn(), onSubscribe: vi.fn(), onClose: vi.fn() };
  render(<BetaModal open email="" subscribed={false} subscribing={false} error={null} {...handlers} {...props} />);
  return handlers;
}

describe('BetaModal', () => {
  it('opens on the form beside the knowledge graph, with no perks list and no made-up user', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Join the waitlist');
    expect(dialog.getAttribute('aria-labelledby')).toBe(screen.getByRole('heading', { level: 1 }).id);
    expect(screen.getByLabelText('Email address')).toBeTruthy();
    expect(screen.queryByText('New features first')).toBeNull();
    expect(screen.getAllByTestId('waitlist-art').length).toBeGreaterThan(0);
    expect(dialog.textContent).not.toContain('Alex Kim');
  });

  it('checks the address before subscribing', () => {
    const { onSubscribe } = renderModal({ email: 'andres@bu' });
    fireEvent.click(screen.getByRole('button', { name: 'Join the waitlist' }));
    expect(screen.getByRole('alert').textContent).toContain('Enter a valid email');
    expect(screen.getByLabelText('Email address').getAttribute('aria-invalid')).toBe('true');
    expect(onSubscribe).not.toHaveBeenCalled();
  });

  it('subscribes a valid address, and shows the server error when there is one', () => {
    const { onSubscribe } = renderModal({ email: 'nina@bu.edu', error: 'That address does not look right.' });
    expect(screen.getByRole('alert').textContent).toContain('That address does not look right.');
    fireEvent.click(screen.getByRole('button', { name: 'Join the waitlist' }));
    expect(onSubscribe).toHaveBeenCalledTimes(1);
  });

  it('shows a busy button while subscribing', () => {
    renderModal({ email: 'nina@bu.edu', subscribing: true });
    const button = screen.getByRole('button', { name: 'Joining…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('keeps the dialog and swaps the form for what happens next, focusing the close button', () => {
    vi.useFakeTimers();
    const { onClose } = renderModal({ email: ' nina@bu.edu ', subscribed: true });
    act(() => { vi.advanceTimersByTime(100); });
    const dialog = screen.getByRole('dialog');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe("You're on the waitlist");
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(screen.getByTestId('beta-success').textContent).toContain("We'll email nina@bu.edu when your spot opens.");
    expect(screen.getByRole('region', { name: 'What happens next' })).toBeTruthy();
    expect(screen.queryByLabelText('Email address')).toBeNull();
    const done = screen.getByTestId('beta-success-close');
    expect(document.activeElement).toBe(done);
    fireEvent.click(done);
    act(() => { vi.advanceTimersByTime(250); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says what happens next even without an address', () => {
    renderModal({ subscribed: true });
    expect(screen.getByTestId('beta-success').textContent).toContain("We'll email you when your spot opens.");
  });

  it('fits what an on-screen keyboard leaves visible, and brings the field back into view', () => {
    // jsdom has no visualViewport: a stand-in that the test resizes as a keyboard would.
    const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    try {
      renderModal();
      const input = screen.getByLabelText('Email address');
      input.focus();
      const backdrop = screen.getByRole('dialog').parentElement as HTMLElement;
      expect(backdrop.style.height).toBe('');
      const graphs = screen.getAllByTestId('waitlist-art').length;

      act(() => {
        vv.height = 340;
        vv.offsetTop = 12;
        vv.dispatchEvent(new Event('resize'));
      });
      expect(backdrop.style.height).toBe('340px');
      expect(backdrop.style.top).toBe('12px');
      expect(screen.getByRole('dialog').style.maxHeight).toBe('316px');
      // The phone's small graph steps aside; the wide panel's stays.
      expect(screen.getAllByTestId('waitlist-art').length).toBe(graphs - 1);
      expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });

      act(() => {
        vv.height = window.innerHeight;
        vv.offsetTop = 0;
        vv.dispatchEvent(new Event('resize'));
      });
      expect(backdrop.style.height).toBe('');
      expect(screen.getAllByTestId('waitlist-art').length).toBe(graphs);
    } finally {
      // @ts-expect-error -- removing the stand-in
      delete window.visualViewport;
      // @ts-expect-error -- jsdom has none of its own
      delete Element.prototype.scrollIntoView;
    }
  });

  it('does not take a pinch zoom for a keyboard', () => {
    const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    try {
      renderModal();
      const backdrop = screen.getByRole('dialog').parentElement as HTMLElement;
      const graphs = screen.getAllByTestId('waitlist-art').length;
      act(() => {
        vv.scale = 2;
        vv.height = window.innerHeight / 2;
        vv.offsetTop = 100;
        vv.dispatchEvent(new Event('resize'));
      });
      expect(backdrop.style.height).toBe('');
      expect(screen.getAllByTestId('waitlist-art').length).toBe(graphs);
    } finally {
      // @ts-expect-error -- removing the stand-in
      delete window.visualViewport;
    }
  });
});
