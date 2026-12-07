// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GradescopeSyncModal } from './GradescopeSyncModal';
import { getGradescopeStatus, listGradescopeCourses, listGradescopeLinks, syncGradescopeCourse, connectGradescopeViaBuSso, saveGradescopeCredentials, deleteGradescopeCredentials } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  getGradescopeStatus: vi.fn(), saveGradescopeCredentials: vi.fn(),
  connectGradescopeViaBuSso: vi.fn(), listGradescopeCourses: vi.fn(),
  listGradescopeLinks: vi.fn(), linkGradescopeCourse: vi.fn(),
  syncGradescopeCourse: vi.fn(), deleteGradescopeCredentials: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(listGradescopeCourses).mockResolvedValue({ courses: [{
    id: '123', name: 'CS101', full_name: 'Intro to CS', semester: 'Fall', year: '2025', num_assignments: '1',
  }] });
  vi.mocked(getGradescopeStatus).mockResolvedValue({
    has_credentials: true, auth_mode: 'cookies', last_synced_at: null,
  });
  vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [{
    id: 'link', sapling_course_id: 'c1', gradescope_course_id: '123', last_synced_at: null,
  }] });
});

afterEach(() => { cleanup(); vi.resetAllMocks(); });

/** The typed rejection routes/gradescope.py answers for stored creds (#770). */
function gsReauth(detail: string) {
  return Object.assign(new Error(JSON.stringify({ detail })), {
    status: 409, code: 'gradescope_reauth_required',
  });
}

it('verifies a Gradescope account from cookies without a Sapling course', async () => {
  vi.mocked(getGradescopeStatus).mockResolvedValueOnce({
    has_credentials: false, auth_mode: null, last_synced_at: null,
  });
  vi.mocked(saveGradescopeCredentials).mockResolvedValue({ ok: true });
  const user = userEvent.setup();
  render(<GradescopeSyncModal open userId="u1" onClose={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: /Session cookies/ }));
  await user.type(screen.getByLabelText(/_gradescope_session/), 'mock-session');
  await user.click(screen.getByRole('button', { name: 'Verify & connect' }));

  expect(await screen.findByText(/account is verified with 1 student course/)).toBeInTheDocument();
  expect(listGradescopeCourses).toHaveBeenCalledWith('u1');
  expect(listGradescopeLinks).not.toHaveBeenCalled();
  expect(syncGradescopeCourse).not.toHaveBeenCalled();
});

