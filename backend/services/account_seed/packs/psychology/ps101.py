"""Psychology major seed pack: CAS PS 101 — General Psychology."""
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
# CAS PS 101 — General Psychology
# ---------------------------------------------------------------------------

PS101 = Course(
    code="CAS PS 101",
    name="General Psychology",
    department="Psychological and Brain Sciences",
    nickname="Intro Psych",
    color="#E0697B",
    concepts=[
        Concept(name="Classical Conditioning", mastery=0.96,
                description="Pavlov's paradigm: US, UR, CS and CR; acquisition, extinction, spontaneous "
                            "recovery, and Watson and Rayner's Little Albert study."),
        Concept(name="Operant Conditioning", mastery=0.81,
                description="Skinner's reinforcement and punishment (positive and negative), shaping, and "
                            "the four schedules of reinforcement."),
        Concept(name="Research Methods in Psychology", mastery=0.77,
                description="Descriptive, correlational and experimental designs; independent and "
                            "dependent variables, random assignment and confounds."),
        Concept(name="Social Influence", mastery=0.72,
                description="Asch's line-judgment conformity studies, Milgram's obedience experiments, "
                            "and the bystander effect."),
        Concept(name="Memory Encoding and Retrieval", mastery=0.64,
                description="Atkinson-Shiffrin model, levels of processing, encoding specificity, and the "
                            "serial position effect."),
        Concept(name="Neurons and Neurotransmission", mastery=0.5,
                description="Basic neuron anatomy, the action potential, synapses and major "
                            "neurotransmitters at an introductory level."),
        Concept(name="Sensation and Perception", mastery=0.46,
                description="Transduction, absolute and difference thresholds (Weber's law), signal "
                            "detection theory, and Gestalt grouping principles."),
        Concept(name="Personality Theories", mastery=0.33,
                description="Freud's psychodynamic theory, humanistic approaches (Maslow, Rogers), and "
                            "the Big Five trait model."),
        Concept(name="States of Consciousness", mastery=0.19,
                description="Sleep stages and the roughly 90-minute cycle, REM sleep, circadian rhythms, "
                            "and psychoactive drug classes."),
        Concept(name="Psychological Disorders", mastery=0.08,
                description="DSM-5-TR classification, anxiety and mood disorders, schizophrenia, and the "
                            "diathesis-stress model."),
    ],
    edges=[
        Edge(source="Classical Conditioning", target="Operant Conditioning", relationship="related", strength=0.75),
        Edge(source="Classical Conditioning", target="Psychological Disorders", relationship="related", strength=0.45),
        Edge(source="Neurons and Neurotransmission", target="Sensation and Perception", relationship="prerequisite", strength=0.7),
        Edge(source="Neurons and Neurotransmission", target="States of Consciousness", relationship="builds_on", strength=0.55),
        Edge(source="Research Methods in Psychology", target="Social Influence", relationship="related", strength=0.5),
        Edge(source="Sensation and Perception", target="Memory Encoding and Retrieval", relationship="related", strength=0.5),
        Edge(source="Personality Theories", target="Psychological Disorders", relationship="related", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Classical Conditioning", delta=0.15, reason="4/4 on the classical conditioning quiz"),
        MasteryEvent(concept="Personality Theories", delta=-0.06, reason="Mixed up Big Five traits on quiz"),
        MasteryEvent(concept="Memory Encoding and Retrieval", delta=0.08, reason="Tutor session on levels of processing"),
        MasteryEvent(concept="Social Influence", delta=0.1, reason="Milgram reading response"),
    ],
    categories=[
        Category(name="Exams", weight=0.60),
        Category(name="Reading Quizzes", weight=0.25, drop_lowest=2),
        Category(name="Research Participation", weight=0.15),
    ],
    assignments=[
        Assignment(title="Reading Quiz: Ch. 2 Research Methods", category="Reading Quizzes", type="quiz",
                   due_in_days=-26, points_possible=10, points_earned=10),
        Assignment(title="Reading Quiz: Ch. 6 Learning", category="Reading Quizzes", type="quiz",
                   due_in_days=-5, points_possible=10, points_earned=9),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="Reading Quiz: Ch. 7 Memory", category="Reading Quizzes", type="quiz",
                   due_in_days=16, points_possible=10),
        Assignment(title="SONA Research Participation (4 credits)", category="Research Participation",
                   type="other", due_in_days=62, points_possible=4),
        Assignment(title="Reading Quiz: Ch. 14 Psychological Disorders", category="Reading Quizzes", type="quiz",
                   due_in_days=51, points_possible=10),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=74, points_possible=120),
    ],
    notes=[
        Note(
            title="Conditioning: classical vs operant",
            tags=["learning", "midterm"],
            concepts=["Classical Conditioning", "Operant Conditioning"],
            body=(
                "## Classical (Pavlov) = learning associations between STIMULI\n"
                "- US (food) -> UR (salivation, automatic)\n"
                "- CS (bell) paired with US -> eventually CS alone -> CR\n"
                "- **Extinction**: CS without US, CR fades. **Spontaneous recovery**: CR comes back after a rest.\n"
                "- Little Albert (Watson & Rayner, 1920): white rat (CS) + loud noise (US) -> fear (CR); "
                "generalized to a rabbit and a fur coat. Huge ethics problems.\n\n"
                "## Operant (Skinner) = learning from CONSEQUENCES of behavior\n"
                "- Positive = ADD something; negative = REMOVE something\n"
                "- Reinforcement increases behavior; punishment decreases it\n"
                "- Negative reinforcement is NOT punishment (taking aspirin removes a headache -> you take "
                "it more often)\n\n"
                "### Schedules\n"
                "- Fixed ratio: every nth response (piecework)\n"
                "- Variable ratio: unpredictable count (slot machines) -> **most resistant to extinction**\n"
                "- Fixed interval: scalloped pattern (studying before exams, ha)\n"
                "- Variable interval: steady responding (checking email)"
            ),
        ),
        Note(
            title="Milgram and Asch - numbers to know",
            tags=["social psych", "experiments"],
            concepts=["Social Influence", "Research Methods in Psychology"],
            body=(
                "## Asch (1951) line judgments\n"
                "- 1 real participant + 7 confederates giving obviously wrong answers\n"
                "- Conformed on about **37%** of critical trials\n"
                "- About **75%** conformed at least once\n"
                "- One dissenting confederate cut conformity sharply -> unanimity matters\n\n"
                "## Milgram (1963) obedience\n"
                "- 'Teacher' told to shock a 'learner' (confederate) for wrong answers, 15 V to 450 V\n"
                "- **65%** went all the way to 450 V\n"
                "- Obedience dropped when the experimenter gave orders by phone or when the teacher had "
                "to physically place the learner's hand on the plate\n\n"
                "## Why these matter for methods\n"
                "Both use deception, so they raise informed consent and debriefing issues. Milgram is a "
                "big reason IRBs exist. Neither is a true experiment in the basic version (no comparison "
                "group), but the variations are, since the situational factor is manipulated."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ps101-syllabus.pdf",
            category="syllabus",
            summary=(
                "PS 101 General Psychology syllabus: survey of the field from research methods and the "
                "brain through learning, memory, social and clinical psychology, with grading and SONA policy."
            ),
            concept_notes=[
                ConceptNote(name="Research Methods in Psychology", description="Week 1-2 foundation for reading every study in the course."),
                ConceptNote(name="Classical Conditioning", description="Learning unit, heavily tested on the midterm."),
                ConceptNote(name="Social Influence", description="Social psychology unit after the midterm."),
                ConceptNote(name="Psychological Disorders", description="Clinical unit at the end of the term."),
            ],
            extracted_text=(
                "PS 101 GENERAL PSYCHOLOGY\n"
                "Lecture: Mon/Wed/Fri 11:15-12:05, Tsai Performance Center\n"
                "Text: Myers & DeWall, Psychology, 13th edition\n\n"
                "COURSE GOALS\n"
                "This course surveys the science of behavior and mental processes. By the end of the "
                "semester you should be able to evaluate a psychological claim by asking how it was "
                "tested, describe the major perspectives in the field, and apply core findings about "
                "learning, memory and social influence to everyday life.\n\n"
                "SCHEDULE (abbreviated)\n"
                "Weeks 1-2 Thinking critically with psychological science; research methods\n"
                "Weeks 3-4 Biology of behavior; sensation and perception\n"
                "Weeks 5-6 Learning; memory -- MIDTERM\n"
                "Weeks 8-9 Consciousness; motivation and emotion\n"
                "Weeks 10-11 Social psychology; personality\n"
                "Weeks 12-14 Psychological disorders and therapies\n\n"
                "GRADING\n"
                "Midterm 25% | Final (cumulative) 35% | Reading quizzes 25% (two lowest dropped) | "
                "Research participation 15%\n\n"
                "RESEARCH PARTICIPATION\n"
                "You must earn 4 credits through the SONA system by the last day of classes. One credit "
                "equals one hour of participation. An alternative written assignment is available for "
                "students who prefer not to participate."
            ),
        ),
        Document(
            file_name="ps101-lecture-memory.pdf",
            category="lecture_notes",
            summary=(
                "Lecture notes on memory: the three-stage model, working memory capacity, levels of "
                "processing, encoding specificity and forgetting."
            ),
            concept_notes=[
                ConceptNote(name="Memory Encoding and Retrieval", description="Stages of memory and what makes encoding durable."),
                ConceptNote(name="Research Methods in Psychology", description="Godden and Baddeley as a factorial design."),
                ConceptNote(name="Neurons and Neurotransmission", description="Hippocampus and long-term potentiation previewed."),
            ],
            extracted_text=(
                "PS 101 - MEMORY\n\n"
                "Three-stage model (Atkinson & Shiffrin, 1968): sensory memory -> short-term memory -> "
                "long-term memory. Sensory memory: iconic (about 1/4 to 1/2 second, Sperling's partial-"
                "report task) and echoic (3-4 seconds). Short-term memory span is about 7 +/- 2 items "
                "(Miller, 1956); later research suggests closer to 4 chunks. Baddeley's working memory "
                "model adds a central executive, phonological loop and visuospatial sketchpad.\n\n"
                "Encoding. Levels of processing (Craik & Lockhart, 1972): semantic processing (does the "
                "word fit this sentence?) produces better recall than shallow structural processing (is "
                "the word in capital letters?). The self-reference effect is an especially deep form.\n\n"
                "Retrieval. Recall vs recognition vs relearning (Ebbinghaus's savings). Encoding "
                "specificity: retrieval is best when cues match the encoding context. Godden & Baddeley "
                "(1975) had divers learn words on land or 10 feet underwater; recall was better in the "
                "matching environment. Serial position effect: primacy and recency.\n\n"
                "Forgetting. Ebbinghaus's forgetting curve drops steeply then levels off. Proactive "
                "interference (old blocks new) vs retroactive interference (new blocks old).\n\n"
                "Takeaway for studying: spaced retrieval practice beats rereading."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Operant Conditioning", front="Negative reinforcement", back="Removing an aversive stimulus to INCREASE a behavior (e.g. a seatbelt chime stops when you buckle up)."),
        Flashcard(concept="Operant Conditioning", front="Which reinforcement schedule is most resistant to extinction?", back="Variable ratio."),
        Flashcard(concept="Classical Conditioning", front="Spontaneous recovery", back="Reappearance of an extinguished conditioned response after a rest period."),
        Flashcard(concept="Memory Encoding and Retrieval", front="Encoding specificity principle", back="Memory retrieval is best when retrieval cues match the context at encoding (Godden & Baddeley's divers)."),
        Flashcard(concept="Social Influence", front="Percent of Milgram's participants who reached 450 V", back="65% in the original 1963 study."),
        Flashcard(concept="Personality Theories", front="Big Five personality traits (OCEAN)", back="Openness, Conscientiousness, Extraversion, Agreeableness, Neuroticism."),
        Flashcard(concept="Sensation and Perception", front="Weber's law", back="The just-noticeable difference is a constant proportion of the original stimulus intensity."),
        Flashcard(concept="Research Methods in Psychology", front="Independent vs dependent variable", back="IV is manipulated by the experimenter; DV is measured to see the effect."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam review", concepts=["Classical Conditioning", "Sensation and Perception", "Memory Encoding and Retrieval", "Operant Conditioning", "Research Methods in Psychology"],
                exam="Midterm Exam", days_ago=2),
        CardSet(name="Weak spots", concepts=["Personality Theories", "Sensation and Perception"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Foundations of psychology", concepts=["Research Methods in Psychology", "Neurons and Neurotransmission", "Sensation and Perception", "States of Consciousness"]),
        Unit(name="Learning and memory", concepts=["Classical Conditioning", "Operant Conditioning", "Memory Encoding and Retrieval"]),
        Unit(name="The person in society", concepts=["Social Influence", "Personality Theories", "Psychological Disorders"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        exam_concepts=["Research Methods in Psychology", "Neurons and Neurotransmission", "Sensation and Perception", "Classical Conditioning", "Operant Conditioning", "Memory Encoding and Retrieval"],
        overview=(
            "The midterm covers chapters 1-7: research methods, biology of behavior, sensation and "
            "perception, learning and memory. Questions are mostly applied multiple choice, so practice "
            "classifying new scenarios rather than memorizing definitions."
        ),
        topics=[
            StudyGuideTopic(
                name="Learning",
                importance="Scenario questions asking you to label CS, US, or the type of reinforcement are worth the most points.",
                concepts=["Identifying US, UR, CS and CR in a new example",
                          "Positive vs negative reinforcement vs punishment",
                          "Reinforcement schedules and their response patterns",
                          "Extinction and spontaneous recovery"],
            ),
            StudyGuideTopic(
                name="Memory",
                importance="The professor said memory gets the most questions of any single chapter.",
                concepts=["Atkinson-Shiffrin stages and capacities", "Levels of processing",
                          "Encoding specificity and context effects", "Proactive vs retroactive interference"],
            ),
            StudyGuideTopic(
                name="Research methods",
                importance="Every chapter's questions assume you can tell a correlation from an experiment.",
                concepts=["Correlation does not imply causation", "Random assignment vs random sampling",
                          "Operational definitions", "Confounding variables"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Classical Conditioning", difficulty="easy", days_ago=40, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(
                    question="In Pavlov's experiments, the bell before conditioning is a:",
                    options=["Neutral stimulus", "Unconditioned stimulus", "Conditioned response", "Unconditioned response"],
                    correct_answer="Neutral stimulus",
                    explanation="The bell elicits no salivation until it has been paired with food."),
                QuizQuestion(
                    question="In the Little Albert study, the loud noise was the:",
                    options=["Unconditioned stimulus", "Conditioned stimulus", "Conditioned response", "Neutral stimulus"],
                    correct_answer="Unconditioned stimulus",
                    explanation="The noise naturally produced fear without any learning."),
                QuizQuestion(
                    question="A conditioned response that returns after extinction and a rest period shows:",
                    options=["Spontaneous recovery", "Generalization", "Discrimination", "Higher-order conditioning"],
                    correct_answer="Spontaneous recovery",
                    explanation="Extinction suppresses rather than erases the association."),
                QuizQuestion(
                    question="Albert also feared a white rabbit after conditioning with a white rat. This is:",
                    options=["Stimulus generalization", "Stimulus discrimination", "Extinction", "Shaping"],
                    correct_answer="Stimulus generalization",
                    explanation="The CR spread to stimuli similar to the original CS."),
            ],
        ),
        QuizAttempt(
            concept="Social Influence", difficulty="medium", days_ago=15, correct=[0, 1, 3],
            questions=[
                QuizQuestion(
                    question="In Milgram's original study, about what percentage of participants delivered the maximum 450 V shock?",
                    options=["65%", "10%", "35%", "90%"],
                    correct_answer="65%",
                    explanation="26 of 40 participants obeyed to the end."),
                QuizQuestion(
                    question="In Asch's studies, conformity dropped most when:",
                    options=["One confederate gave the correct answer", "The group grew from 7 to 15",
                             "The lines were harder to judge", "Participants answered last"],
                    correct_answer="One confederate gave the correct answer",
                    explanation="Breaking the majority's unanimity sharply reduced conformity."),
                QuizQuestion(
                    question="The bystander effect predicts that a person is LESS likely to help when:",
                    options=["More bystanders are present", "They are alone", "The victim is a friend", "The emergency is unambiguous"],
                    correct_answer="More bystanders are present",
                    explanation="Diffusion of responsibility grows with the number of bystanders."),
                QuizQuestion(
                    question="Changing your behavior because you want to be liked by a group is:",
                    options=["Normative social influence", "Informational social influence", "Obedience", "Social facilitation"],
                    correct_answer="Normative social influence",
                    explanation="Normative influence comes from the desire for acceptance; informational from wanting to be correct."),
            ],
        ),
        QuizAttempt(
            concept="Personality Theories", difficulty="medium", days_ago=0, state="open", correct=[1, 2],
            questions=[
                QuizQuestion(
                    question="In Freud's theory, the part of personality operating on the reality principle is the:",
                    options=["Ego", "Id", "Superego", "Libido"],
                    correct_answer="Ego",
                    explanation="The ego mediates between the id's demands and reality."),
                QuizQuestion(
                    question="Which Big Five trait is most associated with emotional instability and anxiety?",
                    options=["Neuroticism", "Openness", "Agreeableness", "Conscientiousness"],
                    correct_answer="Neuroticism",
                    explanation="High neuroticism means more frequent negative emotions."),
                QuizQuestion(
                    question="Carl Rogers emphasized that growth requires:",
                    options=["Unconditional positive regard", "Resolving the Oedipus complex",
                             "Reinforcement of desired traits", "High self-monitoring"],
                    correct_answer="Unconditional positive regard",
                    explanation="Rogers' person-centered approach centers acceptance, genuineness and empathy."),
                QuizQuestion(
                    question="The top of Maslow's hierarchy of needs is:",
                    options=["Self-actualization", "Esteem", "Belongingness and love", "Safety"],
                    correct_answer="Self-actualization",
                    explanation="Self-transcendence was added later, but the classic pyramid tops out at self-actualization."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Why deep processing works",
        topic="Memory Encoding and Retrieval",
        mode="socratic",
        summary_bullets=[
            "Semantic (meaning-based) encoding produces better recall than shallow encoding.",
            "Encoding specificity: match retrieval cues to the study context.",
            "Spaced retrieval practice beats rereading for exam prep.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I reread the memory chapter three times and still blanked on the quiz. Why doesn't "
                "rereading work?")),
            ChatMessage(role="assistant", content=(
                "Let's use the chapter itself to explain it. In Craik and Lockhart's study, which task "
                "led to better recall: deciding if a word was in capital letters, or deciding if it fit "
                "a sentence?")),
            ChatMessage(role="user", content="The sentence one, because you have to think about what the word means."),
            ChatMessage(role="assistant", content=(
                "Right, semantic processing is deeper. Now compare that to rereading: when you reread a "
                "familiar page, how much are you processing meaning, versus just recognizing that the "
                "words look familiar?")),
            ChatMessage(role="user", content=(
                "Mostly recognizing, I guess. It feels like I know it because it looks familiar.")),
            ChatMessage(role="assistant", content=(
                "That feeling is the trap: recognition is easier than recall, so familiarity fools you. "
                "The quiz asked you to recall. A better plan: close the book and write out the "
                "three-stage model from memory, then check it, and repeat a couple of days later. That "
                "uses deep processing, practices the same kind of retrieval the exam requires, and adds "
                "spacing, which fights the steep early drop in Ebbinghaus's forgetting curve.")),
        ],
    ),
)
