import { fetchJSON } from './client';
import type { Friend, PublicRoom, RoomMessageRow, RoomOverviewData } from '@/lib/types';

// Study rooms, the student directory and friends: backend/routes/social.py
// over services/social/.

export const createRoom = (
  userId: string,
  roomName: string,
  opts?: { topic?: string; course?: string; is_public?: boolean },
) =>
  fetchJSON<{ room_id: string; invite_code: string }>('/api/social/rooms/create', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, room_name: roomName, ...opts }),
  });

// #405 public rooms: is_public=true rooms are listed (no invite_code in the
// payload, by construction) and joinable without an invite.
export const listPublicRooms = (userId: string) =>
  fetchJSON<{ rooms: PublicRoom[] }>(`/api/social/public-rooms?user_id=${encodeURIComponent(userId)}`);

export const joinPublicRoom = (userId: string, roomId: string) =>
  fetchJSON<{ joined: boolean; room_id: string }>(
    `/api/social/public-rooms/${encodeURIComponent(roomId)}/join`,
    { method: 'POST', body: JSON.stringify({ user_id: userId }) },
  );

export const joinRoom = (userId: string, inviteCode: string) =>
  fetchJSON<{ room: any }>('/api/social/rooms/join', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, invite_code: inviteCode }),
  });

export const getUserRooms = (userId: string) =>
  fetchJSON<{ rooms: any[] }>(`/api/social/rooms/${userId}`);

export const getRoomOverview = (roomId: string) =>
  fetchJSON<RoomOverviewData>(`/api/social/rooms/${roomId}/overview`);

export const getRoomActivity = (roomId: string) =>
  fetchJSON<{ activities: any[] }>(`/api/social/rooms/${roomId}/activity`);

export const findStudyMatches = (roomId: string, userId: string) =>
  fetchJSON<{ matches: any[] }>(`/api/social/rooms/${roomId}/match`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

export const getRoomMessages = (roomId: string, opts?: { before?: string; limit?: number }) => {
  const params = new URLSearchParams();
  if (opts?.before) params.set('before', opts.before);
  if (opts?.limit) params.set('limit', String(opts.limit));
  const qs = params.toString();
  return fetchJSON<{ messages: RoomMessageRow[]; has_more?: boolean }>(
    `/api/social/rooms/${roomId}/messages${qs ? `?${qs}` : ''}`,
  );
};

export const sendRoomMessage = (
  roomId: string, userId: string, userName: string, text: string,
  imageUrl?: string, replyToId?: string,
  /** Intrinsic pixel size of imageUrl, so the transcript can reserve the box
   *  before the lazily-loaded image arrives (#315). */
  imageSize?: { width: number; height: number },
) =>
  fetchJSON<{ message: any }>(`/api/social/rooms/${roomId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId, user_name: userName, text: text || null,
      image_url: imageUrl || null,
      image_width: imageSize?.width ?? null,
      image_height: imageSize?.height ?? null,
      reply_to_id: replyToId || null,
    }),
  });

export const toggleRoomReaction = (roomId: string, messageId: string, userId: string, emoji: string) =>
  fetchJSON<{ added: boolean }>(`/api/social/rooms/${roomId}/messages/${encodeURIComponent(messageId)}/reactions`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, emoji }),
  });

export const editRoomMessage = (roomId: string, messageId: string, userId: string, text: string) =>
  fetchJSON<{ edited: boolean }>(`/api/social/rooms/${roomId}/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ user_id: userId, text }),
  });

export const deleteRoomMessage = (roomId: string, messageId: string, userId: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/social/rooms/${roomId}/messages/${encodeURIComponent(messageId)}?user_id=${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });

export const leaveRoom = (roomId: string, userId: string) =>
  fetchJSON<{ left: boolean }>(`/api/social/rooms/${roomId}/leave`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

export const kickMember = (roomId: string, memberId: string, requesterId: string) =>
  fetchJSON<{ kicked: boolean }>(
    `/api/social/rooms/${roomId}/members/${encodeURIComponent(memberId)}?requester_id=${encodeURIComponent(requesterId)}`,
    { method: 'DELETE' },
  );

export interface StudentRow {
  user_id: string;
  name: string;
  streak: number;
  courses: string[];
  // Per-concept mastery (stats/top_concepts) was removed from this endpoint in
  // #342: it is academic-performance data that belongs on the profile page, not
  // in a browsable directory. The directory is now name + courses + streak only.
}

export const getStudents = () =>
  fetchJSON<{ students: StudentRow[] }>(`/api/social/students`);

export const schoolMatch = (userId: string) =>
  fetchJSON<{ matches: any[] }>('/api/social/school-match', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

// ── Friends ──────────────────────────────────────────────────────────────────
export const fetchFriends = (userId: string) =>
  fetchJSON<{ friends: Friend[] }>(`/api/social/friends/${encodeURIComponent(userId)}`);

export const fetchFriendRequests = (userId: string) =>
  fetchJSON<{
    incoming: { id: string; from_user_id: string; name: string; created_at: string }[];
    outgoing: { id: string; to_user_id: string; name: string; created_at: string }[];
  }>(`/api/social/friends/requests?user_id=${encodeURIComponent(userId)}`);

export const sendFriendRequest = (fromUserId: string, toUserId: string) =>
  fetchJSON<{ request: { id: string } }>('/api/social/friends/request', {
    method: 'POST',
    body: JSON.stringify({ from_user_id: fromUserId, to_user_id: toUserId }),
  });

export const acceptFriendRequest = (requestId: string, userId: string) =>
  fetchJSON<{ accepted: boolean }>(
    `/api/social/friends/requests/${encodeURIComponent(requestId)}/accept?user_id=${encodeURIComponent(userId)}`,
    { method: 'POST' });

export const declineFriendRequest = (requestId: string, userId: string) =>
  fetchJSON<{ declined: boolean }>(
    `/api/social/friends/requests/${encodeURIComponent(requestId)}/decline?user_id=${encodeURIComponent(userId)}`,
    { method: 'POST' });

export const removeFriend = (friendId: string, userId: string) =>
  fetchJSON<{ removed: boolean }>(
    `/api/social/friends/${encodeURIComponent(friendId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' });

// #764: the sender withdraws a pending friend request.
export const cancelFriendRequest = (requestId: string, userId: string) =>
  fetchJSON<{ cancelled: boolean }>(
    `/api/social/friends/requests/${encodeURIComponent(requestId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' });
