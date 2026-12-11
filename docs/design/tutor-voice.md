# Tutor voice: dictation and read-aloud

Students can talk to the tutor (`/learn`) instead of typing. They hear the
answer to anything they said.

- **Flag:** `voice_tutor` (`off` | `on`, client-visible, default off), declared
  in `backend/services/feature_flags.py`. The kill switch is
  `SAPLING_FLAG_VOICE_TUTOR`, shared in `.railway/railway.ts`.
- **Where:** the tutor's message box (`components/chat/ChatPanel.tsx`). There
  is a mic button and a read-aloud switch beside Send, plus a status line
  under the box.

## How it works

```
mic button → browser speech recognition → text
          → the tutor's ordinary chat stream (POST /api/learn/chat/stream)
          → Claude (the tutor agent, server-side key)
          → reply text on screen → browser speech synthesis reads it out
```

- **Claude has no speech API.** Speech becomes text in the browser, and the
  text goes through the same route as a typed message. The tutor agent, its
  safety prompts, rate limits, logging and the crisis-support card all apply
  unchanged. No API key reaches the browser, and no backend change was needed.
- **Speaking:**
  1. Press the mic and speak. The words appear in the status line as they are
     heard.
  2. A pause ends the turn and sends it. Pressing the mic again also stops and
     sends.
  3. Escape throws the turn away.
  4. Anything already typed in the box is sent along with what was said.
- **Mid-reply:** while a reply is still streaming, what was said waits in the
  box until the reply finishes.
- **Read-aloud:**
  - Only the reply to a spoken message is read, once it has finished
    streaming. A typed message's reply never is.
  - A stopped, failed or crisis-support turn is not read.
  - Sending anything new stops a reading in progress.
  - The speaker button mutes it. The mute is remembered on that device
    (localStorage).
- **Reading markdown:** replies are markdown, so `lib/voice/speechText.ts`
  turns them into speech. It drops the symbols and says "There's a code
  example / equation / diagram on screen" in place of blocks. It also splits
  the reply at sentence ends, because Chrome stops long utterances after about
  15 seconds.
- **Unsupported browsers:** each control shows only where the browser has the
  engine. Firefox has no speech recognition, so it shows no mic.

## The security header change

`frontend/src/lib/securityHeaders.ts` used to deny the microphone to every
page (`microphone=()`), so speech recognition would always fail as
`not-allowed`. It is now `microphone=(self)`.

- The microphone is allowed on Sapling's own pages only, and frames they embed
  still get nothing.
- The browser still asks the student before opening the mic, and nothing
  listens until they press the button.
- This header is served whatever the flag says. With the flag off, no page
  asks for the mic.

## Privacy: read before turning it on

Browser speech recognition is the browser maker's service, not Sapling's.

- **Chrome and Edge** send the audio to Google or Microsoft for transcription.
- **Safari** uses Apple's recognizer.
- Sapling never sees or stores audio, only the text that was sent, exactly as
  if it had been typed.

That is still a third party hearing a student's voice. Check the Privacy page
and consent copy before turning the flag on for students. If that is not
acceptable, Phase 2 below replaces the browser recognizer with one run on our
side.

## Turning it on

Go to Admin → Flags → `voice_tutor`. Target yourself or the admin role first,
then roll out.

## Tests

- `components/chat/ChatPanel.voice.test.tsx` uses a fake recognizer and speech
  engine. It covers:
  - the flag off shows nothing
  - a spoken turn is sent and its finished reply is read
  - a typed turn is never read
  - Escape cancels
  - mute is remembered
  - errors are explained
  - the markdown-to-speech rules
- `lib/securityHeaders.test.ts` pins the new header.

Not covered: real browsers and microphones. Check by hand in Chrome and Safari
before rollout.

## Phase 2

1. **Server-side transcription,** if the privacy review wants audio to stay
   with us. Post the audio to a new route and transcribe it there (Claude has
   no speech-to-text, so this needs a speech provider). This needs its own
   ADR (decision record) and a `model_mode()` gate under the function-mode
   seam.
2. **Hands-free mode:** listen again after a reply has been read.
3. **Voice choice and speed** in Settings.
4. **Clov in Graph Mode:** the same controls, once Clov is connected to the
   live tutor (`docs/design/graph-mode-spec.html`, section 7.5).
