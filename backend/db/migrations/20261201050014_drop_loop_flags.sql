-- The learning system is the app now (owner decision 2026-11-30): the
-- `learning_loop` flag, every flag that acted only where it was on, and
-- `course_setup` left the registry (backend/services/feature_flags.py) with
-- their off paths, and the LEARNING_LOOP_ENABLED kill switch is gone. A stored
-- row for an unregistered key is never read, so this only clears what an
-- admin saved while the loop was being rolled out. The rules are deleted
-- first (feature_flag_targets also cascades on the flag's key). Running it
-- again deletes nothing.
DELETE FROM feature_flag_targets WHERE flag_key IN (
    'learning_loop',
    'item_reports', 'retention_due_badge', 'probe_matched_pretest', 'upload_prereq_edges',
    'loop_tutor_v2', 'help_gate_strict', 'segment_prequestion', 'self_explanation_prompts',
    'next_probe_hint', 'varied_isomorphs', 'multi_concept_items',
    'quiz_concept_plan', 'quiz_planned_questions', 'quiz_item_gates', 'quiz_misconceptions',
    'quiz_results_routing', 'skill_ladder', 'hint_ladder', 'verdict_v2', 'wrapup_v2',
    'plan_v2', 'new_session_v2', 'session_v2', 'course_page_v2', 'review_v2', 'milestones',
    'just_ask', 'saved_items', 'tutor_chat',
    'course_setup'
);
DELETE FROM feature_flags WHERE key IN (
    'learning_loop',
    'item_reports', 'retention_due_badge', 'probe_matched_pretest', 'upload_prereq_edges',
    'loop_tutor_v2', 'help_gate_strict', 'segment_prequestion', 'self_explanation_prompts',
    'next_probe_hint', 'varied_isomorphs', 'multi_concept_items',
    'quiz_concept_plan', 'quiz_planned_questions', 'quiz_item_gates', 'quiz_misconceptions',
    'quiz_results_routing', 'skill_ladder', 'hint_ladder', 'verdict_v2', 'wrapup_v2',
    'plan_v2', 'new_session_v2', 'session_v2', 'course_page_v2', 'review_v2', 'milestones',
    'just_ask', 'saved_items', 'tutor_chat',
    'course_setup'
);
