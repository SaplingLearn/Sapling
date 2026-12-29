"""Health Science seed pack: SAR HS 300 — Epidemiology 1."""
from __future__ import annotations

from services.account_seed.schema import (
    Assignment,
    CardSet,
    Category,
    ChatMessage,
    Concept,
    ConceptNote,
    Course,
    Document,
    Edge,
    Flashcard,
    MasteryEvent,
    Note,
    QuizAttempt,
    QuizQuestion,
    StudyGuide,
    StudyGuideTopic,
    TutorSession,
    Unit,
)

# ---------------------------------------------------------------------------
# SAR HS 300 — Epidemiology 1
# ---------------------------------------------------------------------------

HS300 = Course(
    code="SAR HS 300",
    name="Epidemiology 1",
    department="Health Sciences",
    nickname="Epi 1",
    color="#6366F1",
    concepts=[
        Concept(name="Incidence and Prevalence", mastery=0.96,
                description="Incidence = new cases / population at risk over time; prevalence = existing "
                            "cases at a point in time. P ≈ I x D for a steady-state disease."),
        Concept(name="Study Designs", mastery=0.77,
                description="Cross-sectional, case-control, cohort (prospective and retrospective) and "
                            "randomized trials — and which measure of association each can estimate."),
        Concept(name="Risk Ratio", mastery=0.6,
                description="Cumulative incidence in the exposed divided by the unexposed, a/(a+b) over "
                            "c/(c+d), estimated from cohort studies and trials."),
        Concept(name="Sensitivity and Specificity", mastery=0.55,
                description="Sensitivity = TP/(TP+FN), specificity = TN/(TN+FP); properties of the test "
                            "that do not depend on prevalence."),
        Concept(name="Odds Ratio", mastery=0.46,
                description="ad/bc from a 2x2 table; the only measure available from a case-control study, "
                            "approximating the risk ratio when the outcome is rare."),
        Concept(name="Bias", mastery=0.4,
                description="Systematic error from selection (who gets into the study) or information "
                            "(recall bias, misclassification) that shifts the estimate away from the truth."),
        Concept(name="Attributable Risk", mastery=0.32,
                description="Risk difference (Ie − Iu) and population attributable fraction — the excess "
                            "disease that removing the exposure would prevent."),
        Concept(name="Confounding", mastery=0.27,
                description="A third variable associated with both exposure and outcome, not on the causal "
                            "path, that distorts the crude association; controlled by stratification or adjustment."),
        Concept(name="Positive Predictive Value", mastery=0.15,
                description="TP/(TP+FP): the probability a positive test is a true case. Falls sharply when "
                            "disease prevalence is low, even with a specific test."),
        Concept(name="Effect Modification", mastery=0.03,
                description="When the exposure–outcome association genuinely differs across levels of a third "
                            "variable; stratum-specific estimates differ and should be reported separately."),
    ],
    edges=[
        Edge(source="Incidence and Prevalence", target="Risk Ratio", relationship="prerequisite", strength=0.85),
        Edge(source="Study Designs", target="Odds Ratio", relationship="prerequisite", strength=0.75),
        Edge(source="Risk Ratio", target="Attributable Risk", relationship="builds_on", strength=0.7),
        Edge(source="Odds Ratio", target="Risk Ratio", relationship="related", strength=0.7),
        Edge(source="Sensitivity and Specificity", target="Positive Predictive Value", relationship="prerequisite", strength=0.85),
        Edge(source="Incidence and Prevalence", target="Positive Predictive Value", relationship="related", strength=0.6),
        Edge(source="Bias", target="Confounding", relationship="related", strength=0.55),
        Edge(source="Confounding", target="Effect Modification", relationship="related", strength=0.7),
    ],
    mastery_events=[
        MasteryEvent(concept="Incidence and Prevalence", delta=0.1, reason="Problem Set 1: 23/25"),
        MasteryEvent(concept="Positive Predictive Value", delta=-0.1, reason="Missed PPV-at-low-prevalence on quiz"),
        MasteryEvent(concept="Confounding", delta=-0.05, reason="Mixed up confounding and effect modification"),
        MasteryEvent(concept="Odds Ratio", delta=0.09, reason="Tutor session on 2x2 tables"),
    ],
    categories=[
        Category(name="Problem Sets", weight=0.3),
        Category(name="Exams", weight=0.5),
        Category(name="Journal Club and Project", weight=0.2),
    ],
    assignments=[
        Assignment(title="Problem Set 1: Rates, Incidence and Prevalence", category="Problem Sets", type="homework",
                   due_in_days=-54, points_possible=25, points_earned=23),
        Assignment(title="Problem Set 2: 2x2 Tables and Measures of Association", category="Problem Sets", type="homework",
                   due_in_days=-39, points_possible=25, points_earned=18),
        Assignment(title="Journal Club: Framingham Heart Study Critique", category="Journal Club and Project", type="reading",
                   due_in_days=-31, points_possible=10, points_earned=9),
        Assignment(title="Problem Set 3: Screening Test Accuracy", category="Problem Sets", type="homework",
                   due_in_days=-24, points_possible=25, points_earned=17),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-11, points_possible=100, points_earned=74, is_midterm=True),
        Assignment(title="Problem Set 4: Confounding and Stratified Analysis", category="Problem Sets", type="homework",
                   due_in_days=9, points_possible=25),
        Assignment(title="Outbreak Investigation Project", category="Journal Club and Project", type="project",
                   due_in_days=27, points_possible=50),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=43, points_possible=100),
    ],
    notes=[
        Note(
            title="2x2 table cheat sheet",
            tags=["measures of association", "midterm"],
            concepts=["Risk Ratio", "Odds Ratio", "Attributable Risk"],
            body=(
                "Always set it up the same way (exposure on rows, disease on columns):\n\n"
                "|  | Disease + | Disease − |\n|---|---|---|\n"
                "| Exposed | a | b |\n| Unexposed | c | d |\n\n"
                "- **Risk ratio** = [a/(a+b)] / [c/(c+d)] — cohort or RCT only\n"
                "- **Odds ratio** = (a/b)/(c/d) = **ad/bc** — works for case-control\n"
                "- **Risk difference (AR)** = a/(a+b) − c/(c+d)\n"
                "- **AR%** among exposed = (RR − 1)/RR\n\n"
                "**PS2 example (smoking and lung cancer cohort):** a=60, b=940, c=10, d=990\n"
                "Ie = 0.06, Iu = 0.01 -> RR = **6.0**, RD = **0.05** (50 per 1000)\n"
                "OR = (60x990)/(940x10) = **6.32** — close to RR because the outcome is rare.\n\n"
                "Mistake I made on PS2: computed OR from a cohort with a *common* outcome and called it "
                "the risk — OR overstates RR when the outcome isn't rare.\n\n"
                "Interpretation template: \"Exposed individuals had 6.0 times the risk of ___ compared "
                "with unexposed individuals over ___ years.\""
            ),
        ),
        Note(
            title="Screening — why PPV keeps tripping me up",
            tags=["screening", "PPV"],
            concepts=["Sensitivity and Specificity", "Positive Predictive Value"],
            body=(
                "Sens and spec belong to the **test**. PPV and NPV depend on the **population** (prevalence).\n\n"
                "Worked example from lecture: test with 90% sens, 95% spec, population of 10,000.\n\n"
                "**Prevalence 10%** -> 1,000 diseased\n"
                "- TP = 900, FN = 100; 9,000 healthy -> FP = 450, TN = 8,550\n"
                "- PPV = 900 / (900 + 450) = **67%**\n\n"
                "**Prevalence 1%** -> 100 diseased\n"
                "- TP = 90, FN = 10; 9,900 healthy -> FP = 495\n"
                "- PPV = 90 / (90 + 495) = **15%**\n\n"
                "Same test, PPV collapses. This is why we don't screen low-risk groups for rare diseases "
                "— most positives would be false positives.\n\n"
                "Steps that work for me: 1) pick N = 10,000, 2) fill the disease column from prevalence, "
                "3) apply sens to the diseased, spec to the healthy, 4) read PPV across the T+ row."
            ),
        ),
        Note(
            title="Confounding vs effect modification",
            tags=["confounding", "stratification"],
            concepts=["Confounding", "Effect Modification", "Bias"],
            body=(
                "### Confounding (a nuisance to remove)\n"
                "Criteria for a confounder C:\n"
                "1. Associated with the exposure\n"
                "2. Independent risk factor for the outcome\n"
                "3. **Not** on the causal pathway\n\n"
                "Classic: coffee and pancreatic cancer — smoking confounds it.\n"
                "Check: crude OR differs from the Mantel-Haenszel adjusted OR by > ~10%, and the "
                "stratum-specific ORs are **similar to each other**.\n\n"
                "### Effect modification (a finding to report)\n"
                "Stratum-specific estimates are **different from each other** (e.g. OR 1.1 in women, "
                "OR 3.4 in men). Don't average them — report each.\n\n"
                "Still not sure how to tell which one is happening when both seem possible. Bring to "
                "office hours before PS4."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="hs300-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for SAR HS 300 Epidemiology 1, covering disease frequency, study designs, "
                    "measures of association, screening, bias and confounding, with an outbreak investigation project.",
            concept_notes=[
                ConceptNote(name="Incidence and Prevalence", description="Weeks 1–2, measures of disease frequency."),
                ConceptNote(name="Study Designs", description="Weeks 3–5, cohort, case-control and trials."),
                ConceptNote(name="Positive Predictive Value", description="Week 7 screening unit."),
                ConceptNote(name="Confounding", description="Weeks 10–11, stratified analysis after the midterm."),
            ],
            extracted_text=(
                "SAR HS 300 Epidemiology 1\n\n"
                "Course Description: Epidemiology is the study of the distribution and determinants of "
                "health-related states in populations and the application of this study to control health "
                "problems. This course introduces the core methods: measuring disease frequency, comparing "
                "groups with measures of association, evaluating screening tests, and judging whether an "
                "observed association is causal. Emphasis is on reading and critiquing published studies.\n\n"
                "Prerequisites: an introductory statistics course is recommended.\n\n"
                "Assessment\n"
                "  Problem sets (4)  30%\n"
                "  Midterm exam  20%\n"
                "  Final exam  30%\n"
                "  Journal club critique + outbreak investigation project  20%\n\n"
                "Calculators are required on exams. Formula sheets are NOT provided.\n\n"
                "Topics by week\n"
                "  1-2  History of epidemiology; rates, incidence, prevalence\n"
                "  3-5  Study designs: cross-sectional, case-control, cohort, randomized controlled trials\n"
                "  6  Measures of association: risk ratio, odds ratio, risk difference, attributable fraction\n"
                "  7  Screening and diagnostic tests: sensitivity, specificity, predictive values\n"
                "  8  MIDTERM EXAM (weeks 1-7)\n"
                "  9  Random error and statistical significance\n"
                "  10-11  Bias; confounding; stratification and Mantel-Haenszel adjustment\n"
                "  12  Effect modification\n"
                "  13  Causal inference: Bradford Hill criteria\n"
                "  14  Outbreak investigation presentations"
            ),
        ),
        Document(
            file_name="hs300-lecture07-screening.pdf",
            category="lecture_notes",
            summary="Lecture on screening test accuracy: building the 2x2 table against a gold standard, "
                    "computing sensitivity, specificity, PPV and NPV, and how prevalence drives predictive value.",
            concept_notes=[
                ConceptNote(name="Sensitivity and Specificity", description="Fixed test properties, computed down the columns."),
                ConceptNote(name="Positive Predictive Value", description="Computed across the T+ row; depends on prevalence."),
                ConceptNote(name="Screening criteria", description="Wilson-Jungner principles for a worthwhile screening program."),
            ],
            extracted_text=(
                "Lecture 7 — Evaluating Screening and Diagnostic Tests\n\n"
                "Compare the screening test against a gold standard and arrange results in a 2x2 table:\n"
                "               Disease+   Disease-\n"
                "  Test+          TP          FP\n"
                "  Test-          FN          TN\n\n"
                "Sensitivity = TP / (TP + FN)  — ability to correctly identify those WITH disease\n"
                "Specificity = TN / (TN + FP)  — ability to correctly identify those WITHOUT disease\n"
                "PPV = TP / (TP + FP)  — probability of disease given a positive test\n"
                "NPV = TN / (TN + FN)  — probability of no disease given a negative test\n\n"
                "Key point: sensitivity and specificity are characteristics of the test. Predictive values "
                "depend on the prevalence of disease in the population being screened. As prevalence "
                "falls, PPV falls and NPV rises.\n\n"
                "Trade-off: moving the cutoff (e.g. PSA > 4.0 ng/mL vs > 2.5 ng/mL) increases sensitivity at "
                "the cost of specificity. A ROC curve plots sensitivity against 1 − specificity across "
                "cutoffs.\n\n"
                "Use a highly SENSITIVE test when missing a case is dangerous (SnNout: a negative result "
                "rules out). Use a highly SPECIFIC test to confirm (SpPin: a positive result rules in).\n\n"
                "Wilson-Jungner criteria: the condition is an important health problem, has a detectable "
                "early stage, effective treatment exists, the test is acceptable, and benefits outweigh harms."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Incidence and Prevalence", front="Incidence vs prevalence", back="Incidence = new cases over a period / population at risk. Prevalence = all existing cases at a point in time / population."),
        Flashcard(concept="Odds Ratio", front="Odds ratio formula from a 2x2 table", back="ad / bc"),
        Flashcard(concept="Study Designs", front="Which measure can a case-control study estimate?", back="Only the odds ratio — you fixed the number of cases, so you can't compute risk."),
        Flashcard(concept="Sensitivity and Specificity", front="Sensitivity", back="TP / (TP + FN): the proportion of people with the disease who test positive."),
        Flashcard(concept="Positive Predictive Value", front="What happens to PPV when prevalence decreases?", back="PPV decreases (more of the positives are false positives); NPV increases."),
        Flashcard(concept="Confounding", front="Three criteria for a confounder", back="Associated with the exposure, a risk factor for the outcome, and not on the causal pathway."),
        Flashcard(concept="Bias", front="Recall bias", back="Cases remember past exposures differently than controls — a form of information bias common in case-control studies."),
        Flashcard(concept="Sensitivity and Specificity", front="SnNout / SpPin", back="A highly Sensitive test, when Negative, rules out. A highly Specific test, when Positive, rules in."),
        Flashcard(concept="Attributable Risk", front="Population attributable fraction", back="The proportion of disease in the whole population that would be eliminated if the exposure were removed."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Positive Predictive Value", "Confounding", "Attributable Risk", "Bias", "Odds Ratio"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Measuring disease", concepts=["Incidence and Prevalence", "Risk Ratio", "Odds Ratio", "Attributable Risk"]),
        Unit(name="Study design and validity", concepts=["Study Designs", "Bias", "Confounding", "Effect Modification"]),
        Unit(name="Screening tests", concepts=["Sensitivity and Specificity", "Positive Predictive Value"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        overview="The midterm covers weeks 1–7: disease frequency, study designs, measures of association "
                 "and screening. Most points come from calculations off a 2x2 table, so practise building "
                 "tables quickly and interpreting each number in a full sentence.",
        topics=[
            StudyGuideTopic(name="Measures of disease frequency", importance="Warm-up calculations; easy points.",
                            concepts=["Incidence and Prevalence"]),
            StudyGuideTopic(name="Study designs and their measures", importance="Matching design to measure is always tested.",
                            concepts=["Study Designs", "Odds Ratio", "Risk Ratio"]),
            StudyGuideTopic(name="Attributable risk", importance="One multi-part interpretation question.",
                            concepts=["Attributable Risk"]),
            StudyGuideTopic(name="Screening tests", importance="Your weakest area: drill PPV at two prevalences.",
                            concepts=["Sensitivity and Specificity", "Positive Predictive Value"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Odds Ratio", difficulty="medium", days_ago=33, correct=[0, 2, 3],
            questions=[
                QuizQuestion(question="In a case-control study, 40 of 100 cases and 20 of 100 controls were exposed. The odds ratio is:",
                             options=["2.67", "2.00", "0.38", "1.50"],
                             correct_answer="2.67",
                             explanation="OR = (40x80)/(60x20) = 3200/1200 = 2.67."),
                QuizQuestion(question="The odds ratio approximates the risk ratio when:",
                             options=["The outcome is rare", "The exposure is rare", "The study is a cohort", "The sample is large"],
                             correct_answer="The outcome is rare",
                             explanation="The rare-disease assumption makes a/(a+b) close to a/b."),
                QuizQuestion(question="Which design is best suited to studying a rare disease?",
                             options=["Case-control", "Prospective cohort", "Cross-sectional", "Randomized trial"],
                             correct_answer="Case-control",
                             explanation="Sampling on the outcome guarantees enough cases."),
                QuizQuestion(question="An OR of 0.5 for exercise and heart disease means:",
                             options=["Exercisers had half the odds of heart disease", "Exercise doubles the odds",
                                      "There is no association", "Half of exercisers developed heart disease"],
                             correct_answer="Exercisers had half the odds of heart disease",
                             explanation="An OR below 1 indicates a protective association."),
            ],
        ),
        QuizAttempt(
            concept="Positive Predictive Value", difficulty="hard", days_ago=14, correct=[0],
            questions=[
                QuizQuestion(question="A test has 90% sensitivity and 90% specificity. In a population with 2% prevalence, PPV is closest to:",
                             options=["16%", "90%", "50%", "2%"],
                             correct_answer="16%",
                             explanation="Per 1,000: TP = 18, FP = 98; PPV = 18/116 ≈ 16%."),
                QuizQuestion(question="Lowering the cutoff for a positive test will usually:",
                             options=["Increase sensitivity and decrease specificity", "Increase both sensitivity and specificity",
                                      "Decrease sensitivity and increase specificity", "Not affect sensitivity"],
                             correct_answer="Increase sensitivity and decrease specificity",
                             explanation="More people are called positive, catching more cases and more false positives."),
                QuizQuestion(question="Screening is moved from a high-risk clinic to the general population. Which value changes?",
                             options=["PPV", "Sensitivity", "Specificity", "None of them"],
                             correct_answer="PPV",
                             explanation="Predictive values depend on prevalence; sensitivity and specificity do not."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Odds ratios from a case-control study",
        topic="Odds Ratio",
        mode="socratic",
        summary_bullets=[
            "Set up the 2x2 table with exposure on rows and disease on columns",
            "Computed OR = ad/bc and interpreted it in a sentence",
            "Explained why a case-control study can't give a risk ratio",
        ],
        messages=[
            ChatMessage(role="user", content="PS2 question: 150 cases of bladder cancer, 90 smoked; 300 controls, 120 smoked. Why can't I just compute a risk ratio?"),
            ChatMessage(role="assistant", content="Good instinct to question it. To compute risk you need the number of exposed people who went on to get the disease out of all exposed people. In this study, who decided how many people had bladder cancer — nature, or the investigators?"),
            ChatMessage(role="user", content="The investigators, they picked 150 cases and 300 controls."),
            ChatMessage(role="assistant", content="Right. Since the 1:2 case-to-control ratio was chosen, the 'proportion with disease' in this sample is meaningless; it would change if they'd picked 600 controls instead. What doesn't change with that choice is the odds of exposure. Can you fill in a, b, c and d?"),
            ChatMessage(role="user", content="a = 90 smokers with cancer, b = 120 smokers without, c = 60 nonsmokers with, d = 180 nonsmokers without. So OR = (90x180)/(120x60) = 2.25?"),
            ChatMessage(role="assistant", content="Exactly right. In a sentence: smokers had 2.25 times the odds of bladder cancer compared with nonsmokers. And because bladder cancer is rare in the general population, this OR is a reasonable estimate of the risk ratio too. That's the rare-disease assumption."),
        ],
    ),
)
