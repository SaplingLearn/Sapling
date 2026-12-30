"""Grounding: ONE base for what every generator reads (course material and
the student's mastery), with per-feature params, not separate pipelines.
Design and contract: docs/design/unified-grounding.md.

A domain package, reached through this ``__init__`` only (.importlinter):
import ``services.grounding`` and use ``grounding.<name>`` /
``grounding.profiles.<name>``, never a submodule.

The shape
---------
- `GroundingSpec` (``spec.py``) names the feature and up to three parts:
  `DocumentRead` (the student's OWN documents, opened and budgeted),
  `PassageRead` (retrieval over ``course_chunks``: scope "course" or
  "documents", ``include_shared``, ``include_catalog``, ``coverage``,
  ``max_chars``) and `LearnerRead` (the A160 skill, weak concepts,
  quiz-history mistakes).
- `agather(user_id, course_id, spec, *, offering_id=None, semester=None)`
  returns a `Grounding` bundle: ``sources``, ``passages``, ``catalog``,
  ``skills``, ``weak``, ``mistakes`` and ``diagnostics``. It never raises: a
  failed part is empty with its flag set. `gather` is its sync twin, for a
  caller already in the threadpool (module ``gathering.py``: the package's
  ``gather`` attribute is the function).
- The readers are public too, for a caller that reads in stages or refuses
  on a failed read (the study guide does both): `aread_documents` /
  `read_documents`, `aconcept_names`, `aread_passages` / `read_passages`,
  `aread_learner` / `read_learner`, `askills` / `skills`, `amistakes` /
  `mistakes`, `weakest`, `aconcept_node`, and the offering resolution
  (`acourse_for` / `course_for`, `aoffering_ids_for` / `offering_ids_for`,
  which keep flashcards' semester rules). The readers raise on a database
  error; `read_passages` never raises (it reports ``failed``/``skipped``).

Rules every read keeps: documents are the reader's own, opened with
``bind=``; retrieval always names its reader, and ``include_shared=False``
returns the reader's own rows only (uploaded or contributed, fail-closed);
zero-row learner reads, and a gather's whole-course documents read, report
through `tool_signals.report_empty_result`; async readers never call a sync
DB verb on the loop (``a*`` verbs, or the threadpool).

Does the material cover the topic?
----------------------------------
Retrieval returns the course's best chunks, not chunks about the topic. A
generator that may write without the course asks `covers(topic, [(text,
similarity), ...])` (``coverage.py``, pure) before it hands any over.

Adding a profile
----------------
1. In ``profiles.py``, write ``def <feature>(<per-call values>) ->
   GroundingSpec`` that `dataclasses.replace`s the module defaults
   (``_DOCUMENTS``, ``_PASSAGES``, ``_LEARNER``) with only the params the
   feature changes, and gives the spec ``feature="<feature>"`` (it names the
   `tool_signals` reports, ``<feature>_mastery`` ..., and the retrieval's
   ``rag.retrieval_failed`` events). A feature that reads in stages also
   exposes the parts (``study_guide_documents``, ``study_guide_learner``,
   ``study_guide_passages``).
2. In the feature, call ``await grounding.agather(user_id, course_id,
   grounding.profiles.<feature>(...))`` (or the readers, in stages) and
   format the bundle into its prompt. Wrap every source and passage as
   untrusted document input (`prompt_safety.wrap_untrusted`, a server-owned
   label as its ``source``).
3. Test the profile's params (tests/test_grounding.py). Tests patch names
   where they are looked up: ``services.grounding.documents.table``;
   ``services.grounding.learner.{table,read_states,report_empty_result,
   report_empty_result_async}``; ``services.grounding.passages.table`` and
   the ``rag_service`` functions it calls (``retrieve_chunks_detailed``,
   ``retrieve_document_chunks``, ``query_embedding_enabled``);
   ``services.grounding.gathering.report_empty_result*``. A feature's own
   tests should rather patch the feature's thin wrappers.
"""
from services.grounding import profiles, provenance
from services.grounding.bundle import (
    ConceptSkill,
    Diagnostics,
    Grounding,
    Learner,
    Mistake,
    Passage,
    Passages,
    SourceDoc,
)
from services.grounding.coverage import covers, names_class
from services.grounding.documents import (
    MAX_ID_CHARS,
    aconcept_names,
    aread_documents,
    read_documents,
    source_chars,
)
from services.grounding.gathering import agather, gather
from services.grounding.learner import (
    aconcept_node,
    aread_learner,
    amistakes,
    askills,
    mistakes,
    read_learner,
    skills,
    weakest,
)
from services.grounding.offerings import (
    acourse_for,
    aoffering_ids_for,
    course_for,
    enrolled_course_by_name,
    offering_ids_for,
)
from services.grounding.passages import aread_passages, course_chunk_coverage, read_passages
from services.grounding.spec import DocumentRead, GroundingSpec, LearnerRead, PassageRead

__all__ = [
    "MAX_ID_CHARS",
    "ConceptSkill",
    "Diagnostics",
    "DocumentRead",
    "Grounding",
    "GroundingSpec",
    "Learner",
    "LearnerRead",
    "Mistake",
    "Passage",
    "PassageRead",
    "Passages",
    "SourceDoc",
    "aconcept_names",
    "aconcept_node",
    "acourse_for",
    "aread_documents",
    "agather",
    "aread_learner",
    "amistakes",
    "aoffering_ids_for",
    "aread_passages",
    "askills",
    "course_chunk_coverage",
    "course_for",
    "covers",
    "enrolled_course_by_name",
    "gather",
    "mistakes",
    "names_class",
    "offering_ids_for",
    "profiles",
    "provenance",
    "read_documents",
    "read_learner",
    "read_passages",
    "skills",
    "source_chars",
    "weakest",
]