it('shows the Gradescope login redirect when cookie verification fails', async () => {
  const detail = 'Gradescope redirected to sign-in. The cookie may be expired or incomplete. ' +
    'Copy the full value from the signed-in Gradescope tab.';
  vi.mocked(saveGradescopeCredentials).mockRejectedValue(
    Object.assign(new Error(JSON.stringify({ detail })), { status: 422 }),
  );
  const user = userEvent.setup();
  render(<GradescopeSyncModal open reconnect userId="u1" onClose={vi.fn()} />);

  await user.click(await screen.findByRole('button', { name: /Session cookies/ }));
  await user.type(screen.getByLabelText(/_gradescope_session/), 'mock-session');
  await user.click(screen.getByRole('button', { name: 'Verify & connect' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
});

describe('Gradescope sync results', () => {
  it('returns to sign-in when a session expires during sync', async () => {
    vi.mocked(syncGradescopeCourse).mockRejectedValue(gsReauth('Gradescope session expired.'));
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Connect Gradescope')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Gradescope session expired.');
  });

  it('opens an already-linked course without a live Gradescope login', async () => {
    // Every course listing is a full Gradescope login + scrape on a 10/5min
    // budget; Sync logs in anyway, so opening the dialog must not.
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Sync now' })).toBeInTheDocument();
    expect(listGradescopeCourses).not.toHaveBeenCalled();
  });

  it('lets an existing link select a different course without deleting credentials', async () => {
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Change course' }));
    expect(await screen.findByText('Pick the matching Gradescope course')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /CS101/ })).toBeInTheDocument();
    expect(listGradescopeCourses).toHaveBeenCalledTimes(1);
  });

  it('sends an ambiguous sync to the course picker instead of retrying it', async () => {
    vi.mocked(syncGradescopeCourse).mockRejectedValue(Object.assign(
      new Error('{"detail":"Multiple Gradescope links match this course. Select a semester and reconnect the course."}'),
      { status: 409 },
    ));
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Pick the matching Gradescope course')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Multiple Gradescope links match this course.');
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
    expect(syncGradescopeCourse).toHaveBeenCalledTimes(1);
  });

  it('asks for reconnection when saved credentials no longer authenticate', async () => {
    vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [] });
    vi.mocked(listGradescopeCourses).mockRejectedValue(gsReauth('Session expired'));
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    expect(await screen.findByText('Connect Gradescope')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Session expired');
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
  });

  it('opens the sign-in choices directly when reconnecting an existing account', async () => {
    render(<GradescopeSyncModal open reconnect userId="u1" onClose={vi.fn()} />);
    expect(await screen.findByText('Connect Gradescope')).toBeInTheDocument();
    expect(getGradescopeStatus).not.toHaveBeenCalled();
  });

  it('shows partial failure and lets the user retry in the same semester', async () => {
    vi.mocked(syncGradescopeCourse)
      .mockResolvedValueOnce({ inserted: 1, updated: 0, skipped: 0, failed: 1 })
      .mockResolvedValueOnce({ inserted: 1, updated: 1, skipped: 0, failed: 0 });
    const onSynced = vi.fn();
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" semester="Fall 2025" onClose={vi.fn()} onSynced={onSynced} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Sync needs attention')).toBeInTheDocument();
    expect(screen.queryByText('Sync complete')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry sync' }));
    expect(await screen.findByText('Sync complete')).toBeInTheDocument();
    expect(listGradescopeLinks).toHaveBeenCalledWith('u1', 'Fall 2025');
    expect(syncGradescopeCourse).toHaveBeenLastCalledWith('u1', 'c1', 'Fall 2025', expect.objectContaining({ onPending: expect.any(Function) }));
    expect(onSynced).toHaveBeenCalledTimes(2);
  });

  it('surfaces a failed import without displaying raw JSON or success', async () => {
    vi.mocked(syncGradescopeCourse).mockRejectedValue(new Error('{"detail":"No assignments could be saved."}'));
    const onSynced = vi.fn();
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} onSynced={onSynced} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No assignments could be saved.'));
    expect(screen.getByRole('alert').textContent).not.toContain('{');
    expect(onSynced).not.toHaveBeenCalled();
  });

  it('retries a temporary outage without asking for replacement credentials', async () => {
    vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [] });
    vi.mocked(listGradescopeCourses).mockRejectedValueOnce(Object.assign(new Error('Gradescope unavailable'), { status: 502 }));
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Retry connection' }));
    expect(await screen.findByText('Pick the matching Gradescope course')).toBeInTheDocument();
    expect(saveGradescopeCredentials).not.toHaveBeenCalled();
  });

  it('ignores a previous semester lookup after the dialog changes semester', async () => {
    let resolveOld!: (value: Awaited<ReturnType<typeof listGradescopeLinks>>) => void;
    vi.mocked(listGradescopeLinks)
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ links: [] });
    const onClose = vi.fn();
    const { rerender } = render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" semester="Fall 2025" onClose={onClose} />);
    await waitFor(() => expect(listGradescopeLinks).toHaveBeenCalledWith('u1', 'Fall 2025'));
    rerender(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" semester="Spring 2026" onClose={onClose} />);
    expect(await screen.findByText('Pick the matching Gradescope course')).toBeInTheDocument();
    await act(async () => resolveOld({ links: [{ id: 'old', sapling_course_id: 'c1', gradescope_course_id: '123', last_synced_at: null }] }));
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
    expect(screen.getByText('Pick the matching Gradescope course')).toBeInTheDocument();
  });

  it('does not report a completed sync into a closed and reopened dialog', async () => {
    let resolveSync!: (value: Awaited<ReturnType<typeof syncGradescopeCourse>>) => void;
    vi.mocked(syncGradescopeCourse).mockImplementation(() => new Promise(resolve => { resolveSync = resolve; }));
    const onSynced = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    const props = { userId: 'u1', saplingCourseId: 'c1', onSynced, onClose };
    const { rerender } = render(<GradescopeSyncModal {...props} open />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    rerender(<GradescopeSyncModal {...props} open={false} />);
    rerender(<GradescopeSyncModal {...props} open />);
    await screen.findByRole('button', { name: 'Sync now' });
    await act(async () => resolveSync({ inserted: 1, updated: 0, skipped: 0, failed: 0 }));
    expect(onSynced).not.toHaveBeenCalled();
    expect(screen.queryByText('Sync complete')).not.toBeInTheDocument();
  });

  it('says a queued sync is still running, lets the dialog close, and refreshes when it ends', async () => {
    // #116: a queued sync past the server's wait answers 202; the API helper
    // reports it (onPending) and polls the status route for the outcome.
    let resolveSync!: (value: Awaited<ReturnType<typeof syncGradescopeCourse>>) => void;
    vi.mocked(syncGradescopeCourse).mockImplementation((_u, _c, _s, options) => {
      options?.onPending?.();
      return new Promise(resolve => { resolveSync = resolve; });
    });
    const onSynced = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={onClose} onSynced={onSynced} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Still syncing/);
    expect(screen.getByRole('button', { name: 'Syncing…' })).toBeDisabled();
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toBeEnabled();
    await user.click(close);
    expect(onClose).toHaveBeenCalledOnce();
    await act(async () => resolveSync({ inserted: 2, updated: 0, skipped: 0, failed: 0 }));
    expect(await screen.findByText('Sync complete')).toBeInTheDocument();
    expect(onSynced).toHaveBeenCalledOnce();
  });

  it('refreshes the gradebook for a pending sync that ends after the dialog closed', async () => {
    let resolveSync!: (value: Awaited<ReturnType<typeof syncGradescopeCourse>>) => void;
    vi.mocked(syncGradescopeCourse).mockImplementation((_u, _c, _s, options) => {
      options?.onPending?.();
      return new Promise(resolve => { resolveSync = resolve; });
    });
    const onSynced = vi.fn();
    const props = { userId: 'u1', saplingCourseId: 'c1', onSynced, onClose: vi.fn() };
    const user = userEvent.setup();
    const { rerender } = render(<GradescopeSyncModal {...props} open />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    await screen.findByRole('status');
    rerender(<GradescopeSyncModal {...props} open={false} />);
    await act(async () => resolveSync({ inserted: 1, updated: 0, skipped: 0, failed: 0 }));
    expect(onSynced).toHaveBeenCalledOnce();
  });

  it('keeps focus in the dialog and restores it when closing', async () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { unmount } = render(<GradescopeSyncModal open reconnect userId="u1" onClose={onClose} />);
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    cancel.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: /BU SSO \+ Duo/ })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('labels BU credentials and prevents a second SSO submit while waiting', async () => {
    vi.mocked(connectGradescopeViaBuSso).mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    render(<GradescopeSyncModal open reconnect userId="u1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /BU SSO \+ Duo/ }));
    await user.type(screen.getByLabelText('BU username'), 'student');
    await user.type(screen.getByLabelText('BU password'), 'test-password');
    await user.dblClick(screen.getByRole('button', { name: 'Sign in & send Duo push' }));
    expect(await screen.findByText('Waiting for Duo approval')).toBeInTheDocument();
    expect(connectGradescopeViaBuSso).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'a Duo timeout whose detail carries the page dump',
      408,
      "Stuck on Shibboleth after Duo for 120s. page=https://shib.bu.edu/idp title='Duo' elements=[input[name='j_username' type='text']]",
      "Duo push wasn't approved in time. Tap Approve quickly when your phone buzzes.",
    ],
    [
      'an SSO failure whose detail is a page dump',
      422,
      "SSO ended at an unexpected URL: https://example.edu/x. page=https://example.edu/x title='Oops' elements=[a[text='Help' href='']]",
      'BU sign-in failed. Try again, or connect with session cookies instead.',
    ],
    [
      'a wrong BU password',
      422,
      'BU login failed — username or password is incorrect.',
      'BU login failed. Username or password is incorrect.',
    ],
  ])('explains %s in BU SSO terms, not Sapling-session terms', async (_case, status, detail, copy) => {
    vi.mocked(connectGradescopeViaBuSso).mockRejectedValue(
      Object.assign(new Error(JSON.stringify({ detail })), {
        status, ...(status === 422 ? { code: 'gradescope_auth_failed' } : {}),
      }),
    );
    const user = userEvent.setup();
    render(<GradescopeSyncModal open reconnect userId="u1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /BU SSO \+ Duo/ }));
    await user.type(screen.getByLabelText('BU username'), 'student');
    await user.type(screen.getByLabelText('BU password'), 'test-password');
    await user.click(screen.getByRole('button', { name: 'Sign in & send Duo push' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(copy);
    expect(screen.getByRole('alert')).not.toHaveTextContent('Your session expired');
  });

  it('leaves a Sapling 401 to the session handling instead of asking for Gradescope sign-in', async () => {
    // #770: a 401 means Sapling's own session expired. Sending the student to
    // the Gradescope sign-in choices for it was the wrong remedy.
    vi.mocked(syncGradescopeCourse).mockRejectedValue(
      Object.assign(new Error('{"detail":"Not authenticated"}'), { status: 401 }),
    );
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Not authenticated'));
    expect(screen.queryByText('Connect Gradescope')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument();
  });

  it('goes straight to reconnecting when the saved sign-in is already known to be rejected', async () => {
    vi.mocked(getGradescopeStatus).mockResolvedValue({
      has_credentials: true, auth_mode: 'cookies', last_synced_at: null,
      state: 'needs_reauth', needs_reauth: true, connected: false,
    });
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    expect(await screen.findByText('Connect Gradescope')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Reconnect');
    expect(syncGradescopeCourse).not.toHaveBeenCalled();
  });

  it('lets only the newest state load decide the stage', async () => {
    // StrictMode runs the open effect twice, so two refreshState calls race.
    // The older answer (linked, ready to sync) must not override the newer
    // one (disconnected) when it lands last.
    let resolveOld!: (value: Awaited<ReturnType<typeof getGradescopeStatus>>) => void;
    vi.mocked(getGradescopeStatus)
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ has_credentials: false, auth_mode: null, last_synced_at: null });
    render(
      <React.StrictMode>
        <GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />
      </React.StrictMode>,
    );
    expect(await screen.findByText('Connect Gradescope')).toBeInTheDocument();
    await act(async () => resolveOld({ has_credentials: true, auth_mode: 'cookies', last_synced_at: null }));
    expect(screen.getByText('Connect Gradescope')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
    expect(listGradescopeLinks).not.toHaveBeenCalled();
  });

  it('cannot remove credentials while a sync is running', async () => {
    vi.mocked(syncGradescopeCourse).mockImplementation(() => new Promise(() => {}));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<GradescopeSyncModal open userId="u1" saplingCourseId="c1" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));
    const reset = screen.getByRole('button', { name: 'Use different account' });
    expect(reset).toBeDisabled();
    await user.click(reset);
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteGradescopeCredentials).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
