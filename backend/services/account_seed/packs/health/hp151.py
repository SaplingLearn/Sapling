"""Health Science seed pack: SAR HP 151 — Introduction to Health Professions."""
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
# SAR HP 151 — Introduction to Health Professions
# ---------------------------------------------------------------------------

HP151 = Course(
    code="SAR HP 151",
    name="Introduction to Health Professions",
    department="Health Sciences",
    nickname="Health Professions",
    color="#0EA5A4",
    concepts=[
        Concept(name="Interprofessional Collaboration", mastery=0.96,
                description="How nurses, PTs, OTs, SLPs, dietitians and physicians share a care plan, "
                            "communicate with SBAR, and divide responsibility on a patient team."),
        Concept(name="Scope of Practice", mastery=0.81,
                description="The legally defined set of procedures and decisions a licensed professional "
                            "may perform, set by state practice acts and professional boards."),
        Concept(name="HIPAA and Patient Privacy", mastery=0.78,
                description="The Privacy Rule's protection of PHI, the minimum-necessary standard, and when "
                            "disclosure is allowed for treatment, payment and operations."),
        Concept(name="Social Determinants of Health", mastery=0.66,
                description="Non-medical conditions — housing, income, education, food access, transportation "
                            "— that drive most variation in health outcomes."),
        Concept(name="Healthcare Delivery Systems", mastery=0.55,
                description="Levels of care (primary, secondary, tertiary, post-acute), care settings, and how "
                            "a patient moves between them."),
        Concept(name="Evidence-Based Practice", mastery=0.48,
                description="Integrating best research evidence with clinical expertise and patient values; "
                            "PICO questions and the levels-of-evidence pyramid."),
        Concept(name="Health Insurance and Payers", mastery=0.31,
                description="Medicare Parts A–D, Medicaid, private insurance, deductibles vs copays vs "
                            "coinsurance, and fee-for-service vs value-based payment."),
        Concept(name="Licensure and Credentialing", mastery=0.18,
                description="The difference between licensure, certification and registration, and the "
                            "accrediting bodies and board exams behind each profession."),
        Concept(name="Quality Improvement and PDSA", mastery=0.05,
                description="Plan-Do-Study-Act cycles, process measures vs outcome measures, and how "
                            "hospitals track patient-safety indicators."),
    ],
    edges=[
        Edge(source="Scope of Practice", target="Interprofessional Collaboration", relationship="prerequisite", strength=0.8),
        Edge(source="Licensure and Credentialing", target="Scope of Practice", relationship="related", strength=0.85),
        Edge(source="Healthcare Delivery Systems", target="Health Insurance and Payers", relationship="related", strength=0.7),
        Edge(source="Evidence-Based Practice", target="Quality Improvement and PDSA", relationship="prerequisite", strength=0.75),
        Edge(source="Social Determinants of Health", target="Healthcare Delivery Systems", relationship="related", strength=0.5),
        Edge(source="HIPAA and Patient Privacy", target="Interprofessional Collaboration", relationship="related", strength=0.55),
    ],
    mastery_events=[
        MasteryEvent(concept="Interprofessional Collaboration", delta=0.15, reason="Aced the team case study"),
        MasteryEvent(concept="HIPAA and Patient Privacy", delta=0.12, reason="Quiz: 4/4 on privacy scenarios"),
        MasteryEvent(concept="Health Insurance and Payers", delta=-0.08, reason="Mixed up coinsurance and copay on quiz"),
        MasteryEvent(concept="Evidence-Based Practice", delta=0.1, reason="Tutor session on PICO questions"),
    ],
    categories=[
        Category(name="Assignments", weight=0.4),
        Category(name="Exams", weight=0.45),
        Category(name="Participation", weight=0.15),
    ],
    assignments=[
        Assignment(title="Profession Shadowing Reflection", category="Assignments", type="homework",
                   due_in_days=-35, points_possible=20, points_earned=19),
        Assignment(title="HIPAA Case Scenarios Worksheet", category="Assignments", type="homework",
                   due_in_days=-21, points_possible=25, points_earned=23),
        Assignment(title="Interprofessional Team Case Study", category="Assignments", type="project",
                   due_in_days=-7, points_possible=50, points_earned=47),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="Health Professions Panel Reflection", category="Participation", type="other",
                   due_in_days=14, points_possible=10),
        Assignment(title="Insurance and Payer Systems Worksheet", category="Assignments", type="homework",
                   due_in_days=25, points_possible=25),
        Assignment(title="Career Pathway Portfolio", category="Assignments", type="project",
                   due_in_days=46, points_possible=50),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=59, points_possible=100),
    ],
    notes=[
        Note(
            title="Scope of practice — who can do what",
            tags=["scope", "licensure", "midterm"],
            concepts=["Scope of Practice", "Licensure and Credentialing"],
            body=(
                "## Scope of practice\n\n"
                "Defined by **state practice acts**, not by the hospital. Same title can mean different "
                "scope in different states (e.g. NP full practice authority in MA since 2021 vs reduced "
                "practice elsewhere).\n\n"
                "**Examples from lecture**\n"
                "- RN: assess, plan, administer meds under an order, educate. Cannot diagnose medically.\n"
                "- LPN: works under RN supervision, no initial assessments.\n"
                "- PT: evaluate and treat movement dysfunction; direct access in MA (no referral needed).\n"
                "- OT: ADLs and IADLs, adaptive equipment, return to work.\n"
                "- RD: medical nutrition therapy, can write diet orders where delegated.\n\n"
                "## Licensure vs certification vs registration\n"
                "- **Licensure** = state permission to practice; illegal to practice without it (RN, PT).\n"
                "- **Certification** = voluntary, from a professional body, shows advanced competence "
                "(CCRN, board-certified specialist).\n"
                "- **Registration** = listing on an official roster (RD via CDR).\n\n"
                "Still fuzzy: which bodies *accredit programs* (CCNE, CAPTE, ACOTE) vs which *license people*. "
                "Ask in office hours."
            ),
        ),
        Note(
            title="Social determinants — Healthy People 2030 domains",
            tags=["SDOH", "equity"],
            concepts=["Social Determinants of Health", "Healthcare Delivery Systems"],
            body=(
                "Healthy People 2030 groups SDOH into **five domains**:\n\n"
                "1. Economic stability — employment, food insecurity, housing instability\n"
                "2. Education access and quality — health literacy, early childhood education\n"
                "3. Health care access and quality — insurance coverage, primary care access\n"
                "4. Neighborhood and built environment — air/water quality, transportation, violence\n"
                "5. Social and community context — discrimination, incarceration, civic participation\n\n"
                "Key stat from lecture: medical care accounts for roughly **10–20%** of modifiable "
                "contributors to health outcomes; the rest is behavior, social and economic factors, and "
                "environment.\n\n"
                "Boston example: the life-expectancy gap between Back Bay and Roxbury is about "
                "**20+ years** despite being a few miles apart. Both neighborhoods are close to major "
                "academic medical centers, so access to hospitals alone doesn't explain it.\n\n"
                "Connection to practice: screening tools like the PRAPARE questionnaire let clinics ask "
                "about housing and food at intake and refer to community health workers."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="hp151-syllabus.pdf",
            category="syllabus",
            summary="Course syllabus for SAR HP 151: an overview of the health professions, the US healthcare "
                    "system, ethics and privacy, and interprofessional practice, with grading breakdown and "
                    "weekly schedule.",
            concept_notes=[
                ConceptNote(name="Interprofessional Collaboration", description="Anchors the team case study in weeks 5–6."),
                ConceptNote(name="Scope of Practice", description="Covered with professional panels in weeks 2–4."),
                ConceptNote(name="Health Insurance and Payers", description="Weeks 9–10 on financing the US system."),
                ConceptNote(name="HIPAA and Patient Privacy", description="Week 4, with a case-scenario worksheet."),
            ],
            extracted_text=(
                "SAR HP 151 Introduction to Health Professions — Fall Syllabus\n"
                "Boston University, College of Health & Rehabilitation Sciences: Sargent College\n\n"
                "Course Description: This course introduces students to the roles, education, and scope of "
                "practice of health professionals including nursing, physical therapy, occupational therapy, "
                "speech-language pathology, nutrition, athletic training, and public health. Students examine "
                "how the US health care system is organized and financed, the ethical and legal framework "
                "for practice, and the skills required for effective interprofessional teamwork.\n\n"
                "Learning Objectives: By the end of the course students will be able to (1) compare the "
                "education, licensure, and scope of practice of at least six health professions; "
                "(2) describe the levels of care and major payers in the US system; (3) apply HIPAA and "
                "core ethical principles (autonomy, beneficence, nonmaleficence, justice) to case "
                "scenarios; (4) explain how social determinants of health shape outcomes.\n\n"
                "Grading: Assignments 40% | Exams 45% | Participation 15%\n\n"
                "Schedule (abbreviated)\n"
                "Wk 1  The health care workforce; why teams matter\n"
                "Wk 2-3  Professional panels: Nursing, PT, OT, SLP\n"
                "Wk 4  Ethics, HIPAA and patient privacy\n"
                "Wk 5-6  Interprofessional collaboration; SBAR communication\n"
                "Wk 7  Social determinants of health\n"
                "Wk 8  MIDTERM EXAM\n"
                "Wk 9-10  Financing care: Medicare, Medicaid, private insurance\n"
                "Wk 11  Evidence-based practice and quality improvement\n"
                "Wk 12-13  Licensure, credentialing, career pathways\n"
                "Wk 14  Review; portfolio due"
            ),
        ),
        Document(
            file_name="hp151-week9-financing-care.pdf",
            category="lecture_notes",
            summary="Lecture slides on how US health care is paid for: the parts of Medicare, Medicaid "
                    "eligibility, cost-sharing terms, and the shift from fee-for-service to value-based payment.",
            concept_notes=[
                ConceptNote(name="Health Insurance and Payers", description="Medicare A/B/C/D and Medicaid eligibility."),
                ConceptNote(name="Cost sharing", description="Deductible, copay and coinsurance defined with a worked example."),
                ConceptNote(name="Value-based payment", description="ACOs and bundled payments versus fee-for-service."),
            ],
            extracted_text=(
                "Week 9 — Financing Health Care in the United States\n\n"
                "Medicare (federal, age 65+ or qualifying disability, ESRD)\n"
                "  Part A: hospital insurance — inpatient stays, skilled nursing after a 3-day admission, hospice\n"
                "  Part B: medical insurance — physician visits, outpatient care, PT/OT, durable equipment\n"
                "  Part C: Medicare Advantage — private plans that bundle A and B (often D)\n"
                "  Part D: outpatient prescription drugs\n\n"
                "Medicaid (joint federal-state, means-tested)\n"
                "  Eligibility varies by state; ACA expansion covers adults up to 138% of the federal poverty level\n"
                "  Largest single payer for births and long-term nursing home care\n\n"
                "Cost sharing — know these for the worksheet\n"
                "  Premium: what you pay monthly to have the plan\n"
                "  Deductible: what you pay out of pocket before the plan pays\n"
                "  Copay: fixed amount per service (e.g. $25 per PT visit)\n"
                "  Coinsurance: percentage you pay after the deductible (e.g. 20%)\n"
                "  Example: $1,000 deductible, 20% coinsurance, $3,000 bill -> patient pays $1,000 + 0.20 x $2,000 = $1,400\n\n"
                "Payment models\n"
                "  Fee-for-service rewards volume\n"
                "  Value-based care ties payment to outcomes: Accountable Care Organizations, bundled payments "
                "for a joint replacement episode, readmission penalties (HRRP)"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Interprofessional Collaboration", front="What does SBAR stand for?", back="Situation, Background, Assessment, Recommendation — a structured handoff format."),
        Flashcard(concept="Licensure and Credentialing", front="Licensure vs certification?", back="Licensure is state permission required to practice; certification is voluntary recognition of advanced competence by a professional body."),
        Flashcard(concept="HIPAA and Patient Privacy", front="HIPAA minimum-necessary standard", back="Use or disclose only the least PHI needed for the purpose — does not apply to disclosures for treatment."),
        Flashcard(concept="Health Insurance and Payers", front="Medicare Part A vs Part B", back="Part A = hospital/inpatient, SNF, hospice. Part B = physician and outpatient services, including outpatient PT/OT."),
        Flashcard(concept="Health Insurance and Payers", front="Coinsurance", back="The percentage of a covered cost the patient pays after meeting the deductible (e.g. 20%)."),
        Flashcard(concept="Social Determinants of Health", front="Five Healthy People 2030 SDOH domains", back="Economic stability; education access; health care access; neighborhood and built environment; social and community context."),
        Flashcard(concept="Evidence-Based Practice", front="PICO", back="Population/Patient, Intervention, Comparison, Outcome — the template for a searchable clinical question."),
        Flashcard(concept="Scope of Practice", front="Direct access (PT)", back="A patient can see a physical therapist without a physician referral; allowed in Massachusetts."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam review", concepts=["Licensure and Credentialing", "Interprofessional Collaboration", "Scope of Practice", "Social Determinants of Health", "HIPAA and Patient Privacy"],
                exam="Midterm Exam", days_ago=2),
        CardSet(name="Weak spots", concepts=["Licensure and Credentialing", "Health Insurance and Payers", "Evidence-Based Practice"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="The health professions", concepts=["Scope of Practice", "Licensure and Credentialing", "Interprofessional Collaboration"]),
        Unit(name="The health system", concepts=["Healthcare Delivery Systems", "Health Insurance and Payers", "HIPAA and Patient Privacy"]),
        Unit(name="Quality and equity", concepts=["Evidence-Based Practice", "Quality Improvement and PDSA", "Social Determinants of Health"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        overview="The midterm covers weeks 1–7: the professions and their scopes, ethics and HIPAA, "
                 "interprofessional teamwork, and social determinants of health. Expect short case "
                 "scenarios where you identify which professional acts and whether a disclosure is allowed.",
        topics=[
            StudyGuideTopic(name="Professions and scope", importance="Roughly a third of the exam; panel content is fair game.",
                            concepts=["Scope of Practice", "Licensure and Credentialing"]),
            StudyGuideTopic(name="Privacy and ethics", importance="Case scenarios — know when PHI can be shared.",
                            concepts=["HIPAA and Patient Privacy"]),
            StudyGuideTopic(name="Teams and communication", importance="One long-answer question on the team case.",
                            concepts=["Interprofessional Collaboration"]),
            StudyGuideTopic(name="Social determinants", importance="Short answer applying the five domains to a patient.",
                            concepts=["Social Determinants of Health"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="HIPAA and Patient Privacy", difficulty="medium", days_ago=40, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(question="A nurse calls a patient's cardiologist to coordinate discharge meds. Under HIPAA this disclosure is:",
                             options=["Permitted as treatment without written authorization", "Allowed only with signed authorization",
                                      "Prohibited unless the patient is present", "Permitted only to family members"],
                             correct_answer="Permitted as treatment without written authorization",
                             explanation="Treatment, payment and health care operations disclosures do not need authorization."),
                QuizQuestion(question="Which is NOT protected health information?",
                             options=["A patient's diagnosis in the chart", "A billing record with the patient's name",
                                      "Aggregate de-identified admission counts", "A voicemail with an appointment reminder and name"],
                             correct_answer="Aggregate de-identified admission counts",
                             explanation="Properly de-identified data is no longer PHI."),
                QuizQuestion(question="The minimum-necessary standard does NOT apply to disclosures for:",
                             options=["Treatment", "Payment", "Health care operations", "Research"],
                             correct_answer="Treatment",
                             explanation="Providers treating the patient may need the full record."),
                QuizQuestion(question="A student posts a de-identified-looking story about a rare case on social media. The main risk is:",
                             options=["Re-identification from rare details", "Copyright infringement", "Violating scope of practice", "None, it is anonymous"],
                             correct_answer="Re-identification from rare details",
                             explanation="Rare conditions plus dates or locations can identify a patient."),
            ],
        ),
        QuizAttempt(
            concept="Health Insurance and Payers", difficulty="medium", days_ago=0, state="open", correct=[0, 2],
            questions=[
                QuizQuestion(question="Medicare Part D covers:",
                             options=["Outpatient prescription drugs", "Inpatient hospital stays", "Physician visits", "Long-term custodial care"],
                             correct_answer="Outpatient prescription drugs",
                             explanation="Part D is the drug benefit."),
                QuizQuestion(question="A plan has a $500 deductible (already met) and 20% coinsurance. For a $300 visit the patient pays:",
                             options=["$60", "$300", "$240", "$25"],
                             correct_answer="$60",
                             explanation="With the deductible met, the patient pays 20% of $300."),
                QuizQuestion(question="Which program is the largest payer for long-term nursing home care?",
                             options=["Medicaid", "Medicare Part A", "Private insurance", "Medicare Advantage"],
                             correct_answer="Medicaid",
                             explanation="Medicare covers only short skilled-nursing stays; Medicaid pays for long-term care."),
                QuizQuestion(question="An Accountable Care Organization is an example of:",
                             options=["Value-based payment", "Fee-for-service", "A Medicaid waiver", "A copay structure"],
                             correct_answer="Value-based payment",
                             explanation="ACOs share savings when they meet quality and cost targets."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Writing a PICO question",
        topic="Evidence-Based Practice",
        mode="socratic",
        summary_bullets=[
            "Broke a vague question into Population, Intervention, Comparison, Outcome",
            "Practised narrowing the population and choosing a measurable outcome",
            "Linked PICO to where RCTs and systematic reviews sit in the evidence pyramid",
        ],
        messages=[
            ChatMessage(role="user", content="For the EBP assignment I wrote 'Does exercise help older people?' and the TA said it's not a PICO question. What's wrong with it?"),
            ChatMessage(role="assistant", content="It's a good starting curiosity, it just isn't searchable yet. Let's take it one letter at a time. Who exactly are the 'older people' — what age, and do they have a particular condition or setting?"),
            ChatMessage(role="user", content="Maybe adults over 65 living in the community who have had a fall?"),
            ChatMessage(role="assistant", content="Much sharper — that's your P. Now 'exercise' is very broad. What specific intervention would a PT actually prescribe for fall prevention, and what would you compare it against?"),
            ChatMessage(role="user", content="Balance training, like tai chi, compared to usual care?"),
            ChatMessage(role="assistant", content="Exactly — I is tai chi, C is usual care. Last piece: what outcome would you count? 'Help' can't be measured, but something like 'rate of falls over 12 months' can. Your question becomes: 'In community-dwelling adults over 65 with a prior fall, does tai chi compared with usual care reduce the rate of falls over 12 months?' That wording maps straight onto search terms, and the best evidence to look for is a systematic review of RCTs, the top of the pyramid."),
        ],
    ),
)
