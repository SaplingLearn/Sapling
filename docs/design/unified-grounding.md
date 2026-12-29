# Unified grounding: one base for what generation reads

Status: built (branch `feat/unified-grounding`): the base, with study guides, flashcards, the quiz and tutor artifacts on it.

## Problem

Before this change, four generators read course material and the student's mastery, each its own way:

| Feature | Material | Mastery |
|---|---|---|
| Study guides (`services/study_guides/materials.py`, `signals.py`) | the chosen documents' `extracted_text`/`summary`/`concept_notes`, cut to 60K total / 10K per source / 30 sources; never `course_chunks` | `learner_state` decayed skill (A160) via `signals.askills` |
| Flashcards (`services/flashcards/context.py`) | up to 50 documents' `summary` + `concept_notes`, no text, no retrieval | `graph_nodes.mastery_score` (the stored mirror, not decayed) |
| Quiz (`services/quiz/grounding.py`, `services/quiz_v2/wire.py`) | catalog chunk + `retrieve_chunks_detailed` k=5 (shared + own), with E8 diagnostics; quiz v2 its own copy at k=8 | its own reads (`quiz_learning`) |
| Tutor artifacts (`services/tutor_artifacts/generation.py::_passages`) | `retrieve_chunks_detailed` k=6 | none |

So one concept can read as weak on one screen and fine on another, a guide
section never sees the later part of a long lecture, and flashcards never see
a document's text.

## Design

A domain package, `backend/services/grounding/`, reached through its
`__init__` only (`.importlinter` domains contract). **The base is the same
for every feature; a `GroundingSpec` (the per-feature params) decides what
is read and how much.**

```python
@dataclass(frozen=True)
class DocumentRead:          # the student's OWN live documents, never another student's
    material_ids: tuple[str, ...] | None = None   # None = every offering of the course, newest max_sources kept
    columns: tuple[Literal["summary", "concept_notes", "extracted_text"], ...] = ("summary", "concept_notes")
    max_sources: int = 30        # with ids: past it the LAST ids given are kept
    per_source_chars: int | None = 10_000   # None = no per-source cap
    total_chars: int | None = 60_000        # each source gets an even share; None = no total
    order: Literal["oldest_first", "newest_first"] = "oldest_first"   # labels S1.. in this order

@dataclass(frozen=True)
class PassageRead:           # retrieval over course_chunks, the reader always named
    query: str
    k: int = 5
    scope: Literal["course", "documents"] = "course"   # "documents" = only those documents' chunks (retrieve_document_chunks)
    include_shared: bool = True    # False = rows the reader uploaded or contributed to only (fail-closed)
    include_catalog: bool = False  # the BU catalog block (quiz); a retrieved row repeating it is dropped
    document_ids: tuple[str, ...] | None = None    # scope="documents"; None = the spec's DocumentRead result
    k_per_document: int = 3
    max_chars: int | None = None   # each passage cut to this
    coverage: bool = False         # count the reader's indexed chunks when nothing came back (quiz E8)

@dataclass(frozen=True)
class LearnerRead:
    skills: bool = True            # the ONE skill read: A160 decayed belief, None = Not started
    mistakes: bool = False         # quiz_context digests
    max_mistakes: int = 12
    max_mistakes_per_concept: int = 3
    mistake_concepts: tuple[str, ...] | None = None   # None = every concept, in the tree's order
    weak_limit: int | None = None  # also return the N weakest (Not started / Getting started), weakest first

@dataclass(frozen=True)
class GroundingSpec:
    feature: str                   # names tool_signals reports (<feature>_mastery ...) and retrieval events
    documents: DocumentRead | None = None
    passages: PassageRead | None = None
    learner: LearnerRead | None = None
```

`agather(user_id, course_id, spec, *, offering_id=None, semester=None) ->
Grounding` (async) and `gather(...)` (sync twin, for callers already in the
threadpool; module `gathering.py`) return one typed bundle: `sources`
(`SourceDoc`: id, file name, label, budgeted `body`, plus `summary`/`notes`/
`text`), `passages` (`Passage`: id, text, doc id, similarity, category),
`catalog`, `skills` (`ConceptSkill`: node id, name, skill or None, tier),
`weak` (names), `mistakes` (`Mistake`: `m1`.., concept, text) and
`diagnostics` (documents / passages / learner failed, passages skipped,
`bu_code`, `resolution_failed`, `course_chunks`) so the quiz's E8 reporting
keeps working. A gather never raises.

