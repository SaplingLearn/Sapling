import { invalidateForWrite } from '@/lib/readCacheRules';
import { API_URL, fetchJSON } from './client';

// Assignments and the Google Calendar connection: backend/routes/calendar.py
// and routes/calendar_connect.py over services/calendar_service.py.

export interface Assignment {
  id: string;
  user_id: string;
  title: string;
  due_date: string | null;
  assignment_type?: string;
  notes?: string;
  google_event_id?: string;
  course_id?: string;
  course_code?: string;
  course_name?: string;
  semester?: string | null;
  source?: string | null;
}

export const getUpcomingAssignments = (userId: string) =>
  fetchJSON<{ assignments: Assignment[] }>(`/api/calendar/upcoming/${userId}`);

export const getAllAssignments = (userId: string) =>
  fetchJSON<{ assignments: Assignment[] }>(`/api/calendar/all/${userId}`);

export const extractSyllabus = (formData: FormData, userId?: string): Promise<any> => {
  if (userId) formData.set('user_id', userId);
  return fetch(`${API_URL}/api/calendar/extract`, { method: 'POST', body: formData, credentials: 'include' })
    .then(async r => {
      const data = await r.json();
      if (!r.ok) throw new Error(String(data?.detail || `HTTP ${r.status}`));
      invalidateForWrite('POST', '/api/calendar/extract');
      return data;
    });
};

export const saveAssignments = (userId: string, assignments: Array<{ title: string; course_id?: string; due_date: string; assignment_type?: string | null; notes?: string | null }>) =>
  fetchJSON<{ saved_count: number }>('/api/calendar/save', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, assignments }),
  });

export const updateAssignment = (
  assignmentId: string,
  userId: string,
  patch: Partial<Pick<Assignment, 'title' | 'course_id' | 'due_date' | 'assignment_type' | 'notes'>>,
) =>
  fetchJSON<{ updated: boolean }>(`/api/calendar/assignments/${encodeURIComponent(assignmentId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ user_id: userId, ...patch }),
  });

export const deleteAssignment = (assignmentId: string, userId: string) =>
  fetchJSON<{ deleted: boolean }>(
    `/api/calendar/assignments/${encodeURIComponent(assignmentId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const getCalendarStatus = (userId: string) =>
  fetchJSON<{ connected: boolean; expires_at?: string }>(`/api/calendar/status/${userId}`);

export const disconnectCalendar = (userId: string) =>
  fetchJSON<{ disconnected: boolean }>(`/api/calendar/disconnect/${userId}`, { method: 'DELETE' });

export const syncCalendar = (userId: string) =>
  fetchJSON<{ synced_count: number }>('/api/calendar/sync', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

export interface GoogleEvent {
  google_event_id: string;
  title: string;
  description?: string;
  start_date: string;
  end_date: string;
  start_datetime?: string | null;
  end_datetime?: string | null;
  all_day: boolean;
  html_link?: string;
  location?: string;
}

export const importGoogleEvents = (userId: string, daysAhead = 60) =>
  fetchJSON<{ events: GoogleEvent[]; count: number }>(
    `/api/calendar/import/${encodeURIComponent(userId)}?days_ahead=${daysAhead}`,
  );

/** The Google Calendar consent flow: a backend route that redirects to Google,
 * so open it with a full page load (`window.location`), never the in-app
 * router. `next` is where the callback lands after a successful connect; the
 * backend honours only its allowlist (/dashboard, /gradebook, /calendar). */
export const calendarAuthUrl = (userId: string, next?: string) =>
  `${API_URL}/api/calendar/auth-url?user_id=${encodeURIComponent(userId)}${
    next ? `&next=${encodeURIComponent(next)}` : ''
  }`;

export const exportToGoogleCalendar = (userId: string, assignmentIds: string[]) =>
  fetchJSON<{ exported_count: number; skipped_count: number }>('/api/calendar/export', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, assignment_ids: assignmentIds }),
  });
