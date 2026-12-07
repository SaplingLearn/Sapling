// The Library files a tutor message carries (the composer's "+"): the chat
// turn and a chat's first message send their ids as `document_ids`, and send
// no such key when there are none.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamLoopChat } from './api';
import { streamChatStart } from './chatStart';

const done = `event: done\ndata: ${JSON.stringify({ type: 'done', step: 'reply', message: '', data: { reply: 'ok', graph_update: {}, mastery_changes: [] } })}\n\n`;
const sse = () => new Response(new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(done)); c.close(); },
}));
const bodyOf = (i = 0) => JSON.parse(String(((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[i][1] as RequestInit).body));

afterEach(() => vi.restoreAllMocks());

describe('attached files on the wire', () => {
  it('a chat turn sends its files as document_ids, and none without', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => sse());
    await streamLoopChat('s', 'u', 'explain this', {}, ['d1', 'd2']);
    await streamLoopChat('s', 'u', 'hi');
    expect(bodyOf(0)).toEqual({ session_id: 's', user_id: 'u', message: 'explain this', document_ids: ['d1', 'd2'] });
    expect(bodyOf(1)).toEqual({ session_id: 's', user_id: 'u', message: 'hi' });
  });

  it("a chat's first message sends its files with the start", async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => sse());
    await streamChatStart({ userId: 'u', courseId: 'c', topic: 'what is in this?', message: 'what is in this?', documentIds: ['d1'] });
    expect(bodyOf()).toMatchObject({ origin: 'just_ask', message: 'what is in this?', document_ids: ['d1'] });
  });
});