Documents come from `offering_id` alone when given, else STRICTLY the
course's offering for `semester`, else every offering of the course
(flashcards' rules, `offerings.py`). A course named only by name is matched
against the student's enrolled courses (`enrolled_course_by_name`). The
course's index has no term (chunks are keyed on the BU code), so when
`offering_id` or `semester` narrows the documents, a course-wide passages
read is skipped rather than serving another term's passages; a
documents-scope read follows the narrowed documents and is kept.

The readers are public for a feature that reads in stages or must refuse on
a failed read (the study guide does both): `aread_documents`/
`read_documents`, `aconcept_names`, `aread_passages`/`read_passages`,
`aread_learner`/`read_learner`, `askills`/`skills`, `amistakes`/`mistakes`,
`weakest`, `aconcept_node`, `acourse_for`/`course_for`,
`aoffering_ids_for`/`offering_ids_for`.

Every read keeps the rules it has today: documents are the student's own and
decrypted with `bind=`; retrieval always names its reader (`user_id`);
zero-row reads go through `tool_signals.report_empty_result` (the learner
reads always; documents only for a whole-course read, the slice the
`HAS_DOCUMENTS` probe asks about); a failed read degrades to empty, never
breaks generation (except where a feature refuses today, e.g. a guide with
no readable source).

`rag_service` gained the two smallest options this needed:
`retrieve_chunks_detailed(..., own_only=True)` and
`retrieve_document_chunks(..., own_only=True)` keep only rows the reader
uploaded or is a recorded contributor to (`_own_chunk_ids`, ids only; a
failed ownership read is a failed retrieval with no rows), and
`query_embedding_enabled()` lets a documents read skip its database reads in
function mode.
`retrieve_document_chunks`' ledger scan (at most 400 chunks) gives every
document its share once the documents produced more than that: one read per
document of an equal share, in chunk-id order, so a guide over many
lectures never ranks only the oldest ones.

Each feature keeps a named profile in `services/grounding/profiles.py`
(`study_guide(...)` with its parts `study_guide_documents`/
`study_guide_learner`/`study_guide_passages`, `flashcards(...)`, `quiz(...)`,
`tutor_artifact(...)`) built with `dataclasses.replace` from the defaults,
so the differences between features are a few visible params, not separate
pipelines. The last three are stubs with their intended params until phase 2
moves those features.

### Phase 1 (this branch)

- The package, built by moving `study_guides/materials.py`'s document
  reading, `study_guides/signals.py`'s skill and mistakes reads and
  `flashcards/context.py`'s offering rules (copied, flashcards unchanged
  until phase 2).
- Study guides on it: `materials`, `signals` and `inputs` are thin uses of
  the `study_guide` profile with the same public names, budgets and rules
  (own documents only, never the class pool).
- Section passages (below).

### Phase 2

Flashcards, tutor artifacts and the quiz move onto their profiles.

**Quiz (done).** `_course_material` is `read_passages` over
`profiles.quiz_passages(concept)` (catalog, k=5, shared + own, coverage),
handed the BU code the quiz already resolved off its one `courses` read
(`read_passages(..., course_code=)`), and formats the passages with
`format_rag_context`: the block, `CourseMaterial`'s fields and the E8
reasons are unchanged (`tests/test_quiz_grounding_base.py` pins the block
byte for byte). Quiz v2's per-concept read (`wire._retrieve_sync`) is the
same profile at k=8 with no coverage count. The quiz's `_course_chunk_coverage`
and its catalog/retrieval copies are gone: `passages.course_chunk_coverage`
and `_catalog` are the only ones. Mastery did not move: none of the quiz's
reads is the A160 skill (the plan ranks on `planning_p` and the prior, the
difficulty on the decayed belief with or without a graded answer, the
results on a before/after snapshot that starts unmeasured nodes from their
stored score, quiz v2 on `shown_mastery`, which shows a mastered concept as
1.0 and Not started as 0).

