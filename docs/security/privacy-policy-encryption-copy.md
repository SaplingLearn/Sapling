# Privacy policy: replacement copy for the encryption claims

**Written 2026-12-06 for #561.** The privacy policy's "At rest (application
layer)" line understates what Sapling encrypts: it names seven kinds of data,
and the code encrypts 44 columns across 24 tables. It also names a thing that
no longer exists as a separate store ("calendar assignment notes" are the same
gradebook `assignments` columns), and omits the email address, uploaded document
text, notes, flashcards, study guides, quizzes, feedback and bug reports, RAG
chunks, and Gradescope credentials.

The policy text is **code**, not a markdown document: it lives in
`frontend/src/lib/legal/documents.ts` (the `PRIVACY` document, section
"6. Security"), rendered by `components/legal/LegalDocumentPage` on
`frontend/src/app/(public)/privacy/page.tsx` and shown again at onboarding.
Whoever owns that file should paste the copy below; the issue sweep that
produced this note was documentation-only and did not touch `.ts`/`.tsx`.

## Before you paste: this is a new policy version

`frontend/src/lib/legal/versions.ts` says editing either legal document's text
is a new version, and `backend/config.py` holds the same two values
(`tests/test_legal_versions.py` fails if they drift). So the same change must:

1. set `PRIVACY_VERSION` in `frontend/src/lib/legal/versions.ts` to the new date;
2. set `PRIVACY_VERSION` in `backend/config.py` to the same date.

Onboarding refuses a submit that accepted any other version and records the
versions accepted (`services/legal.py`), so a bump means students who have not
yet onboarded accept the new date. That is a product decision, not a docs one —
if the bump is unwelcome right now, leaving the stale text in place is the worse
of the two options, because the current text is wrong in the reader's favour.

## Replacement: the "At rest (application layer)" highlight

Replace the `text` of the `"At rest (application layer):"` highlight with:

> sensitive fields are encrypted by our backend using AES-256-GCM before they
> are written to the database, with a fresh random nonce for every value. This
> covers your email address and your profile name, bio and location; the Google
> account tokens we hold for sign-in and, if you connect it, Google Calendar,
> and your Gradescope login; the
> documents you upload (their extracted text, our summaries and the concept
> notes we generate from them) and the excerpts of them used to answer your
> questions; your notes; your tutoring and study-room messages and session
> summaries; your flashcards, study guides and the answers you give inside them;
> your quizzes, including the questions, your answers and the written responses
> you type; your gradebook assignment notes and scores; the study checklists we
> build for your courses; and the feedback and bug reports you send us.

## Replacement: add one honest "not encrypted" highlight

Add a highlight immediately after the storage-layer one. Under-claiming is the
safe direction, but the policy currently implies that everything sensitive is
covered, and these items are deliberately in plaintext:

> **What is not encrypted at the application layer:** some fields have to stay
> readable for the Service to work, and they are not encrypted by us — file
> names and document titles, quiz scores and timing, assignment titles and due
> dates, the display name shown beside your study-room messages, course and
> concept names, and the numerical representations (embeddings) we compute from
> course material in order to search it. Images you upload (your avatar, chat
> images, bug-report screenshots) are stored as files, protected by access
> controls rather than by our own encryption, and your avatar is public. Usage
> and billing records hold identifiers, counts, and the model and token counts
> of each AI response — never the text of your prompts or the AI's replies.

## The paragraph after the list

`bodyAfter` is still accurate and should stay as it is: Sapling manages the
keys, Sapling and the providers in Section 4 can technically decrypt the data to
operate the Service, this is not end-to-end encryption, and no system is
completely secure. One optional sentence, if the owner wants the key handling
stated as plainly as `SECURITY.md` §3.4 does:

> The key is held in our server environment, separately from the database, and
> each environment has its own; a server that cannot decrypt the database it is
> pointed at refuses to start.

## Why each claim above is safe to make

Sourced from `backend/services/encryption.py::ENCRYPTED_COLUMNS` (the
authoritative registry) on 2026-12-06. Mapping from the plain-language copy to
the columns:

| Copy | Columns |
|---|---|
| email address | `users.email` |
| profile name, bio, location | `user_profiles.name`/`first_name`/`last_name`/`bio`/`location` |
| Google account tokens (sign-in and Calendar) | `oauth_tokens.access_token`/`refresh_token` |
| Gradescope login | `gradescope_credentials.email_encrypted`/`password_encrypted`/`cookies_encrypted` |
| uploaded documents | `documents.extracted_text`/`summary`/`concept_notes`, `document_uploads.file_data`/`result` |
| excerpts used to answer questions | `course_chunks.chunk_text` |
| notes | `notes.title`/`body`/`last_summary` |
| tutoring and study-room messages, session summaries | `messages.content`, `tutor_pending_sessions.assistant_reply`, `room_messages.text`, `sessions.summary_json`, `room_summaries.summary` |
| flashcards, study guides and their answers | `flashcards.front`/`back`, `study_guides.content`/`previous_content`/`answers` |
| quizzes | `quiz_attempts.questions_json`/`answers_json`, `quiz_context.context_json`, `quiz_responses.answer_text` |
| gradebook notes and scores | `assignments.notes`/`points_possible`/`points_earned` |
| study checklists | `topic_checklists.content` |
| feedback and bug reports | `feedback.comment`/`topic`, `issue_reports.topic`/`description` |

Not claimed, on purpose: `newsletter_emails.email` is plaintext by decision
(ADR 0026) and is the waitlist address, not an account's email; the per-cell
binding of the `enc2:` envelope is deployed but not yet switched on in
production (`ENCRYPTION_WRITE_V2` defaults off), which is a hardening step and
not something the policy should promise. Full detail: `SECURITY.md` §3 and
`docs/security/data-inventory.md`.
