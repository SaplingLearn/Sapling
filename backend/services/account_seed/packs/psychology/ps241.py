"""Psychology major seed pack: CAS PS 241 — Developmental Psychology."""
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
# CAS PS 241 — Developmental Psychology
# ---------------------------------------------------------------------------

PS241 = Course(
    code="CAS PS 241",
    name="Developmental Psychology",
    department="Psychological and Brain Sciences",
    nickname="Dev Psych",
    color="#F2A541",
    concepts=[
        Concept(name="Piaget's Stages of Cognitive Development", mastery=0.96,
                description="Sensorimotor, preoperational, concrete operational and formal operational "
                            "stages; object permanence, conservation and egocentrism."),
        Concept(name="Attachment Theory", mastery=0.83,
                description="Bowlby's internal working models, Harlow's contact comfort, and Ainsworth's "
                            "Strange Situation attachment classifications."),
        Concept(name="Erikson's Psychosocial Stages", mastery=0.76,
                description="Eight stages defined by psychosocial crises, from trust vs mistrust to "
                            "integrity vs despair."),
        Concept(name="Theory of Mind", mastery=0.71,
                description="Understanding that others have beliefs that can differ from reality; the "
                            "Sally-Anne false-belief task, typically passed around age 4."),
        Concept(name="Vygotsky's Sociocultural Theory", mastery=0.66,
                description="The zone of proximal development, scaffolding, and private speech as a tool "
                            "for self-regulation."),
        Concept(name="Language Acquisition", mastery=0.52,
                description="Babbling, perceptual narrowing of phoneme discrimination by about 10-12 months, "
                            "the vocabulary spurt, and overregularization."),
        Concept(name="Prenatal Development and Teratogens", mastery=0.39,
                description="Germinal, embryonic and fetal periods; critical periods and teratogens such "
                            "as alcohol and thalidomide."),
        Concept(name="Infant Research Methods", mastery=0.28,
                description="Habituation, preferential looking and violation-of-expectation paradigms "
                            "used to study what preverbal infants know."),
        Concept(name="Adolescent Development", mastery=0.09,
                description="Puberty, the imaginary audience and personal fable, prefrontal maturation "
                            "and identity formation (Marcia's statuses)."),
        Concept(name="Moral Development", mastery=0.0,
                description="Kohlberg's preconventional, conventional and postconventional levels, the "
                            "Heinz dilemma, and Gilligan's critique."),
    ],
    edges=[
        Edge(source="Piaget's Stages of Cognitive Development", target="Theory of Mind", relationship="related", strength=0.6),
        Edge(source="Piaget's Stages of Cognitive Development", target="Vygotsky's Sociocultural Theory", relationship="related", strength=0.7),
        Edge(source="Infant Research Methods", target="Piaget's Stages of Cognitive Development", relationship="related", strength=0.55),
        Edge(source="Piaget's Stages of Cognitive Development", target="Moral Development", relationship="builds_on", strength=0.65),
        Edge(source="Attachment Theory", target="Erikson's Psychosocial Stages", relationship="related", strength=0.55),
        Edge(source="Erikson's Psychosocial Stages", target="Adolescent Development", relationship="builds_on", strength=0.7),
        Edge(source="Vygotsky's Sociocultural Theory", target="Language Acquisition", relationship="related", strength=0.5),
        Edge(source="Prenatal Development and Teratogens", target="Infant Research Methods", relationship="related", strength=0.35),
    ],
    mastery_events=[
        MasteryEvent(concept="Piaget's Stages of Cognitive Development", delta=0.12, reason="Perfect score on the Piaget quiz"),
        MasteryEvent(concept="Theory of Mind", delta=0.1, reason="Response paper on the Sally-Anne task"),
        MasteryEvent(concept="Prenatal Development and Teratogens", delta=-0.07, reason="Missed critical-period timing on quiz"),
        MasteryEvent(concept="Infant Research Methods", delta=0.08, reason="Tutor session on habituation designs"),
    ],
    categories=[
        Category(name="Exams", weight=0.60),
        Category(name="Response Papers", weight=0.25),
        Category(name="Observation Project", weight=0.15),
    ],
    assignments=[
        Assignment(title="Response Paper 1: Harlow's Monkeys and Contact Comfort", category="Response Papers",
                   type="homework", due_in_days=-67, points_possible=20, points_earned=19),
        Assignment(title="Response Paper 2: The Strange Situation Across Cultures", category="Response Papers",
                   type="homework", due_in_days=-53, points_possible=20, points_earned=18),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-38, points_possible=100, points_earned=88, is_midterm=True),
        Assignment(title="Child Observation Proposal", category="Observation Project",
                   type="project", due_in_days=-28, points_possible=15, points_earned=14),
        Assignment(title="Response Paper 3: False-Belief and Theory of Mind", category="Response Papers",
                   type="homework", due_in_days=-19, points_possible=20, points_earned=17),
        Assignment(title="Child Observation Final Report", category="Observation Project",
                   type="project", due_in_days=9, points_possible=50),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=27, points_possible=100),
    ],
    notes=[
        Note(
            title="Piaget's stages - with the classic tasks",
            tags=["cognitive development", "midterm"],
            concepts=["Piaget's Stages of Cognitive Development", "Infant Research Methods"],
            body=(
                "## 1. Sensorimotor (0-2)\n"
                "- Learning through senses + actions; circular reactions\n"
                "- **Object permanence** emerges ~8 months; **A-not-B error** at 8-12 months\n"
                "- Critique: Baillargeon's violation-of-expectation studies suggest earlier knowledge "
                "(~3.5-5 months)\n\n"
                "## 2. Preoperational (2-7)\n"
                "- Symbolic thought, pretend play\n"
                "- **Egocentrism**: three mountains task\n"
                "- Fails **conservation** (liquid in tall vs wide glass): centration + no reversibility\n\n"
                "## 3. Concrete operational (7-11)\n"
                "- Conservation, classification, seriation\n"
                "- Logic works on concrete objects, not hypotheticals\n\n"
                "## 4. Formal operational (11+)\n"
                "- Abstract and hypothetical-deductive reasoning (pendulum task)\n"
                "- Not everyone reaches it in every domain\n\n"
                "**Big critiques:** underestimated infants; stages less uniform than claimed; ignored "
                "culture (-> Vygotsky)."
            ),
        ),
        Note(
            title="Strange Situation classifications",
            tags=["attachment", "response paper"],
            concepts=["Attachment Theory", "Erikson's Psychosocial Stages"],
            body=(
                "## Ainsworth's Strange Situation (12-18 months)\n"
                "8 short episodes: caregiver and infant in a playroom, a stranger enters, caregiver "
                "leaves twice and returns. The key measure is behavior at **reunion**.\n\n"
                "| Type | Approx. % (US samples) | Reunion behavior |\n"
                "|---|---|---|\n"
                "| Secure | ~60-65% | distressed when caregiver leaves, comforted on return |\n"
                "| Insecure-avoidant | ~20% | little distress, ignores caregiver on return |\n"
                "| Insecure-resistant | ~10-15% | very distressed, clingy but angry on return |\n"
                "| Disorganized | ~5-10% | contradictory, freezing (Main & Solomon) |\n\n"
                "### For response paper 2\n"
                "- German samples (Grossmann) had more avoidant infants; parents valued early independence.\n"
                "- Japanese samples had more resistant infants; babies were rarely left with strangers, so "
                "the procedure itself was more stressful.\n"
                "- Argument: the procedure may not measure the same thing in every culture.\n\n"
                "Link to Erikson: secure attachment ~ resolving **trust vs mistrust** in infancy."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ps241-syllabus.pdf",
            category="syllabus",
            summary=(
                "PS 241 Developmental Psychology syllabus: development from conception through adolescence, "
                "with three response papers, a child observation project and two exams."
            ),
            concept_notes=[
                ConceptNote(name="Prenatal Development and Teratogens", description="First unit of the course."),
                ConceptNote(name="Piaget's Stages of Cognitive Development", description="Central theory for the midterm."),
                ConceptNote(name="Theory of Mind", description="Social cognition unit, response paper 3."),
                ConceptNote(name="Adolescent Development", description="Final unit before the final exam."),
            ],
            extracted_text=(
                "PS 241 DEVELOPMENTAL PSYCHOLOGY\n"
                "Prerequisite: PS 101\n"
                "Text: Siegler, Saffran, Gershoff & Eisenberg, How Children Develop, 6th ed.\n\n"
                "DESCRIPTION\n"
                "A survey of human development from conception through adolescence. We examine "
                "physical, cognitive, linguistic, social and emotional development and the major "
                "theories that explain them (Piaget, Vygotsky, information processing, attachment "
                "theory, Erikson). Throughout, we focus on how researchers study children who cannot "
                "yet tell us what they know.\n\n"
                "UNITS\n"
                "1. Prenatal development, birth and the newborn\n"
                "2. Infant perception and research methods\n"
                "3. Theories of cognitive development -- MIDTERM\n"
                "4. Language development\n"
                "5. Attachment and emotional development\n"
                "6. Social cognition and theory of mind\n"
                "7. Moral development and adolescence\n\n"
                "GRADING\n"
                "Midterm 25% | Final 35% | Response papers (3 x 20 pts) 25% | Child observation "
                "project 15%\n\n"
                "OBSERVATION PROJECT\n"
                "Observe a child between 2 and 10 years old for at least two hours in a naturalistic "
                "setting (with written parental permission) and relate what you see to at least two "
                "theories from the course. The proposal is due before the observation; the final "
                "report is 6-8 pages."
            ),
        ),
        Document(
            file_name="ps241-lecture-infant-cognition.pdf",
            category="lecture_notes",
            summary=(
                "Lecture notes on how researchers study infant cognition: habituation, preferential "
                "looking and violation of expectation, with Baillargeon's drawbridge study as the key example."
            ),
            concept_notes=[
                ConceptNote(name="Infant Research Methods", description="Three core paradigms and the logic behind each."),
                ConceptNote(name="Piaget's Stages of Cognitive Development", description="Evidence that object permanence appears earlier than Piaget claimed."),
                ConceptNote(name="Language Acquisition", description="High-amplitude sucking used to test phoneme discrimination."),
            ],
            extracted_text=(
                "LECTURE 5 - STUDYING INFANT MINDS\n\n"
                "Problem: infants cannot follow instructions or answer questions. Researchers instead "
                "measure behaviors infants control well: looking time, sucking rate and heart rate.\n\n"
                "Preferential looking (Fantz, 1961): show two stimuli side by side. If the infant "
                "looks longer at one, they can tell the two apart. Newborns prefer patterned stimuli "
                "and face-like configurations.\n\n"
                "Habituation / dishabituation: present a stimulus repeatedly until looking time drops "
                "(habituation), then present a new one. Recovery of looking (dishabituation) shows the "
                "infant perceives the difference. The same logic underlies high-amplitude sucking "
                "studies of phoneme discrimination.\n\n"
                "Violation of expectation: infants look longer at events that seem impossible. "
                "Baillargeon (1985): 5-month-olds habituated to a screen rotating 180 degrees like a "
                "drawbridge. A box was then placed behind it. Infants looked longer when the screen "
                "appeared to pass through the hidden box (impossible event) than when it stopped at "
                "112 degrees (possible event), suggesting they represented the box even though they "
                "could not see it -- object permanence months earlier than Piaget proposed.\n\n"
                "Critique: longer looking might reflect perceptual novelty rather than surprise "
                "(Bogartz). Interpreting looking time is the central debate in this literature."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Piaget's Stages of Cognitive Development", front="A-not-B error", back="An 8-12 month old keeps searching at location A after watching a toy hidden at B."),
        Flashcard(concept="Attachment Theory", front="Four Strange Situation classifications", back="Secure, insecure-avoidant, insecure-resistant (ambivalent), disorganized."),
        Flashcard(concept="Vygotsky's Sociocultural Theory", front="Zone of proximal development", back="The gap between what a child can do alone and what they can do with guidance (Vygotsky)."),
        Flashcard(concept="Prenatal Development and Teratogens", front="Most vulnerable period for major structural birth defects", back="The embryonic period, about weeks 3-8, when organs form."),
        Flashcard(concept="Theory of Mind", front="Age most children pass the Sally-Anne false-belief task", back="Around 4 years old."),
        Flashcard(concept="Erikson's Psychosocial Stages", front="Erikson's adolescent crisis", back="Identity vs role confusion."),
        Flashcard(concept="Language Acquisition", front="Perceptual narrowing in speech", back="Infants discriminate non-native phonemes at 6-8 months but mostly lose this by 10-12 months (Werker & Tees)."),
        Flashcard(concept="Piaget's Stages of Cognitive Development", front="Conservation", back="Understanding that quantity stays the same despite changes in shape; typically achieved in the concrete operational stage."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Prenatal Development and Teratogens", "Language Acquisition", "Vygotsky's Sociocultural Theory", "Theory of Mind", "Erikson's Psychosocial Stages"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Beginnings", concepts=["Prenatal Development and Teratogens", "Infant Research Methods", "Attachment Theory", "Language Acquisition"]),
        Unit(name="Cognitive development", concepts=["Piaget's Stages of Cognitive Development", "Vygotsky's Sociocultural Theory", "Theory of Mind"]),
        Unit(name="Social and moral development", concepts=["Erikson's Psychosocial Stages", "Moral Development", "Adolescent Development"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        exam_concepts=["Prenatal Development and Teratogens", "Infant Research Methods", "Piaget's Stages of Cognitive Development", "Vygotsky's Sociocultural Theory"],
        overview=(
            "The midterm covers prenatal development, infant perception and research methods, and the "
            "major theories of cognitive development. Expect to compare Piaget and Vygotsky and to "
            "explain how a looking-time study supports a claim about infant knowledge."
        ),
        topics=[
            StudyGuideTopic(
                name="Theories of cognitive development",
                importance="The essay question will almost certainly compare Piaget and Vygotsky.",
                concepts=["Piaget's four stages and their hallmark tasks", "Assimilation and accommodation",
                          "Zone of proximal development and scaffolding", "Critiques of stage theory"],
            ),
            StudyGuideTopic(
                name="Infant research methods",
                importance="Multiple questions give a study description and ask what the infants' looking pattern shows.",
                concepts=["Preferential looking", "Habituation and dishabituation",
                          "Violation of expectation (Baillargeon's drawbridge)", "Looking-time interpretation debates"],
            ),
            StudyGuideTopic(
                name="Prenatal development",
                importance="This is my weakest unit and accounts for roughly a fifth of the exam.",
                concepts=["Germinal, embryonic and fetal periods", "Critical periods for teratogen exposure",
                          "Fetal alcohol spectrum disorder", "Thalidomide and limb defects"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Piaget's Stages of Cognitive Development", difficulty="easy", days_ago=47, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(
                    question="A 4-year-old says a tall thin glass holds more juice than a short wide glass with the same amount. She has not yet mastered:",
                    options=["Conservation", "Object permanence", "Abstract reasoning", "Symbolic thought"],
                    correct_answer="Conservation",
                    explanation="Preoperational children center on height and cannot mentally reverse the pour."),
                QuizQuestion(
                    question="Which stage is characterized by hypothetical-deductive reasoning?",
                    options=["Formal operational", "Concrete operational", "Preoperational", "Sensorimotor"],
                    correct_answer="Formal operational",
                    explanation="From about age 11, adolescents can reason systematically about hypotheticals."),
                QuizQuestion(
                    question="The three mountains task was designed to test:",
                    options=["Egocentrism", "Conservation", "Object permanence", "Seriation"],
                    correct_answer="Egocentrism",
                    explanation="Preoperational children tend to report their own view as the doll's view."),
                QuizQuestion(
                    question="Changing an existing scheme to fit new information is called:",
                    options=["Accommodation", "Assimilation", "Equilibration", "Centration"],
                    correct_answer="Accommodation",
                    explanation="Assimilation fits new information into an existing scheme; accommodation changes the scheme."),
            ],
        ),
        QuizAttempt(
            concept="Attachment Theory", difficulty="medium", days_ago=26, correct=[0, 1, 3],
            questions=[
                QuizQuestion(
                    question="Harlow's infant monkeys spent most of their time with the cloth mother because:",
                    options=["Contact comfort matters more than feeding for attachment",
                             "The cloth mother provided milk", "The wire mother was aggressive",
                             "They were conditioned to the cloth"],
                    correct_answer="Contact comfort matters more than feeding for attachment",
                    explanation="Even when only the wire mother gave milk, the monkeys clung to the cloth mother."),
                QuizQuestion(
                    question="In the Strange Situation, the episodes most important for classification are the:",
                    options=["Reunions with the caregiver", "Moments alone with the stranger",
                             "First minutes of free play", "Departures of the stranger"],
                    correct_answer="Reunions with the caregiver",
                    explanation="How the infant responds when the caregiver returns defines the classification."),
                QuizQuestion(
                    question="An infant who is extremely upset at separation and both clings to and pushes away the returning caregiver is classified as:",
                    options=["Insecure-resistant", "Insecure-avoidant", "Secure", "Disorganized"],
                    correct_answer="Insecure-resistant",
                    explanation="Resistant (ambivalent) infants seek contact but are angry and hard to soothe."),
                QuizQuestion(
                    question="Bowlby's 'internal working model' refers to:",
                    options=["Expectations about relationships built from early caregiving",
                             "A stage of cognitive development", "A measure of infant temperament",
                             "The amount of time spent with caregivers"],
                    correct_answer="Expectations about relationships built from early caregiving",
                    explanation="These mental representations guide later relationships."),
            ],
        ),
        QuizAttempt(
            concept="Prenatal Development and Teratogens", difficulty="medium", days_ago=7, correct=[0, 3],
            questions=[
                QuizQuestion(
                    question="The period from conception until implantation (about 2 weeks) is the:",
                    options=["Germinal period", "Embryonic period", "Fetal period", "Neonatal period"],
                    correct_answer="Germinal period",
                    explanation="The germinal period ends when the blastocyst implants in the uterine wall."),
                QuizQuestion(
                    question="Exposure to a teratogen is most likely to cause major structural defects during:",
                    options=["Weeks 3-8", "Weeks 1-2", "Weeks 20-30", "The final month"],
                    correct_answer="Weeks 3-8",
                    explanation="Organogenesis happens in the embryonic period, the critical period for most structures."),
                QuizQuestion(
                    question="Thalidomide, prescribed for morning sickness in the late 1950s, primarily caused:",
                    options=["Limb malformations", "Heart murmurs only", "Increased birth weight", "Color blindness"],
                    correct_answer="Limb malformations",
                    explanation="Exposure during limb-bud formation produced missing or shortened limbs."),
                QuizQuestion(
                    question="Which statement about fetal alcohol spectrum disorder is accurate?",
                    options=["No amount of alcohol during pregnancy is known to be safe",
                             "It only occurs with daily heavy drinking", "Its effects disappear by school age",
                             "It affects only physical appearance"],
                    correct_answer="No amount of alcohol during pregnancy is known to be safe",
                    explanation="Effects are dose-dependent but no safe threshold has been established; cognitive effects persist."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="How do we know what babies know?",
        topic="Infant Research Methods",
        mode="socratic",
        summary_bullets=[
            "Habituation-dishabituation shows infants can discriminate two stimuli.",
            "Violation of expectation infers knowledge from longer looking at impossible events.",
            "Longer looking could also mean perceptual novelty, so controls matter.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I don't get the drawbridge study. How does looking longer prove the baby knows the box "
                "is there?")),
            ChatMessage(role="assistant", content=(
                "Let's build it up. Before the box appears, babies watch the screen rotate a full 180 "
                "degrees again and again. What happens to their looking time over those trials, and why?")),
            ChatMessage(role="user", content="It goes down because they get bored. That's habituation."),
            ChatMessage(role="assistant", content=(
                "Right. Now the box goes behind the screen. In one test event the screen stops at 112 "
                "degrees, where it would hit the box. In the other it keeps going to 180 degrees, "
                "apparently right through the box. Which one is perceptually more like what they "
                "habituated to?")),
            ChatMessage(role="user", content=(
                "The 180 one, since it's the same motion. Oh, so if they look longer at that one, it's "
                "not because it's new. It's because it shouldn't be possible.")),
            ChatMessage(role="assistant", content=(
                "Exactly. That is the clever part: novelty predicts longer looking at the 112-degree "
                "event, but 5-month-olds looked longer at the familiar-looking 180-degree event. "
                "Baillargeon argued that only makes sense if they represented the hidden box. For your "
                "exam, also know the critique: some researchers argue other perceptual differences could "
                "explain the looking times, which is why later studies added more controls.")),
        ],
    ),
)
