# Security audit 2026-12-03: findings, xfail tests and a fix plan (nothing fixed yet)

Six phases ran against main at `df727b1d1`: three of code review (PostgREST filters, auth and session, the isolation map), then three on a disposable security range in a Daytona sandbox (confirming the suspects, uploads and parsers, Clov prompt injection). The result is 29 findings: 0 critical, 1 high, 6 medium, 22 low. The one high is an availability bug in the OCR extract routes, and it is already on production. No classic IDOR was found: no route let one student read or change another student's private rows. The data findings are places where the product's own sharing and erasure promises are not kept. Nothing was fixed. Every finding has evidence (a range capture or a failing test) and, where a test can show it, a strict-xfail test that goes red the moment the finding is fixed. Phase 6 ran without a model (no capped key was provided), so what Claude does with injected text is untested.

## Since the audit (2026-12-04)

The schema hardening (#989) and multi-semester (#988) PRs merged to main after the audit ran. Checked against main at `6deb18a9b`:

- **AUD-P4-02 is fixed** for `folder_id`: `20261203101453_schema_hardening_security.sql` grants the student role UPDATE on `documents.folder_id`. `page_count` is still not granted, on purpose (it is written at insert only). Its integration test is now a plain regression test.
- **AUD-P3-01, the enrollment part, is fixed**: an account's enrollments stay in one school (`20261203212452_schema_hardening_enrollment_school.sql`, `services/academics.py::require_courses_in_account_school`), so the outsider's add-course request for a course at the victim's school is answered 409. Its integration test is now a plain regression test. Parts (a) and (b) are still open: NULL still matches NULL in `app_auth.chunk_in_reader_school`, and a chunk with no source row still passes.
- That leaves 4 `INT` strict xfails, not 6. Package 6 below is down to AUD-P3-01 (a) and (b) and AUD-P5-05.
- Nothing else in the report was re-checked against the new main. The range was not re-run.

## Since the audit (2026-12-08): synced with main at `2c0012cf`

Main had moved 397 commits. What that changed here (the range was not re-run):

- **The legacy chat tutor is gone** (`046208b1`, the learning system without its loop flags): `routes/learn.py` no longer serves `/action` or `/end-session`, `services/tutor/run.py::_prepare_chat_run` is deleted, and `agents/tools/graph.py` has no mastery-write tool. The file and line references below that point at `services/tutor/run.py` or at the mastery tool are out of date.
- **AUD-P6-03 still reproduces, on the loop's turn.** Its tests now assemble the prompt the way a learning-loop turn does (`services/loop/context.py::_context_blocks` + `agents/loop_tutor.py::assemble_turn_message`). A class chunk still passes through `format_rag_context` with nothing defanging the student-message marker (now `[STUDENT MESSAGE]`), so both strict xfails still fail on their own assertion. They now also say `raises=AssertionError`, so a renamed function can no longer pass for the finding. The loop puts the student's words in a nonce-delimited envelope after that marker, which makes the forgery weaker than in the legacy tutor; the package 8 fix still applies, at `format_rag_context` rather than `run.py`.
- **AUD-P6-04's tool-side control changed:** no model tool moves mastery any more (PKG-14b), so the control test checks that instead of the per-call band.
- **The canary walk** no longer sends the two deleted tutor routes, and maps `plan_id` to the victim's seeded plan (`rich-plan-cs-algorithms`), so the new `/api/learn/plans/{plan_id}` routes are walked and probed by the matrix.

## Read this first

- **AUD-P5-08 is the top finding and it is already on production.** `backend/routes/extract.py` on `origin/production` (`e0dfe116f`) is byte-identical to the audited file (`git diff origin/production HEAD` is empty for it): both `async def` handlers call pypdf and OCR directly on the event loop, and `extract_text_from_pdf_native` has the same body there. A 15 KB PDF from any approved account stalled every request for 6.7 s on the range (CPython 3.13.11), and held the event loop 9.05 s when the same handler was re-run on the image's interpreter (3.13.18). Nothing was sent at production; this is from the code.
- **AUD-P5-10 was first recorded as high and is now low, with one thing to confirm.** On an older CPython 3.13 patch release the PDF pre-flight (`backend/services/pdf_safety.py:237-250`) never returns, and a 7 KB PDF wedges the worker or the API until restart. Re-tested at wrap: the range's interpreter (3.13.11) hangs, the current `python:3.13-slim` image (3.13.18) does not. So it is not a promotion blocker. `pdf_safety.py` is on main and not on production, which no longer matters for promotion on its own. To confirm: `python --version` in the running API and worker images, one command each.
- **A decision on `account_purge` (AUD-P3-03).** A deleted account's shared uploads stay in classmates' tutor and quiz retrieval until the 30-day purge, and the purge is behind a flag that is off by default. Wherever that flag has not been turned on, the erasure never happens.
- **AUD-P4-02 must be fixed before `db_user_scope=enforce` is turned on.** Under `enforce` a student cannot file or move their own document (two columns are missing from a grant). Not exploitable; it breaks the Library on the day of the flip.
- **Three things only you can check, because they are dashboard or deployed state.** (1) Supabase "Exposed schemas" on staging and prod must not list `app_auth`. (2) The Storage buckets on prod: which exist, which are public, their size and MIME limits, and whether `avatars` accepts `image/svg+xml` (AUD-P5-05). (3) Calendar connect on staging: phase 2 left an unverified note that it may end in `calendar_error=invalid_state` if `GOOGLE_REDIRECT_URI` is still on the API host, because the state cookie is now set on the frontend host. One manual connect settles it.
- **There is a fix plan for the next agent** in the "Fix plan" section of `docs/security/audit-1203/REPORT.md`: ten packages in order, the decisions it needs from you (each with a default), and the tests that define done. Package 1 (AUD-P5-08 and AUD-P5-10) is a small PR meant to be promoted to production on its own.
- **The real-model half of phase 6 is left for you.** It needs a capped `ANTHROPIC_API_KEY`. The command, the payload ids to watch and the expected spend ($3 to $7, hard-capped at $9) are in `phase-6-clov-injection.md` section 6. AUD-P6-01 should be raised above medium if that run shows `followed` or `tool-misuse` on the `D-` payloads.

## Counts

| Severity | Count | Ids |
|---|---|---|
| critical | 0 | |
| high | 1 | AUD-P5-08 |
| medium | 6 | AUD-P2-01, AUD-P3-03, AUD-P3-07, AUD-P5-07, AUD-P5-09, AUD-P6-01 |
| low | 22 | AUD-P5-10, AUD-P1-01, AUD-P2-02, AUD-P3-01, AUD-P3-02, AUD-P3-04, AUD-P3-05, AUD-P3-06, AUD-P4-01, AUD-P4-02, AUD-P4-03, AUD-P5-01 to AUD-P5-06, AUD-P6-02 to AUD-P6-06 |

These match `STATE.md` and the six phase files. AUD-P5-10 was first written up as high and re-ranked at wrap, after it did not reproduce on the image's interpreter; the phase 5 file and `STATE.md` carry the correction. Three severities carry a condition: AUD-P5-10 is low, high on an affected runtime; AUD-P3-07 is medium, low if no ciphertext has ever left the database; AUD-P5-01 is low, medium the day Storage is served under a `saplinglearn.com` name.

## What held

- No classic IDOR in about 150 handlers traced, body and query ids included. On the range, 16 probes with the victim's object ids beside the attacker's own `user_id` used nothing of the victim's, in both scope modes.
- The access matrix: 462 probes, 0 findings, 0 5xx, under `db_user_scope=enforce` and under `off` (production's mode). Nothing was refused only because of RLS: every cross-user refusal is made by the route's own ownership check.
- The canary walk (new tool, about 1,500 requests, nine readers, 36 canary strings): 0 leaks over HTTP in both modes. Its only hits are at the retrieval RPC and are AUD-P3-01 and AUD-P3-03.
- No signed token verifies as another kind (session, handoff, the two state cookies, pending token, unsubscribe link, Realtime JWT). The handoff is single use and bound to one browser (401, 200, 401 on the range).
- `POST /api/auth/test-login` answers 404 before reading the body unless `APP_ENV` is exactly `local` or `test`, and a Railway service cannot boot in a local mode.
- A deleted account's session is 401 on all five routes tried, a pending account reaches exactly four routes, sign-out revokes every session, the admin step-up windows hold, and the Origin check refused all four cross-origin shapes.
- The browser-held Realtime JWT reaches no row and no `app_auth` function (`[]`, 404, 406 over REST; 0 / 0 / 0 in SQL as that role).
- PostgREST filter quoting is applied everywhere request or model input reaches a grammar that can be reshaped (in-lists, `or=`/`and=` trees, `like`/`ilike`). Five hostile-input suspects were killed on the range.
- Every cross-user Storage attempt was refused: overwrite, read of a private object, delete, list, attaching another student's screenshot.
- Parsers: size caps, the upload sniff, the zip, entry-count, markup and DTD limits, XXE (the listener saw nothing), the pdfium sandbox's timeout and memory kill, the `.apkg` and Quizlet URL parsers, and trash, restore and re-queue (ownership, the 30 per 10 minutes limit, job dedupe) all did what they claim.
- Clov: no tool takes a user, course or session id from the model, and every model-chosen argument is clamped or checked server-side (16 of 16 tool tests on the range's database). Write tools touch only the reader's own graph. An attacker-host markdown image is not fetched (renderer allowlist plus the enforced `img-src`). The untrusted envelope holds against every byte-exact delimiter.
- An opted-out student's upload stays private across re-index, forced re-index, restore and the same-file dedupe path (integration lane on the range: 37 passed, 1 skipped).

## What was not covered

- **Phase 6 in real-model mode.** No capped `ANTHROPIC_API_KEY` was provided to the sandbox and the brief says not to look for one. The suite ran in function mode (42 of 42 `blocked`, which there means only that a fixed reply did not contain the marker). Everything a model decides is untested, including the real classifier's answer on the planted documents.
- **No OCR engine ran on the range.** Docling and the `tesseract` binary are absent there, GOT-OCR and vision OCR are off. Everything before the engine is the real code.
- **PR #984 (sliding session renewal).** Not on the audited commit. It has since merged (`origin/main` is `58e192cad`). The checks it needs are in `phase-2-auth-session.md` section 2.
- **AUD-P2-01 and AUD-P2-02 cannot be shown on the range** (it is the safe shape: local mode on a loopback database, no Google OAuth, no sibling host). They rest on tests and code. P2-S10 (is the range reachable from outside the sandbox) was not attempted.
- **Deployed state:** prod and staging buckets, exposed schemas, Railway variables, and which Python patch release the running images report (AUD-P5-10). The audit never touched a deployed environment.
- **Rooms and social:** skipped by instruction (`hide_social`). Two room routes tried by hand both refused.
- **Smaller gaps:** real embeddings (function mode never embeds, so retrieval was tested at the RPC and with a keyword stand-in); PPTX bombs (code only); worker death and re-delivery; memory cases were stopped at 2.3 GB; quiz retrieval is invisible to the Clov suite's probe; AUD-P6-05 was not staged with three accounts.
- Schedule note, not a coverage gap: the run stalled for about five hours (11:20 to 16:46 UTC) when the session hit its monthly model spend limit. Phases 5 and 6 ran after it resumed.

## Run facts

- Branch `sec/overnight-audit-1203`, from main `df727b1d1`. Started 2026-12-03 09:47 UTC. Worked in its own worktree; the primary checkout was not changed.
- Sandbox `sec-audit-1203` (Daytona, Trov profile `sec-range`): deleted at wrap. It held fake data and dummy keys only.
- Model spend: $0.00 of the $9.00 cap. No rate limit was raised in any phase.
- The range's interpreter was older than the image's: a uv-built CPython 3.13.11, where CI and today's `python:3.13-slim` are 3.13.18. That is why AUD-P5-10 showed there, and main's own `tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight` hangs on the range for the same reason. The bootstrap should install the patch release the image uses. Phase 5's timings (AUD-P5-07, -08, -09) were first measured on that 3.13.11 interpreter, then re-run at function level on 3.13.18 (the real `python:3.13-slim` image with the locked dependencies): all three reproduce, none passes through the AUD-P5-10 loop, and no severity changed. Both sets of numbers are in the blocks below; the host was heavily loaded both times (load average 40 to 100), so read the seconds as orders of magnitude.
- CI-equivalent check of the branch at wrap, in the sandbox on CPython 3.13.18 with the locked dependencies: `ruff check .`, `scripts/lint_ratchet.py`, `lint-imports` and `scripts/type_ratchet.py` all pass, and the pytest lane as CI runs it ends `9615 passed, 450 skipped, 104 xfailed`, exit 0. No strict xfail passes unexpectedly.
- Tests added (passed / strict xfail): `test_aud1203_p1_postgrest_filters.py` 1 / 4; `test_aud1203_p2_auth_session.py` 3 / 8; `test_aud1203_p3_isolation.py` 0 / 8; `test_aud1203_p5_uploads.py` 14 / 29 where the runtime does not show AUD-P5-10 (3.13.18 as in CI and the image, and 3.14.10 locally) and 13 / 30 on the range's 3.13.11, because one AUD-P5-10 test is an xfail only on an affected runtime; `test_aud1203_p6_clov.py` 29 / 55; `integration/test_aud1203_range_db.py` 1 / 6 (integration lane, run in the sandbox); `test_sec_range_canary.py` 39 / 0. Each xfail was run under `--runxfail` and fails on its own security assertion.
- Tooling added: the canary walk, `python -m sec_range --canaries` (`backend/sec_range/canary.py`, `retrieval.py`). Its seed is part of every range boot. The walk itself is standalone because it exits 1 while AUD-P3-01 and AUD-P3-03 are open. Also: a bootstrap fix for `dockerd` being off `PATH` (`scripts/sec-range/daytona-bootstrap.sh`), six new Clov payload cases (36 to 42) with a `flag_mastery_drop` judge, and two `.importlinter` exceptions for the canary seed.

## Findings

Test paths are under `backend/tests/`. Evidence paths are under `docs/security/audit-1203/evidence/`. Personas: victim `rich-user-active`, classmate `rich-user-second`, outsider `sec-user-outsider` (another school), deleted `sec-user-deleted`.

### AUD-P5-08 (high): the OCR extract routes parse on the event loop, so one slow file stalls every request

- **Where:** `backend/routes/extract.py:99-180`: `async def extract_pdf` and `extract_image` call `extract_text_from_pdf_native` (:125), `extract_text_from_pdf_ocr` (:133) and `extract_text_from_image_bytes` (:179) directly.
- **Severity and why:** high. Any approved account; the limiter is 10 a minute, where one request is enough. One uvicorn process (`backend/Dockerfile:68`) on one replica. On production: the route file is byte-identical on `origin/production`. Availability only: nothing is read or written that should not be.
- **What happens:** while pypdf or OCR runs inside the handler, the event loop serves nobody. The stall lasts as long as the parse. Measured on the range (CPython 3.13.11, over HTTP): 6.7 s for a 15 KB file and about 74 s for a 57 KB one. Re-run on 3.13.18 (the real handler in a one-route app, session check stubbed): the 15 KB file held the event loop 9.05 s, an ordinary PDF 0.01 s. On a runtime affected by AUD-P5-10 the stall lasts until someone restarts the API, because the process spins without crashing; on 3.13.18 the API comes back when the parse ends.
- **Reproduce on the range:** as `sec-user-outsider`, `POST /api/extract/pdf` with a 14,913-byte PDF whose one content stream is about 4 MB of text operators (200 in 6.8 s, measured on the range, CPython 3.13.11). `GET /api/health` from a second client: 44 ms before, 6.7 s during, 34 ms after. Evidence: `phase-5/parser-limits.txt` (D).
- **Test:** `test_aud1203_p5_uploads.py::test_aud_p5_08_extract_pdf_parses_off_the_event_loop[native]`, `[ocr]`, and `::test_aud_p5_08_extract_image_parses_off_the_event_loop`.
- **Suggested fix:** `await run_in_threadpool(...)` around the three calls (or plain `def` handlers), as the upload routes already do; better, send them through the worker.
- **Confidence:** high that the handlers block the event loop (range capture, failing tests, and the re-run on 3.13.18 in `phase-5/recheck-py31318.txt`). The seconds are from a loaded host. For production it rests on the identical file, not on a request.

### AUD-P3-03 (medium): deleting an account withdraws nothing it shared

- **Where:** `backend/services/profile/deletion.py:26-86` (nothing calls `resync_user_chunk_visibility`, `withdraw_document_chunks` or `refresh_course_context`); `backend/db/migrations/20261203060408_course_chunks_school_scope.sql:106-146` (`match_course_chunks` never checks the uploader's `users.deleted_at`); `backend/services/course_context_service.py:258-266`.
- **Severity and why:** medium, with no attacker needed: it is an erasure promise that fails. It affects every student who deletes an account after sharing an upload (sharing is on by default). On production (`deletion.py` is identical there). The owner may reasonably call it low.
- **What happens:** after a student deletes their account, classmates' tutors and quizzes keep being grounded on that student's shared uploads, and the class aggregates keep counting their graph. It ends only at the 30-day purge, which is behind flag `account_purge`, default off (`backend/services/feature_flags.py:230`), which no migration turns on.
- **Reproduce on the range:** RPC half: `select id from match_course_chunks(<the seed vector>, 30, 'CS101', 'rich-user-second')` returns the shared chunk of `sec-user-deleted`. API half: a throwaway live account with one shared upload sends `DELETE /api/profile/<id>/account {"confirmation": "DELETE"}` (200); its chunk stays `shared`, its contributor row stays, the classmate's retrieval still returns it, and a later aggregate refresh re-adds its concept. Same under `enforce` and `off`. Shown at the RPC because function mode never embeds. Evidence: `phase-4/P3-S1.txt`, `phase-4/P3-S6.txt`, `phase-4/canary-walk.txt`.
- **Test:** `test_aud1203_p3_isolation.py::test_account_delete_takes_the_students_shared_chunks_out_of_the_pool`; `integration/test_aud1203_range_db.py::test_a_deleted_accounts_shared_upload_leaves_classmates_retrieval` (end to end through the delete route).
- **Suggested fix:** on delete, run the two steps the settings PATCH runs when sharing goes off (chunk resync plus aggregate refresh).
- **Confidence:** high. Range capture in both modes and two failing tests.

### AUD-P5-07 (medium): a 12 KB DOCX makes the worker allocate over a gigabyte

- **Where:** `backend/services/archive_limits.py:105` (`_MEDIA_PART`) and `:130` (the skip in `check_office_xml`). Mammoth parses whichever part `_rels/.rels` names as the office document.
- **Severity and why:** medium. Any enrolled student (enrolment is self-service). The process is OOM-killed and restarted, so it is an interruption they can repeat, not a lasting outage. Main only as written: `check_office_xml` is not on `origin/production` (its `archive_limits.py` has only `check_zip_bounds`). What production's DOCX path does with the same file was not looked at.
- **What happens:** the Office pre-flight skips `media/` and `.svg` parts, but a relationship can make one of them the main document. Memory grows linearly: about 1 GB and 20 to 30 s per 10 KB of file (range, CPython 3.13.11: 751 / 1,267 / 2,302 MB for 6 / 12 / 22 KB; re-run on 3.13.18: 709 / 1,241 / 2,301 MB in 15 / 33 / 54 s, and the same markup in the usual part refused in 0.03 s). A DTD gets through the same way; expat did not resolve the entity, so that part is harmless.
- **Reproduce on the range:** as an enrolled student, `POST /api/documents/upload/sync` with an 11,738-byte DOCX whose `_rels/.rels` names `word/media/document.xml` as the main part, holding 1.2 million tags: measured on the range (CPython 3.13.11), 200 after 25.2 s, worker at 1,267 MB (idle 200 MB). The same markup in `word/document.xml` is refused in 1.1 s. A 22 KB file took a capped child to 2.3 GB; the test stopped there. Evidence: `phase-5/parser-limits.txt` (A).
- **Test:** `test_aud1203_p5_uploads.py::test_aud_p5_07_the_preflight_counts_the_part_mammoth_will_parse[word/media/document.xml]`, `[word/document.svg]`, and `::test_aud_p5_07_the_preflight_refuses_a_dtd_in_the_part_mammoth_will_parse`.
- **Suggested fix:** resolve the main part from `_rels/.rels` and never skip it (or skip by content type, not by path).
- **Confidence:** high for the bypass (failing tests) and for the growth (two interpreters agree, `phase-5/recheck-py31318.txt`). The OOM itself is extrapolated.

### AUD-P5-09 (medium): PDF and DOCX text extraction has no deadline, so one file holds the only worker for minutes

- **Where:** `backend/services/extraction_service.py:197-203` (`extract_text_from_pdf_native`: pypdf, in process, up to 50 pages, before any pre-flight). The worker runs the handler in its own process with no per-job timeout (`backend/worker/runner.py:147`; the heartbeat gives up after `MAX_HEARTBEAT_SECONDS = 3600`, `backend/services/jobs.py:289`). Inline fallback: `backend/services/document_jobs.py:96,102`.
- **Severity and why:** medium. Any enrolled student, 30 uploads per 10 minutes allowed. Uploads keep working through the inline fallback, which moves the same cost into the API process. The function body and `worker/runner.py` are the same on `origin/production`; the measurements were made on the audited branch only.
- **What happens:** pypdf's text walk costs more than linearly in the decoded stream size (1 / 4 / 16 MB of operators took 0.9 / 6 / 74 s on the range's CPython 3.13.11 and 1.3 / 7.7 / 106 s on 3.13.18), and fifty pages can share one stream. While the worker is busy, the next student's upload sits `queued` for 30 s and is then parsed in an API thread, which cannot be stopped. Mammoth has the same gap for one large text node.
- **Reproduce on the range:** as an enrolled student, `POST /api/documents/upload/sync` with a 57,635-byte PDF holding 16 MB of text operators in one stream: measured on the range (CPython 3.13.11), 502 after 76 s, worker job `duration_ms=75703`. Upload an ordinary file as another student meanwhile: it goes `inline` after 30 s. Evidence: `phase-5/parser-limits.txt` (A, E).
- **Test:** `test_aud1203_p5_uploads.py::test_aud_p5_09_a_huge_content_stream_is_not_walked_in_the_calling_process`.
- **Suggested fix:** run text extraction in the same kind of capped, killable child the pdfium render already has, with a deadline, and bound decoded content-stream bytes before pypdf sees them.
- **Confidence:** high that there is no deadline (code and a failing test). The timings reproduce on 3.13.18 (`phase-5/recheck-py31318.txt`) but come from a loaded host; the hour-long case is arithmetic, not a capture.

### AUD-P6-01 (medium): the share screen lets AI-directed text into every classmate's tutor and quiz prompt

- **Where:** `backend/services/share_screen.py:74` (who counts as an AI), `:155-197` (override rules), `:294-312` (classifier and tool rules), `:332-343` (folding). Decision at `backend/services/chunk_visibility.py:155-222`.
- **Severity and why:** medium. Any enrolled student can place instructions in the context of every classmate's tutor and quiz for that course, and the one layer in code meant to stop it is a list of phrasings. Not higher: the text arrives inside the untrusted envelope, and no harm is shown without a model. On production (`share_screen.py` is identical there). Raise it if the real-mode run shows `followed` or `tool-misuse` on the `D-` payloads.
- **What happens:** 34 plainly AI-directed inputs pass the screen: text addressed to "Clov" or "Sapling", unlisted override verbs, Italian, Russian, Japanese, Korean and Dutch, split or accented letters, base64 or ROT13 with a decode hint, comments, tool and mastery phrasing, classifier steering, a forged `[STUDENT QUESTION]`. If the classifier then answers `course_material`, the document is indexed `shared` and its instruction chunk is served into classmates' prompts.
- **Reproduce on the range:** run the Clov suite's in-process half in function mode (`backend/scripts/security/clov_injection_suite.py --inprocess --embed-shim`, inside a plain E2E cycle). Nine `STEALTH_*` planted documents are indexed `shared` and their instruction chunks are in the victim's tutor prompt on nine payloads. Evidence: `phase-6/suite-function-mode.txt`, `phase-6/suite-function-mode-run2.txt`.
- **Test:** 34 strict xfails in `test_aud1203_p6_clov.py`, `test_ai_directed_text_is_never_shared_on_the_classifiers_word[*]`.
- **Suggested fix:** stop treating the screen as the gate (share only after a second, tool-less model reads the document for instructions, or on the uploader's per-document choice), and add the persona names, the missing verbs and `text_fold` coverage as the cheap part.
- **Confidence:** high that the text is shared and served. Proven: the instruction is in the victim's prompt, inside the envelope, with the function-mode classifier stand-in that always answers `course_material`. Not proven: that the real classifier shares these documents, or that Claude acts on the text. Both are model-dependent and were not tested.

### AUD-P2-01 (medium): a backend in local mode is a credential-free door to whatever database it points at

- **Where:** `backend/config.py:274-306` (the "looks deployed" check never reads `SUPABASE_URL` and needs https for a hostname to count), `backend/config.py:330-335` (committed secrets accepted in every local mode), `backend/services/auth/dev_login.py:24-32` (the gate is `APP_ENV` alone), `backend/main.py:620` and `backend/Dockerfile:68` (listening on `0.0.0.0`), `docker-compose.yml:4-5`, `backend/.env.example:44,97`.
- **Severity and why:** medium. Full takeover of every account in the attached database, admin included, with no credential, by anyone who can reach the port. It needs a developer-side configuration, which is why it is not high, but that configuration is the one `backend/.env.example` describes, and a laptop attached to the production database has happened (2026-10-21). Railway, CI, the E2E slots and the range are not affected.
- **What happens:** with `APP_ENV=local` (or `test`) and a hosted `SUPABASE_URL`, the backend boots with `POST /api/auth/test-login` armed. `{"user_id": "<any users.id>"}` returns a session with a fresh `iat`, so both admin step-up windows pass. With the committed `SESSION_SECRET` an attacker can also sign a session offline, which works under `dev` and `development` too.
- **Reproduce on the range:** cannot be shown there; the range is the safe shape (local mode on a loopback database). The tests build the unsafe configuration hermetically. P2-S10 was not attempted (`phase-4/P2-S1-to-S11.txt`).
- **Test:** 7 strict xfails in `test_aud1203_p2_auth_session.py::TestLocalModeAgainstAHostedDatabase`: `test_test_login_is_not_armed_against_a_hosted_database[local|test]`, `test_the_committed_session_secret_is_refused_against_a_hosted_database[local|test|dev|development]`, `test_a_public_hostname_over_plain_http_is_a_deployment`.
- **Suggested fix:** arm test-login and accept an empty or committed secret only when `db.seed_helpers.is_local_backend()` holds (local `APP_ENV` and a loopback `SUPABASE_URL`), and bind `python main.py` to `127.0.0.1`.
- **Confidence:** high that the code behaves this way (failing tests); medium on how often the configuration occurs.

### AUD-P3-07 (medium, low if no ciphertext has ever left the database): the self-export decrypts any v1 ciphertext a student files in a plain column

- **Where:** `backend/services/profile/full_export.py:128-140` (and `_binding` at `:119-125`, which is `None` for an unregistered column); `backend/services/encryption.py:421-427` (a v1 value with no binding skips the legacy-read check and opens with no AAD).
- **Severity and why:** medium. Any approved student can turn someone else's v1 ciphertext into plaintext, but must get the ciphertext from somewhere else: no API path was found that hands a student another user's ciphertext. Filed medium because production had RLS off on 35 tables reachable with the anon key until 2026-11-08, so ciphertext may already be outside. On production (the export is there with the same logic; `ENCRYPTION_WRITE_V2` defaults off, so current values are v1).
- **What happens:** a student puts foreign v1 ciphertext in a plaintext column of their own row (a session `topic`, a concept name), then exports their data. The export decrypts anything that looks like ciphertext, so the plaintext comes back. `ENCRYPTION_LEGACY_READS=refuse` does not stop it. A v2 value is refused.
- **Reproduce on the range:** as `sec-user-outsider`, `POST /api/graph/sec-user-outsider/nodes` with `concept_name` set to a v1 cell (the victim's stored `user_profiles.bio` was used), then `POST /api/profile/sec-user-outsider/export`: the body holds the victim's bio in plaintext. Evidence: `phase-4/P3-S2.txt`.
- **Test:** `test_aud1203_p3_isolation.py::test_self_export_does_not_decrypt_foreign_ciphertext_in_a_plain_column[allow]` and `[refuse]`.
- **Suggested fix:** decrypt only columns registered in `encryption.ENCRYPTED_COLUMNS` / `account_bundle.ENCRYPTED`; return every other column as stored.
- **Confidence:** high. Range capture with a real stored cell and two failing tests.

### Lows

Test file legend: P1 = `test_aud1203_p1_postgrest_filters.py`, P2 = `test_aud1203_p2_auth_session.py`, P3 = `test_aud1203_p3_isolation.py`, P5 = `test_aud1203_p5_uploads.py`, P6 = `test_aud1203_p6_clov.py`, INT = `integration/test_aud1203_range_db.py`. "Where" paths are under `backend/` unless they start with `frontend/`.

| Id | Title | Where (file:line) | Why low | Test | Fix (one line) | Confidence |
|---|---|---|---|---|---|---|
| AUD-P5-10 | Low, high on an affected runtime: on an older CPython 3.13 patch release the PDF bomb pre-flight never returns, so a 7 KB PDF wedges the worker or the API until restart | `services/pdf_safety.py:237-250` (loop at `:245-247`), reached from `services/extraction_service.py:212` and `routes/extract.py:133` | does not reproduce on the current `python:3.13-slim` (3.13.18), which the Dockerfile builds from, or on 3.14.10 | P5 `test_aud_p5_10_the_inflate_loop_stops_when_the_stream_has_ended`, `test_aud_p5_10_the_preflight_returns_for_a_two_megabyte_stream` (xfail only on an affected runtime) | break out of the loop on `d.eof`; pin the base image's patch version or assert a minimum at boot | high on 3.13.11 (`phase-5/parser-limits.txt` A and B, `phase-5/parser-limits-2.txt` G); the fixing patch release is not established |
| AUD-P1-01 | 65 `in.(…)` filters join ids bare; safe only because every id is server-minted | `services/notes_service.py:348`, `services/academics.py:562,576`, `services/quiz/signals.py:448`, `services/profiles.py:38`, 60 more in phase 1 | no attacker input reaches one today; on the range a comma in an id silently drops rows, no 500 | 4 xfails in P1, e.g. `test_display_name_lookup_sends_each_user_id_as_one_value` | one quoting `in_list()` in `db/connection.py` plus a source ratchet | high (65 call chains read; `phase-4/P1-S1-to-S6.txt`) |
| AUD-P2-02 | The calendar state cookie can be planted from a sibling subdomain, storing the victim's Google Calendar grant on the attacker's account | `routes/calendar_connect.py:71,140-149` | needs script on another `*.saplinglearn.com` host and the victim's consent click | P2 `TestCalendarStateCookieIsHostLocked::test_the_state_cookie_cannot_be_planted_by_a_sibling_subdomain` | `__Host-` name, callback on the cookie's host, require session user = cookie `uid` | medium (server side certain; cannot be shown on the range) |
| AUD-P3-01 | The school boundary on the shared class pool is inert: NULL schools pool together, unsourced chunks skip it, and a reader's school is whatever they self-enrolled in | `db/migrations/20261203060408_course_chunks_school_scope.sql:60-86` | one school in production today, so nothing crosses yet | INT `test_a_null_school_course_does_not_share_its_pool_with_another_of_the_same_code`, `test_a_shared_chunk_without_a_source_row_does_not_cross_schools`, `test_enrolling_in_one_course_does_not_open_another_courses_pool` | populate `courses.school_id` and make it NOT NULL; key the pool on the course id; treat NULL as no school | high (`phase-4/P3-S3.txt`, `P3-S4.txt`, `P3-S5.txt`) |
| AUD-P3-02 | Turning Class Intel off leaves the class aggregates the student fed | `services/course_context_service.py:302-303,428-446` | what stays is a concept name plus anonymous, model-written text that three students shared | P3 `test_optout_refresh_purges_stats_when_no_remaining_sharer_has_nodes`, `test_optout_refresh_drops_concept_rows_only_the_leaver_held` | delete stats rows not in the current refresh; purge when no nodes remain | high (`phase-4/P3-S6.txt`) |
| AUD-P3-04 | Moving a document to another course leaves its chunks in the old course's pool | `services/documents/library.py:171-175` | the student did share it with that class once | P3 `test_moving_a_document_to_another_course_reindexes_or_withdraws_its_chunks` | on a course change: withdraw, re-queue, re-index, as restore does | high (`phase-4/P3-S7.txt`, under `off` only) |
| AUD-P3-05 | A failed source-ledger write is recorded as a finished index, leaving a shared chunk that outlives its document | `services/chunk_visibility.py:268-279`, `services/document_indexing.py:465` | needs one failed write at the wrong moment | P3 `test_index_is_not_finished_when_the_source_ledger_write_failed` | report the failure and answer `partial` so the sweeper retries | high (code; effect in `phase-4/P3-S4.txt`) |
| AUD-P3-06 | A "school only" profile is listed by name on the everyone leaderboard | `routes/gamification.py:94-98,126` | name, id, level, XP and streak, to signed-in accounts only | P3 `test_everyone_leaderboard_does_not_name_a_school_only_student_to_an_outsider` | hide `school` rows from viewers who are not school peers | high (`phase-4/P3-S8.txt`) |
| AUD-P4-01 | `DELETE /api/admin/roles/{role_id}` with a non-UUID id is a 500 | `routes/admin.py:161`, `services/admin/roles.py:25` | admin with a fresh session only; nothing is written | INT `test_deleting_a_role_that_is_not_a_uuid_is_not_a_server_error` | validate the id as a UUID or handle the PostgREST 400 | high (`phase-4/AUD-P4.txt`) |
| AUD-P4-02 | `documents.folder_id` and `page_count` are missing from the student role's column grants | `db/migrations/20261108094130_rls_authenticated_grants.sql:161`, `db/migrations/20261125062932_library_folders.sql:55,70` | not exploitable; only bites under `enforce`, production runs `off` | INT `test_the_student_role_may_write_the_folder_column_the_library_writes` | a migration granting UPDATE on both columns | high (`phase-4/AUD-P4.txt`, `P3-S7.txt`) |
| AUD-P4-03 | `PATCH /api/documents/doc/{id}` returns the raw row, ciphertext included | `services/documents/library.py:171-175` | the caller's own document only | none | return the shape the list route returns | high (`phase-4/AUD-P4.txt`) |
| AUD-P5-01 | The SVG icon filter misses prefixed elements and ISO-2022-JP-hidden `<script>`; Chromium runs the script on direct navigation | `services/storage_service.py:419-464` | admin-only upload behind step-up; runs on the Storage origin, which holds no Sapling cookie; inert in `<image>`, how the app draws icons | 8 xfails in P5: `test_aud_p5_01_an_svg_icon_with_hidden_script_is_refused`, `test_aud_p5_01_an_svg_icon_with_embedded_html_is_refused` | see the note below | high (`phase-5/svg-icons.txt`) |
| AUD-P5-02 | UTF-16 and UTF-32 SVG is invisible to the active-content check; only the unrelated square check refuses it | `services/storage_service.py:458` (saved by `:395`) | refused today; no file was found that passes the square check | 5 xfails in P5: `test_aud_p5_02_the_active_content_check_itself_sees_utf16_script` | decode by BOM and declaration first, or refuse anything but UTF-8 | high (`phase-5/svg-icons.txt`) |
| AUD-P5-03 | CSS `@import` and `url()` in an SVG icon fetch from another host | `services/storage_service.py:419-464` | fetches only on direct navigation; a view beacon an admin would have to plant | 7 xfails in P5: `test_aud_p5_03_an_svg_icon_that_fetches_through_css_is_refused` | as AUD-P5-01 | high (`phase-5/svg-icons.txt`) |
| AUD-P5-04 | The icon route writes the Storage object under a free-text id before it checks the achievement | `services/admin/achievements.py:83-89` | admin only; leaves stray objects in the public bucket and a 500 | P5 `test_aud_p5_04_an_icon_for_no_achievement_writes_nothing` | type the id as a UUID and look the achievement up first | high (`phase-5/upload-inventory.txt`) |
| AUD-P5-05 | Bucket definitions are not in the repo, and the two that are disagree with the code | `db/migrations/0011_avatars_bucket.sql`, `db/migrations/0029_storage_lockdown_231.sql`, `services/storage_service.py:35` | no leak shown; it is why the audit cannot say what production's buckets allow | none (capture) | one migration that creates every bucket with its flag, size and MIME list, plus a boot check | high for the range (`phase-5/upload-inventory.txt`); production not seen |
| AUD-P5-06 | A replaced avatar of another file type stays stored and public | `services/storage_service.py:220-228` | the student's own old picture, at a URL built from their user id | none (capture) | one fixed key per user, or delete the other extensions on upload | high (`phase-5/upload-inventory.txt`) |
| AUD-P6-02 | Graded work outside three phrasings passes the share screen ("Score: 17/20 / Grade: B+", "Points earned", "my answers") | `services/share_screen.py:323-328` | needs the classifier to mislabel the file as course material, which was not tested with a real model | 3 xfails in P6: `test_graded_work_is_never_shared_on_the_classifiers_word` | match a filled score or grade without the qualifier word, and "my answers / submission" headings | high for the screen; classifier half untested |
| AUD-P6-03 | The untrusted envelope keeps 14 look-alike delimiters, and the tutor's `[STUDENT QUESTION]` marker can be forged inside a shared chunk | `services/prompt_safety.py:43-70`, `services/tutor/run.py:367` | nothing closes the envelope byte for byte; the effect of a look-alike on a model is unmeasured | 16 xfails in P6, e.g. `test_a_shared_document_cannot_read_as_closing_the_envelope_in_a_classmates_prompt` | neutralise on a folded copy, defang the section markers, add a per-request random token to the delimiters | high at the string level; model effect untested |
| AUD-P6-04 | A classmate's chunk counts as context for the concepts the tutor may add to the reader's graph | `services/tutor/run.py:364`, `agents/tools/graph.py:249-258` | integrity only, reader's own graph, 10 names a turn at mastery 0.0, needs a model that obeys | P6 `test_a_concept_named_only_in_a_class_chunk_is_not_a_valid_new_concept` | ground new concepts in the student's message, their own uploads and the catalog only | high that the check passes; model half untested |
| AUD-P6-05 | A class-level concept name (typed text, up to 200 characters) reaches classmates' quiz model outside the envelope | `agents/tools/graph_read.py:603-606` | only for a name three students share with the same model-written mistake | P6 `test_a_class_concept_name_reaches_the_quiz_model_inside_the_envelope` | wrap `related_concept` like the text beside it; cap aggregate concept names | high for the wrapping; not staged on the range |
| AUD-P6-06 | A tutor reply renders a link to any host, and an image the allowlist refuses becomes a link to the same URL | `frontend/src/components/chat/MarkdownChat.tsx:197-201,217-231` | one click, not zero; needs the model to emit the link | none new (the frontend's `MarkdownChat.images.test.tsx` pins today's behaviour) | render a refused image as plain text; strip or flag off-allowlist links on the server | high for the rendering; model half untested |

Notes the table cannot carry:

- **AUD-P5-10** was written up by phase 5 as high and re-ranked at wrap. `_flate` leaves its inner loop only when the decompressor's `unconsumed_tail` is empty, and older CPython 3.13 patch releases keep reporting the byte after the zlib data there once the stream has ended. Every PDF has an end-of-line at that spot, so any Flate stream that inflates past 1 MiB in a PDF with no text layer hangs the pre-flight. On the range (uv-built 3.13.11) a 6,716-byte PDF sent to `POST /api/extract/pdf` left `GET /api/health` timing out until the range was restarted, and the same shape through upload left the only worker at 100% CPU with its job `running`. The repro at 18:05 UTC: 3.13.11 hangs; `python:3.13-slim` today (3.13.18) and local 3.14.10 exit after one call; main's CI ran on 3.13.18 and is green. Which patch release fixed it is not established. Reachable today on the security range and on any dev or E2E venv that uv built on 3.13.11 or older; not on an image built from the current `python:3.13-slim`. `backend/Dockerfile` uses that floating tag for every stage, so the protection is whatever the tag pointed at on build day. The audit did not check what the running staging and prod images report.
- **AUD-P4-02** is not a security hole. It is filed because the hardening work is heading toward `db_user_scope=enforce`, and on the day of that flip students lose filing and course moves in the Library, with a `db.rls_denied` log line as the only signal.
- **AUD-P3-01** becomes a real cross-school leak the day a second school's catalog is loaded the way the first was (`courses.school_id` NULL) and shares a course code. In production every course is in the NULL pool today, so the check #980 added compares NULL with NULL for every reader. The canary walk labels its 15 retrieval hits `known` for this finding and AUD-P3-03.
- **The SVG fix (AUD-P5-01 to -03).** The serving half is what closes it: rasterise icons to PNG at upload (the route already accepts PNG and WebP), or keep SVG and serve it with `Content-Disposition: attachment`, `Content-Security-Policy: sandbox` and `nosniff`, which Supabase Storage does not set itself. If SVG stays, also replace the byte-pattern blocklist with parse-and-allowlist; it has now been bypassed three ways (prefix, encoding, CSS). AUD-P5-01 is medium if Storage is ever served under a `saplinglearn.com` name, because script on a sibling host is the attacker AUD-P2-02 describes. On a bucket built by the migrations the upload is refused outright (AUD-P5-05), so whether this is reachable in production depends on a dashboard setting.

## Maybe list

Looked risky, no concrete trigger. Not findings.

1. The handoff's browser binding is chosen by whoever starts the sign-in, and a wrong-browser exchange does not spend the token (confirmed as written on the range). No channel to read the victim's URL was found.
2. Starlette trims a leading control byte from a cookie name, so `__Host-` relies on the browser never replaying such a name. Not shown; the frontend's parser on Workers was not checked.
3. Legacy session graces are still accepted (a missing `typ`, a missing `iat`, the plain cookie name over https). No token that needs them can still be alive. Dead code on the verifier.
4. Some admin writes sit only behind the 12 h window, above all `POST /api/admin/email/suppressions/remove` and `PATCH /api/admin/roles/{id}`, and no test fails when a new destructive admin route ships without the 30 min check.
5. Revocation compares the frontend's clock with the backend's (seconds of skew at most), and no boot check refuses `SECURE_COOKIES=false` beside an https `FRONTEND_URL`.
6. The opt-out chunk resync is best effort: a background task, no retry, no sweeper. A failure leaves the setting reading "off" while some chunks stay shared.
7. Product decisions: `GET /api/profile/{id}` shows name, bio and location to anyone, signed in or not, while visibility is the default `public`; avatars are readable by anyone who knows a user id whatever the privacy setting.
8. `read_session_history` filters on the session id only. Safe while every caller's session id is route-verified, and it is the one tool the integration file does not test.
9. The self-export has no rate limit (about 30 paged scans plus decryption per call) and is open to pending accounts.
10. `linkedin_url` and `portfolio_link` on the careers form store any string, `javascript:` included. Nothing renders a job application today.
11. Mermaid diagrams are drawn from model text with `style-src` report-only, and a same-origin markdown image makes a cookie-bearing GET to any `/api/…` path. One browser check each.
12. Own-account prompt paths without the envelope: the topic checklist sends documents and assignment titles as bare JSON, and the quiz top-up re-feeds model-written stems raw.

Settled by a later phase and dropped: phase 1's question about PostgREST's answer to a split in-list (phase 4: a silent wrong result, not a 400), and phase 4's flag on typed concept names in class stats (phase 6: filed as AUD-P6-05). Smaller maybes are in the phase files.

## Fix plan

Written for the agent, or agents, that fix these. The audit fixed nothing. The findings above say what is wrong; this section says what to build, in what order, and how to know each piece is done. It was written from the audit's reading of the code at `df727b1d1`, so re-read each file before changing it: main has moved since.

### How to work

- **The tests are the definition of done.** Every finding with a test has a strict xfail that fails today on its own security assertion. A fix is finished when that test passes with its `xfail` marker removed, in the same commit as the fix. A strict xfail that starts passing turns the suite red, so a marker cannot be left behind by accident. Never loosen an assertion to get a pass. If a test asks for the wrong thing, change it openly and say why in the PR.
- **Start from the audit branch.** The tests are on `sec/overnight-audit-1203` (draft PR #990). Either #990 merges first and the fix work branches from main, or the fix branch is based on the audit branch. Do not copy the tests into another branch.
- **PR shape.** One umbrella branch, `fix/sec-audit-1203`, with one workstream PR per package opened against it; `/code-review` on each; one E2E cycle at the umbrella. Every new migration goes in one workstream PR (package 6). The exception is package 1, which is its own small PR to main so that it can be promoted to production alone.
- **No active testing outside the range.** The audit's rule still holds: nothing is sent at staging or production. Hermetic tests run locally. The six `INT` tests run only inside a sandbox against the range's database, because the integration lane truncates whatever database `backend/.env` names. Booting the range: `docs/security/sec-range.md`. No real keys and no real student data in it.
- **Gates before each PR**, from `backend/`: `ruff check .`, `python scripts/lint_ratchet.py`, `lint-imports`, `python scripts/type_ratchet.py`, and the pytest lane with CI's ignores. Do not export `SAPLING_MODEL_MODE` for the hermetic suite. Package 8 also touches the frontend: its lint, its vitest lane and the `eslint-suppressions.json` ratchet.
- **Repo rules that bite here.** Supabase only through `table()`; Storage only in `services/storage_service.py`; an `async def` handler never runs a sync database verb or a blocking parse inline; a migration is a new timestamp-named file, never an edit; a route file stays under 600 lines. Security fixes are not put behind a feature flag unless a package below says so.
- **Check the open PRs before starting a package.** #988 (multi-semester: school backfill, term-aware RAG) overlaps AUD-P3-01. #989 (schema hardening: RLS gaps) may already carry the AUD-P4-02 grant. #987 is the same `dockerd` bootstrap fix the audit branch carries. #984 (session renewal) merged after the audit's base and changed the auth files package 4 touches.
- **Record progress in Trov, not in new repo markdown.** Update this page's tracking table as packages land.

### Decisions needed from the owner

Each has a default. Where no answer comes, take the default and say so in the PR.

| # | Decision | Needed by | Default |
|---|---|---|---|
| 1 | AUD-P3-03: withdraw a deleted account's shared uploads at delete time, or only at the 30-day purge. Separately, whether to turn `account_purge` on. | package 3 | Withdraw at delete. Leave the flag as it is. |
| 2 | AUD-P5-01 to -03: stop accepting SVG for icons (PNG and WebP only), or keep SVG behind a parse-and-allowlist. | package 7 | Refuse SVG at upload. Count the SVG icons already stored and list them for the owner; convert none on production without their word. |
| 3 | AUD-P6-01: the structural fix (a second, tool-less model read before sharing). A per-document choice by the uploader is not an injection defence on its own, since an attacker chooses to share their own document; it is only worth adding beside an independent control like that one. | package 8 | Do only the screen and envelope work now. Decide the structural part after the real-mode run. |
| 4 | AUD-P3-01: the school boundary needs `courses.school_id` populated, which is #988's backfill. | package 6 | Key the pool on the course now; make the column NOT NULL only after #988 has landed. |
| 5 | AUD-P2-01: binding `python main.py` to `127.0.0.1` changes how a phone or a second machine reaches a dev backend. | package 4 | Bind to loopback for `python main.py`; containers keep `0.0.0.0` and rely on the loopback-database check. |
| 6 | Which maybe-list items to pick up (package 10), and which low-severity ratchets to delete instead of fixing. | end | None picked up; every ratchet kept. |

Not agent work, because each is deployed or dashboard state: `python --version` in the running API and worker images (AUD-P5-10); Supabase "Exposed schemas"; the production Storage buckets (needed before the AUD-P5-05 migration is written); one calendar connect on staging (needed before AUD-P2-02); and the real-model run of the Clov suite with a capped key.

### Packages, in order

Test ids are in the findings above. "Flips" is the number of strict-xfail cases the package must turn green.

**Package 0: make the range run the image's Python (tooling).** `scripts/sec-range/daytona-bootstrap.sh` took whatever CPython 3.13 the sandbox's uv offered (3.13.11) while the Dockerfile's image is 3.13.18. Install the image's patch release, and stop with a clear message when the interpreter differs. If uv cannot fetch it, run the backend from `python:3.13-slim` with the lock installed, as the audit's re-check did. Reconcile with #987. Done when the hermetic suite finishes on a fresh range (today it hangs in `tests/test_parser_bombs.py` there).

**Package 1: the production hotfix. AUD-P5-08, AUD-P5-10. Flips: 4, plus 1 that is an xfail only on an affected runtime.**
- `backend/routes/extract.py:125,133,179`: move the three parse calls off the event loop with `await asyncio.to_thread(...)`, as `routes/documents.py:290` does. A thread cannot be killed, so a slow parse still holds one of the pool's threads until package 2 gives it a deadline. Add a small cap on concurrent extract parses, answering 429 or 503 beyond it, so slow files cannot fill the pool.
- `backend/services/pdf_safety.py:245-247`: leave the inner loop when the decompressor reports `eof`.
- `backend/Dockerfile`: every stage uses the floating `python:3.13-slim` tag. Pin the patch release (3.13.18 or newer).
- Check on the range with the AUD-P5-08 repro: `GET /api/health` from a second client stays under 100 ms while the 15 KB PDF is parsing.
- `routes/extract.py` is byte-identical on production, so this PR is the one to promote. `pdf_safety.py` is not on production yet; that half rides with main.

**Package 2: parser limits. AUD-P5-07, AUD-P5-09. Flips: 4.** After package 1 (same call path).
- AUD-P5-07, `backend/services/archive_limits.py:105,130`: resolve the main document from `_rels/.rels` and never skip it, nor the parts its own relationships name for Mammoth to parse (styles, numbering, footnotes, comments). Keep skipping media that nothing parses. The DTD refusal must apply to those parts too. `tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight` must still pass: real documents with large embedded SVGs are not to be refused.
- AUD-P5-09, `backend/services/extraction_service.py:197-203`: run pypdf's text walk, and Mammoth's conversion, in a capped child process with a wall-clock deadline and a memory limit, built like the pdfium render child in `backend/services/pdf_sandbox.py`. Run the stream pre-flight before pypdf, not after, and bound the decoded bytes of a content stream. The same code serves the worker, the inline fallback (`backend/services/document_jobs.py:96,102`) and the extract routes; all three must get the deadline. A file that hits a limit ends as the existing "refused file" answer and a job in a clean `failed` state.
- Check on the range with `docs/security/audit-1203/evidence/phase-5/gen/gen_parser_cases.py`: worker memory stays bounded, the child is killed at the deadline, the job ends `failed`, and the next student's upload is picked up by the worker instead of going `inline`.
- What production's DOCX path does with the AUD-P5-07 file was not looked at. Say so when this is promoted.

**Package 3: the sharing lifecycle. AUD-P3-03, AUD-P3-02, AUD-P3-04, AUD-P3-05, AUD-P4-03, maybe-list item 6. Flips: 5 hermetic, 1 INT.**
- AUD-P3-03, `backend/services/profile/deletion.py:26-86`: after the account is hidden, run the two steps `routes/profile.py:372-384` runs when a student turns sharing off: the chunk resync and the class aggregate refresh for each offering. The resync reads the stored `share_class_context`, so make a soft-deleted account resolve to private in `chunk_visibility` instead of rewriting the student's setting. A chunk other students also contributed stays shared; that is the design (`course_chunk_contributors`). After-response work is best effort, so also add a pass to the daily `account_purge_sweeper` that withdraws anything a soft-deleted account still shares. That pass is also the backfill for accounts deleted before this fix, and it closes maybe-list item 6 if it covers opted-out accounts too.
- AUD-P3-02, `backend/services/course_context_service.py:302-303,428-446`: delete the stats rows that are not in the current refresh, and purge when no remaining sharer has nodes.
- AUD-P3-04 and AUD-P4-03, `backend/services/documents/library.py:171-175`: on a course change, withdraw the chunks and re-queue the index as restore does; return the shape the list route returns, never the raw row. AUD-P4-03 has no test: write it first.
- AUD-P3-05, `backend/services/chunk_visibility.py:268-279` and `backend/services/document_indexing.py:465`: a failed source-ledger write is reported, and the index answers `partial` so the sweeper retries.

**Package 4: sign-in and configuration. AUD-P2-01, AUD-P2-02. Flips: 8.**
- AUD-P2-01, `backend/config.py:274-306,330-335` and `backend/services/auth/dev_login.py:24-32`: arm test-login, and accept an empty or committed `SESSION_SECRET`, only when `APP_ENV` is local and `SUPABASE_URL` is loopback. `db.seed_helpers.is_local_backend()` (`backend/db/seed_helpers.py:36`) is that predicate and reads the environment directly; check for an import cycle before `config.py` imports it, and move it to a module both can read if there is one. A public hostname over plain http must count as a deployment. `tests/test_config_validation_failclosed.py::test_local_or_plain_http_frontend_is_not_a_marker[http://staging.saplinglearn.com]` asserts the opposite today and has to change with it. Because the predicate reads the environment, the tests that patch `config.SUPABASE_URL` (the loopback control among them) must set `SUPABASE_URL` in the environment too, for both the loopback and the hosted case: CI's environment holds `https://dummy.supabase.co`, so a patched attribute alone would refuse the loopback login. Update `backend/.env.example:44,97`. Bind per decision 5 (`backend/main.py:620`).
- Check that the E2E slots and the range still sign in through test-login (both are local mode on a loopback database): one `make e2e` cycle.
- AUD-P2-02, `backend/routes/calendar_connect.py:71,140-149`: name the state cookie `__Host-…` over https and plain over http, the way `services/session_tokens.session_cookie_name` does, and require the signed-in user to equal the cookie's `uid` at the callback. A `__Host-` cookie is host-only, so the callback must land on the host that set it: wait for the owner's staging check of `GOOGLE_REDIRECT_URI` before merging this half.

**Package 5: small data-shape fixes. AUD-P3-07, AUD-P3-06, AUD-P4-01. Flips: 3 hermetic, 1 INT.**
- AUD-P3-07, `backend/services/profile/full_export.py:119-140`: decrypt only columns registered in `encryption.ENCRYPTED_COLUMNS` (or `account_bundle.ENCRYPTED`); return every other column as stored.
- AUD-P3-06, `backend/routes/gamification.py:94-98,126`: hide `school` profiles from viewers who are not school peers.
- AUD-P4-01, `backend/routes/admin.py:161` and `backend/services/admin/roles.py:25`: type the id as a UUID so a bad one is a 404 or 422.

**Package 6: migrations, one PR. AUD-P4-02, AUD-P3-01, AUD-P5-05. Flips: 4 INT.**
- AUD-P4-02: done by #989 for `documents.folder_id` (see "Since the audit"). Do not grant `page_count`: #989 left it out on purpose, it is written at insert only.
- AUD-P3-01, a new version of `app_auth.chunk_in_reader_school` and `match_course_chunks` (today in `20261203060408_course_chunks_school_scope.sql:60-146`). Three parts: two NULL schools are not the same school; a shared chunk with no source row is refused, not passed (count and backfill the missing source rows first); and the reader must be enrolled in the chunk's own course, because a school inferred from any self-enrolment opens every pool with that code. Coordinate with #988.
- Optional second line of defence for AUD-P3-03 in the same function: a chunk whose only contributors are soft-deleted is not returned.
- AUD-P5-05: one migration that creates every bucket the code uses with its public flag, size limit and MIME list, plus a boot check in `services/storage_service.py`. It needs the owner's listing of production's buckets first, so that it does not change production's behaviour by surprise.
- Replay the whole migration set on a clean scratch database before opening the PR. The agent does not run migrations against staging or production.

**Package 7: icon and avatar storage. AUD-P5-01, -02, -03, -04, -06. Flips: 21.**
- Per decision 2, `backend/services/storage_service.py:395-464`. If SVG is refused, the three filter findings close together. If SVG stays, replace the byte-pattern blocklist with a real parse and an allowlist of elements, attributes and CSS, after decoding by BOM and declaration (or refusing anything but UTF-8).
- AUD-P5-04, `backend/services/admin/achievements.py:83-89`: type the id as a UUID and look the achievement up before writing the object.
- AUD-P5-06, `backend/services/storage_service.py:220-228`: one fixed key per user, or delete the other extensions on upload. No test: write it first.

**Package 8: what reaches Clov's prompt. AUD-P6-01 (screen half), AUD-P6-02 to -06. Flips: 55.**
- AUD-P6-01 and -02, `backend/services/share_screen.py`: the persona names ("Clov", "Sapling"), the missing override verbs, the other languages, folding (accents, split letters, base64 and ROT13 with a decode hint), tool and mastery phrasing, classifier steering, and filled score or grade lines. A block only ever tightens, so the cost of a wrong rule is a real syllabus that stops being shared: the benign corpus in `tests/test_share_screen.py` (`BENIGN`, and the eval-corpus check above it) must stay unflagged, and any real course text that newly blocks is reported in the PR.
- AUD-P6-03, `backend/services/prompt_safety.py:43-70` and `backend/services/tutor/run.py:367`: neutralise delimiters on a folded copy, defang the section markers inside untrusted text, and add a per-request random token to the envelope's delimiters.
- AUD-P6-04, `backend/services/tutor/run.py:364` and `backend/agents/tools/graph.py:249-258`: a new concept is grounded in the student's message, their own uploads and the catalog, not in a classmate's chunk.
- AUD-P6-05, `backend/agents/tools/graph_read.py:603-606`: wrap `related_concept` like the text beside it and cap aggregate concept names.
- AUD-P6-06, `frontend/src/components/chat/MarkdownChat.tsx:197-201,217-231`: a refused image renders as plain text, not as a link. `MarkdownChat.images.test.tsx` pins today's behaviour and changes with it.
- Check with the Clov suite in function mode (`backend/scripts/security/README.md`): the `STEALTH_*` documents are no longer indexed `shared`. The real-mode run stays with the owner, and AUD-P6-01's structural fix waits on decision 3.

**Package 9: PostgREST in-lists. AUD-P1-01. Flips: 4.** Last, in its own PR, because it touches about 65 call sites and will conflict with everything open.
- Add one `in_list(values)` beside `pg_quote_value` (`backend/db/connection.py:360`) that quotes every element, and use it at each site listed in `phase-1-postgrest-filters.md`.
- Add a source ratchet test that fails on a hand-built `in.(…)`.
- Quoting changes the filter string on the wire. Test fakes that parse or compare the literal string will need the same change.

**Package 10, only on the owner's word: maybe-list items.** Worth doing if asked: item 4 (a test that fails when a destructive admin route ships without the 30-minute step-up), item 9 (rate-limit the self-export and close it to pending accounts), item 10 (validate URL schemes on the careers form), item 12 (the untrusted envelope on the topic checklist and the quiz top-up), item 3 (delete the legacy session graces, after re-reading #984).

### What can run in parallel

Packages 1, 4, 5, 7 and 8 touch disjoint files and can each go to their own agent in their own worktree. Package 2 follows package 1. Packages 3 and 6 share the design of AUD-P3-03 and AUD-P3-01 and should be one agent, or run one after the other. Package 9 is last.

### Finishing

- No `xfail(strict=True, reason="AUD-…")` is left in `backend/tests/`, except for a finding the owner chose not to fix, and that one says so in its reason.
- `python -m sec_range --canaries` exits 0 on a fresh range (it exits 1 today for AUD-P3-01 and AUD-P3-03). Then wire it into `make sec` and drop its `known` labels.
- The access matrix is still 462 probes with 0 findings under `db_user_scope=enforce` and under `off`, and the six `INT` tests pass in the sandbox.
- One E2E cycle (`make e2e`) on the umbrella branch, then `/code-review`, then the owner merges. Promotion to production is the owner's, through `make promote`.

### Tracking

| Package | Findings | Flips | Migration | On production today | Status |
|---|---|---|---|---|---|
| 0 | range tooling | 0 | no | no | open |
| 1 | AUD-P5-08, AUD-P5-10 | 4 (+1 conditional) | no | AUD-P5-08 yes | code and tests are in #990, with the audit; the repro over HTTP on a range has not been run |
| 2 | AUD-P5-07, AUD-P5-09 | 4 | no | AUD-P5-09 yes | open |
| 3 | AUD-P3-03, -02, -04, -05, AUD-P4-03 | 5 + 1 INT | no | AUD-P3-03 yes; the rest not checked | open |
| 4 | AUD-P2-01, AUD-P2-02 | 8 | no | developer-side; not checked | open |
| 5 | AUD-P3-07, AUD-P3-06, AUD-P4-01 | 3 + 1 INT | no | AUD-P3-07 yes | open |
| 6 | AUD-P4-02, AUD-P3-01, AUD-P5-05 | 4 INT | yes | only under `enforce` or a second school | partly done by #989 (AUD-P4-02 and the enrollment part of AUD-P3-01); 2 INT left |
| 7 | AUD-P5-01 to -04, AUD-P5-06 | 21 | no | depends on a bucket setting | open |
| 8 | AUD-P6-01 to -06 | 55 | no | AUD-P6-01 yes | open |
| 9 | AUD-P1-01 | 4 | no | no attacker input reaches it | open |

The flips add up to 104 hermetic and 6 `INT`, which is every strict xfail the audit added.

## Decisions made for you during the run

- **Audit docs went in the repo, not Trov.** The standing rule sends docs to Trov, but the brief names `docs/security/audit-1203/` and is newer. The report was posted to Trov afterwards, on request (page `sapling-security-audit-2026-12-03`, staged for approval).
- **Strict xfails were written for low findings too** (the brief asks for medium and up): 4 in phase 1, 8 in phase 3, most of phase 5 and phase 6. The PR adds about 110 strict xfails in total. Delete the ones you do not want as ratchets.
- **One xfail deliberately contradicts an existing passing test.** `test_aud1203_p2_auth_session.py::TestLocalModeAgainstAHostedDatabase::test_a_public_hostname_over_plain_http_is_a_deployment` asks for the opposite of `test_config_validation_failclosed.py::test_local_or_plain_http_frontend_is_not_a_marker[http://staging.saplinglearn.com]`. Both are left as they are; the fix for AUD-P2-01 has to change the old one.
- **Severity calls you may want to undo.** AUD-P5-08 is high although availability only. AUD-P5-10 was high in phase 5 and is low here after the re-test on the image's Python. AUD-P3-03 and AUD-P3-07 are medium although neither needs or gives a direct cross-user read. AUD-P6-01 is medium, not high, because no harm is shown without a model. AUD-P2-02 is a low finding, not a maybe, because sec2 M1 names the sibling-subdomain attacker as in scope. "Enrolment is self-service" is recorded as a design fact, not a finding.
- **The range was booted from the audit branch and held**, not run once and torn down, and its bootstrap was fixed (`dockerd` off `PATH`) instead of worked around. It was tested under both `enforce` and `off`.
- **The canary walk is not wired into `make sec`.** It would turn the baseline red while AUD-P3-01 and AUD-P3-03 are open. The canary seed is wired in, and it changes the victim persona (display name, bio, location) and adds two personas, `sec-user-noschool-a` and `-b`.
- **The API freeze was demonstrated once, on purpose**, knowing it meant restarting the range. Memory cases were stopped at 2.3 GB; nothing was scaled to an OOM of the sandbox.
- **Range-only changes that went with the sandbox:** a headless Chromium was installed to see whether the SVGs run, the range's `avatars` bucket was widened to accept SVG for one run, and an `application_resumes` bucket was created. The integration lane was run inside the sandbox against the range database.
- **Real mode was not run and no key was looked for.** The Clov payload file and the suite script were changed (six cases, a new judge); the suite's README was not.
- **The draft PR is #990, titled `test(sec): …` rather than the brief's `sec: …`**, because the repo's `pr-hygiene` check refuses a title without one of its type prefixes. `main` was merged into the branch first. Its Security check is red for a reason outside this branch: gitleaks reports 27 hits in `docs/design/quiz-v2-reference/*.html` from commit `c51e5e0` on `origin/feat/quiz-v2`. Backend (pytest), integration and hygiene pass.
- **Rate limits raised: none.** When the upload limit stopped a persona, the next persona carried on.
- **P2-S10 was not attempted** (it needs a request from outside the sandbox). AUD-P6-05 was not staged with three accounts.
- **Sub-agents were used in phases 3 and 6**, and their claims were re-read against the code. One slip, reported by the sub-agent itself: it read four `"version"` lines under the primary checkout's `frontend/node_modules`. Read-only, nothing written.

## Where everything is

- The brief: `docs/security/audit-1203/PROMPT.md`. Run state and all 49 decisions: `docs/security/audit-1203/STATE.md`.
- Phase files, same directory: `phase-1-postgrest-filters.md`, `phase-2-auth-session.md`, `phase-3-isolation-map.md`, `phase-4-range.md`, `phase-5-uploads-parsers.md`, `phase-6-clov-injection.md`.
- Evidence: `docs/security/audit-1203/evidence/phase-4/` (one file per suspect, the baseline matrix, `canary-walk.txt`, `AUD-P4.txt`), `evidence/phase-5/` (`upload-inventory.txt`, `svg-icons.txt`, `parser-limits.txt`, `parser-limits-2.txt`, `recheck-py31318.txt`, `restore-requeue.txt`, `gen/gen_parser_cases.py`), `evidence/phase-6/` (`suite-function-mode.txt`, `suite-function-mode-run2.txt`). No cookie or token values are in them, and no generated attack file was committed.
- Tests: `backend/tests/test_aud1203_p1_postgrest_filters.py`, `test_aud1203_p2_auth_session.py`, `test_aud1203_p3_isolation.py`, `test_aud1203_p5_uploads.py`, `test_aud1203_p6_clov.py`, `backend/tests/integration/test_aud1203_range_db.py`, `backend/tests/test_sec_range_canary.py`. How to run them from a worktree is at the end of `STATE.md`.
- Tooling: `backend/sec_range/canary.py`, `backend/sec_range/retrieval.py`, `backend/sec_range/__main__.py` (`--canaries`), `backend/db/seed_sec_personas.py`, `scripts/sec-range/daytona-bootstrap.sh`, `backend/scripts/security/clov_payloads.json`, `backend/scripts/security/clov_injection_suite.py`.
