"""Check item models, identity, selection, validation (spec §2, §3.4, §3.5, §4;
§13 A2, A17, A22, A23).

Pure: imports nothing from agents/, db/, services/. The hash normalization is
a deliberate copy of services/quiz/identity.py's idea, versioned separately —
the two identities must be able to change independently. Items are course
assets keyed on (course_id, concept_key); the concept_key rule itself lives in
services/graph_service._normalize_concept and is applied by the service.

References are model-generated and unverified (A17): nothing here calls them
verified, and `canonical_verified` is never set true by this package (A22).

Every item states its final answer as a structured field (§13 A34): the
generator knows the answer, so it says it, and nothing parses a reference for
one. `answer_tokens` is the one reading of such an answer — validate_draft
checks a draft's final_answer with it, and PKG-06's learning/leak.py matches
the stored final_answer in tutor text with it. It lives here, not in leak.py,
because the upload path (which validates drafts) must not load the dark
PKG-06 layer.

An mc_reason draft states its options as objects (§13 A37): each option's text,
whether it is the correct one, and — on a distractor — its own misconception,
a key and a sentence naming the mistake that makes it tempting. It carries no
letters and no wrong-reason lists of its own: `common_wrong` takes the item's
common wrong reasons from its distractors, so there is nothing for a key to
cross-reference. `repair_draft` makes the repairs that need no guess,
`validate_draft` names every remaining fault by its rule, and
`lettered_options` letters the valid options and places the correct one at a
slot keyed by a server secret, so the model can neither drift a misconception
off its option nor bias the answer's position, and a client that knows the
question_hash cannot compute it. `stored_rubric` appends code's own criterion
to an mc_reason rubric, so a reason that only restates the chosen option never
passes the grader.

This module is a facade: the code lives in check_models, answer_tokens,
check_holds, check_repair, check_validate and check_select, and every name
they define is importable from here. A test that replaces a module-level
value patches the module that READS it, not this one.
"""

# ruff: noqa: F401  (re-exports)
from __future__ import annotations

from learning.answer_tokens import (
    _ANSWER_TOKEN,
    _EXPONENT,
    _FROM_SUPERSCRIPT,
    _JUXTAPOSE,
    _MINUS,
    _POWER,
    _SUPERSCRIPTS,
    _TIMES,
    AnswerToken,
    _fold,
    _normalised,
    answer_in,
    answer_run,
    answer_tokens,
    contains_run,
    find_runs,
    number_value,
    states_final_answer,
)
from learning.check_holds import (
    HOLD_FLAGS,
    KEY_AUDIT_AMBIGUOUS,
    KEY_AUDIT_WRONG,
    KEY_DISPUTED,
    KEY_HOLD_FLAGS,
    KEY_UNCORROBORATED,
    KEY_UNSOLVED,
    PROVENANCE_FLAGS,
    REPORTS_THRESHOLD,
    STAFF_HOLD_FLAGS,
    STAFF_RETIRED,
    UNSOURCED,
    held,
    held_flags,
    is_servable,
    key_held,
    key_held_flags,
    unsourced,
)
from learning.check_models import (
    _DETERMINERS,
    _HYPHEN,
    _IES,
    _LEAK_TOKEN,
    _MC_REASON,
    _MIN_TOKEN_LEN,
    _NUMERIC,
    _PLURAL_ENDINGS,
    _SEP,
    _STEP_LINE,
    _STOPWORDS,
    _VOWELS,
    _WORD,
    _Y,
    CheckItem,
    CheckItemDraft,
    Option,
    OptionDraft,
    RubricItem,
    WrongReason,
    _sha256,
    common_wrong,
    item_id,
    normalize,
    question_hash,
)
from learning.check_repair import (
    _APOSTROPHES,
    _CHUNK_MARKER,
    _FINAL_LABEL,
    _LEAD_WORDS,
    _MARKER,
    _MARKER_ID,
    _MARKER_ID_SEP,
    _MARKER_RUN,
    _NEGATIONS,
    _NO_MISCONCEPTION,
    _OPTION_END,
    _SEAM,
    _SENTENCE_END,
    _SLUG_DIGEST_LEN,
    _SLUG_FALLBACK,
    _SLUG_MAX_WORDS,
    _SLUG_STOPWORDS,
    _SLUG_WORD,
    _TEXT_FIELDS,
    _TEXT_LISTS,
    _ascii_words,
    _blank,
    _closed,
    _form_digest,
    _had,
    _keys_from_texts,
    _option_form,
    _rekey_misconceptions,
    _remove_markers,
    _repair_wrong_keys,
    _resume_at,
    _seam,
    _shown,
    _snake_case_keys,
    _states_misconception,
    _unmarked,
    misconception_slug,
    repair_draft,
    wrong_key_form,
)
from learning.check_select import (
    _MATCH_RANK,
    PosttestChoice,
    _parallel_rank,
    _quality_rank,
    _reserve_format_rank,
    _score,
    _verify_rank,
    choose_posttest_item,
    lint_rank,
    lint_tiers,
    posttest_reserve_hash,
    posttest_reserve_hashes,
    posttest_reserves,
    posttest_skip_reason,
    pretest_form,
    pretest_match,
    rank_chunks_for_concept,
    select_item,
    serve_quality,
)
from learning.check_validate import (
    _ALONE,
    _DELIBERATION,
    _E_NOTATION,
    _EXPONENT_SPAN,
    _FRACTION,
    _LETTER_REF,
    _OPTION_LETTERS,
    _QUOTE_FOLD,
    _QUOTE_MARKS,
    _RELATIONS,
    _SIGNS,
    _STEM_QUOTE,
    _TIMES_TEN,
    _X_TIMES_TEN,
    MC_OPTION_RULES,
    MC_REASON_CRITERION,
    _correct_option_text,
    _decimal,
    _exponent,
    _field_reasons,
    _final_answer_reasons,
    _finite_float,
    _in_a_spelling,
    _leak_tokens,
    _mc_reason_reasons,
    _misconception_reasons,
    _names_the_concept,
    _number_forms,
    _numeric_reasons,
    _option_reasons,
    _quoted_spans,
    _stated_value,
    _stem_quotes,
    _stepwise_reasons,
    _unhyphenated,
    _words,
    _working,
    _wrong_list_reasons,
    _wrong_text_answer_reasons,
    clean_chunk_ids,
    content_criteria,
    final_answer_names_concept,
    is_finite_number,
    leak_in_prompt,
    lettered_options,
    numbered_steps,
    parse_tolerance,
    rubric_entries,
    stated_value,
    stored_rubric,
    validate_draft,
    written_value,
)