**Flashcards (done).** `flashcards/context.py::_course_grounding` resolves
the course (`grounding.course_for`: the `course_id` sent, else the topic
matched against the student's ENROLLED courses) and makes one sync `gather`
over `profiles.flashcards(topic, weak_concepts=...)`: the student's own
documents of the course's offerings (strictly the `semester`'s when one is
picked), 50 newest, summary + concept notes, no budget; 4 passages for the
topic over the course's index (class pool + own rows, 2,000 characters
each; none when a `semester` is picked, the index has no term); and the A160 skill's 15 weakest concepts (Not started as 0, weakest
first, then the cap). The feature keeps two rules of its own: a topic that is
itself one of the course's concepts gets no other weak concepts, and an
on-topic deck (the Tutor's) makes no learner read. No course means no
documents, no passages and no weak concepts. Flashcards' own copies of the
document read, the enrolled-name match and the `mastery_score` weak read are
gone; `grounding/offerings.py` is the only home of the offering rules. The
passages go into the prompt's one untrusted envelope as `COURSE PASSAGES`;
with none the prompt is the old one byte for byte. The generate path's
`llm_usage` row now names the student explicitly.

**Tutor artifacts (done).** `generation._passages` is a sync `gather` over
`profiles.tutor_artifact(topic)` (k=6, the course's index, the student named
as the reader); a failed retrieval writes without passages, as before, and
so do passages that do not cover the topic (`grounding.covers`,
`coverage.py`: the one rule, also used to choose a topic guide's documents
through `profiles.study_guide_topic`). The
cheat sheet's mistakes stay `tutor_artifacts/mistakes.py::mistake_log`: it
reads finished multiple-choice misses (`quiz_attempts` + `quiz_responses`:
question, the student's answer, the key, the explanation), screened by the
integrity guard and shared with the Tutor's Mistakes pane, which is not the
base's `quiz_context` digest read. `tutor_attachments.py` stays on
`rag_service.retrieve_document_chunks`: its ids are already checked as the
student's own (the base would read them again), it keeps every attached
file's top 3 with no overall cap, and it falls back per file to the
document's text, which a `PassageRead` has no notion of.

## Behaviour changes, on purpose

- **One mastery read.** Every generator reads the A160 skill (decayed BKT,
  `opps > 0` else Not started). Flashcards' weak concepts move off the
  `graph_nodes.mastery_score` mirror onto it.
- **Study guide sections read the deep parts of long lectures.** Besides the
  overview text, each section gets passages retrieved from the chosen
  documents for its concept and main idea (`scope="documents"`,
  `include_shared=False`, 2 per document, 6 in all, 2,000 characters each),
  so the guide is no longer limited to each source's first ~2K characters. A
  passage the source's text already holds is dropped. They go into the
  section (and block-rewrite) message as `PASSAGES`, each enveloped as
  untrusted input under its source's label, so a citation of one is a
  citation of its source; `verify` counts a passage as its source's text (a
  chart may plot its numbers). Retrieval off (function mode, no key: no
  database read at all), failed, or empty: no `PASSAGES` part, and the
  section is written exactly as before.
- **Flashcards read passages** for the topic as well as summaries and notes.
- **Flashcards' weak concepts stay in the course, and need one.** A topic
  with no course (free text, or a name the student is not enrolled in) gets
  no weak concepts, as it already got no documents; it used to get the
  weakest of every concept in every course. A topic naming an enrolled
  course without a `course_id` now gets that course's. A document with
  nothing to read (no summary, no notes) is no longer sent as a bare file
  name, so `documents_found` counts only readable ones.
- **Tutor artifacts' passages are found.** The artifact retrieved with the
  abstract course id as the index partition, which is the BU code, so it
  matched nothing; the base resolves the BU code first.

## Out of scope here

- The Study hub computes readiness in the browser from `mastery_score`
  (`frontend/src/components/study/studyModel.ts`). Moving it to the nodes'
  `skill` waits for #1030, which rewrites those files.
