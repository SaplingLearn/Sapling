"""Business Administration seed pack: QST MO 221 — Leading People and Teams."""
from __future__ import annotations

from services.account_seed.packs._text import dedented as _t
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
# QST MO 221 — Leading People and Teams
# ---------------------------------------------------------------------------

MO221 = Course(
    code="QST MO 221",
    name="Leading People and Teams",
    department="Management and Organizations",
    nickname="MO 221 Teams",
    color="#14B8A6",
    concepts=[
        Concept(name="Stages of Group Development", mastery=0.96,
                description="Tuckman's forming, storming, norming, performing and adjourning, and what a leader should do in each stage."),
        Concept(name="Psychological Safety", mastery=0.87,
                description="Edmondson's shared belief that a team is safe for interpersonal risk-taking, such as admitting mistakes or asking questions."),
        Concept(name="Big Five Personality Traits", mastery=0.8,
                description="Openness, conscientiousness, extraversion, agreeableness and neuroticism (OCEAN), and their links to job performance."),
        Concept(name="Motivation Theories", mastery=0.73,
                description="Expectancy theory (expectancy x instrumentality x valence), self-determination theory (autonomy, competence, relatedness), and goal setting."),
        Concept(name="Social Loafing", mastery=0.68,
                description="The tendency to put in less effort in a group than alone, and remedies like identifiable contributions and smaller teams."),
        Concept(name="Groupthink", mastery=0.56,
                description="Janis's model of cohesive groups suppressing dissent; symptoms like illusion of unanimity, and remedies like a devil's advocate."),
        Concept(name="Transformational Leadership", mastery=0.46,
                description="Leading through idealized influence, inspirational motivation, intellectual stimulation and individualized consideration."),
        Concept(name="Conflict Management Styles", mastery=0.37,
                description="Thomas-Kilmann styles (competing, collaborating, compromising, avoiding, accommodating); task vs relationship conflict."),
        Concept(name="Negotiation and BATNA", mastery=0.14,
                description="Best alternative to a negotiated agreement, reservation price, the ZOPA, and integrative vs distributive bargaining."),
        Concept(name="Organizational Culture", mastery=0.05,
                description="Schein's three levels: artifacts, espoused values, and basic underlying assumptions; how leaders shape culture."),
    ],
    edges=[
        Edge(source="Stages of Group Development", target="Conflict Management Styles", relationship="related", strength=0.6),
        Edge(source="Psychological Safety", target="Groupthink", relationship="related", strength=0.65),
        Edge(source="Motivation Theories", target="Social Loafing", relationship="related", strength=0.6),
        Edge(source="Conflict Management Styles", target="Negotiation and BATNA", relationship="builds_on", strength=0.75),
        Edge(source="Big Five Personality Traits", target="Transformational Leadership", relationship="related", strength=0.5),
        Edge(source="Motivation Theories", target="Transformational Leadership", relationship="prerequisite", strength=0.6),
        Edge(source="Transformational Leadership", target="Organizational Culture", relationship="related", strength=0.55),
        Edge(source="Psychological Safety", target="Stages of Group Development", relationship="related", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Big Five Personality Traits", delta=0.1, reason="Reflection 1 on my own OCEAN profile"),
        MasteryEvent(concept="Psychological Safety", delta=0.08, reason="Led team discussion on the Google Aristotle study"),
        MasteryEvent(concept="Conflict Management Styles", delta=0.06, reason="Mapped team conflict to Thomas-Kilmann"),
        MasteryEvent(concept="Groupthink", delta=-0.04, reason="Mixed up groupthink and group polarization on quiz"),
    ],
    categories=[
        Category(name="Reflection Papers", weight=0.25),
        Category(name="Team Project", weight=0.35),
        Category(name="Exams", weight=0.4),
    ],
    assignments=[
        Assignment(title="Reflection 1: My Big Five Profile", category="Reflection Papers", type="homework",
                   due_in_days=-54, points_possible=20, points_earned=19),
        Assignment(title="Team Charter", category="Team Project", type="project",
                   due_in_days=-46, points_possible=15, points_earned=15),
        Assignment(title="Reflection 2: What Motivated Me at My Summer Job", category="Reflection Papers", type="homework",
                   due_in_days=-33, points_possible=20, points_earned=18),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-19, points_possible=100, points_earned=91, is_midterm=True),
        Assignment(title="Interim Peer Evaluation", category="Team Project", type="other",
                   due_in_days=-8, points_possible=15, points_earned=14),
        Assignment(title="Reflection 3: Navigating Conflict on Our Team", category="Reflection Papers", type="homework",
                   due_in_days=9, points_possible=20),
        Assignment(title="Team Consulting Project Final Report", category="Team Project", type="project",
                   due_in_days=33, points_possible=100),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=40, points_possible=100),
    ],
    notes=[
        Note(
            title="Tuckman + what the leader should do",
            tags=["teams", "tuckman", "midterm"],
            concepts=["Stages of Group Development", "Conflict Management Styles", "Psychological Safety"],
            body=_t("""
                | Stage | What it looks like | Leader's job |
                |---|---|---|
                | **Forming** | Polite, unclear roles, looking to the leader | Set goals, clarify roles, write a team charter |
                | **Storming** | Disagreement over direction and roles | Surface conflict, keep it about the task, not people |
                | **Norming** | Shared norms and trust emerge | Reinforce norms, step back a little |
                | **Performing** | Self-managing, focused on results | Delegate, remove obstacles |
                | **Adjourning** | Wrapping up | Recognize contributions, capture lessons |

                Our consulting team hit **storming** in week 6 when two people wanted totally different project scopes. What helped: going back to the team charter and voting on criteria *before* voting on the scope.

                **Link to psychological safety:** storming is productive only if people feel safe disagreeing. Edmondson: safety isn't about being nice, it's about being able to say "I think this is wrong" without being punished.

                Task conflict (about ideas) can help performance; relationship conflict (personal) almost always hurts it.
            """),
        ),
        Note(
            title="Motivation theories side-by-side",
            tags=["motivation"],
            concepts=["Motivation Theories", "Social Loafing", "Transformational Leadership"],
            body=_t("""
                ## Expectancy theory (Vroom)
                Motivation = **Expectancy** (effort -> performance) x **Instrumentality** (performance -> reward) x **Valence** (do I value the reward?)
                Multiplicative: if any is zero, motivation is zero.

                ## Self-determination theory (Deci & Ryan)
                Intrinsic motivation needs **autonomy, competence, relatedness**. Big extrinsic rewards can *crowd out* intrinsic motivation.

                ## Goal setting (Locke & Latham)
                Specific + difficult goals beat "do your best," as long as there is commitment and feedback.

                ## Applying it: my summer job (Reflection 2)
                Expectancy was high, but instrumentality was low. Good shifts didn't change anything (flat pay, no recognition). That's why everyone did the minimum.

                ## Social loafing fix
                Make individual contributions **identifiable** (our peer evals do this), keep teams small, and make the task meaningful. Ties back to expectancy: if my effort isn't visible, instrumentality drops.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="mo221-syllabus.pdf",
            category="syllabus",
            summary="MO 221 syllabus: organizational behavior course on individual differences, motivation, team dynamics, leadership, conflict, negotiation and culture, assessed with reflection papers, a team consulting project and two exams.",
            concept_notes=[
                ConceptNote(name="Grading", description="Reflection papers 25%, team consulting project 35% (adjusted by peer evaluations), exams 40%."),
                ConceptNote(name="Team project", description="Semester-long consulting engagement with a BU student organization, ending in a written report."),
                ConceptNote(name="Peer evaluations", description="Interim and final peer ratings can move an individual's project grade up or down."),
            ],
            extracted_text=_t("""
                QST MO 221: Leading People and Teams
                Questrom School of Business, Boston University

                Course Purpose
                Most of the work you will do in organizations happens with and through other people. This course draws on organizational behavior research to help you understand yourself, motivate others, build effective teams, and lead through conflict and change.

                Learning Objectives
                1. Use evidence on personality and motivation to diagnose individual behavior at work.
                2. Explain how teams develop and why they succeed or fail.
                3. Compare leadership approaches and develop your own leadership style.
                4. Manage conflict and negotiate effectively.

                Assignments and Weights
                Reflection Papers (25%): three 2-3 page papers connecting course concepts to your own experience.
                Team Consulting Project (35%): team charter, interim peer evaluation, and final report for a client organization. Individual grades are adjusted by peer evaluations.
                Midterm Exam (20%) and Final Exam (20%).

                Weekly Schedule
                Week 1: Introduction; why organizational behavior matters
                Weeks 2-3: Personality (Big Five) and perception
                Weeks 4-5: Motivation: expectancy theory, self-determination, goal setting
                Week 6: Team development and team charters
                Week 7: Midterm
                Weeks 8-9: Team processes: psychological safety, groupthink, social loafing
                Weeks 10-11: Leadership: trait, behavioral, transformational
                Week 12: Conflict and negotiation
                Week 13: Organizational culture and change
                Week 14: Team presentations

                Readings come from the course pack, including Edmondson's work on psychological safety.
            """),
        ),
        Document(
            file_name="mo221-week8-team-processes-notes.pdf",
            category="lecture_notes",
            summary="Week 8 lecture notes on team processes: Edmondson's psychological safety research, Janis's groupthink symptoms and remedies, and social loafing.",
            concept_notes=[
                ConceptNote(name="Psychological safety", description="A shared belief that the team is safe for interpersonal risk-taking."),
                ConceptNote(name="Groupthink symptoms", description="Illusion of invulnerability, self-censorship, illusion of unanimity, and pressure on dissenters."),
                ConceptNote(name="Groupthink remedies", description="Assign a devil's advocate, have the leader speak last, and invite outside experts."),
                ConceptNote(name="Social loafing", description="Reduced individual effort in groups when contributions are not identifiable."),
            ],
            extracted_text=_t("""
                Week 8: Team Processes

                Psychological Safety
                Amy Edmondson studied hospital nursing teams and found that the best teams reported MORE medication errors, not fewer. The better teams were not making more mistakes; they felt safe enough to report them. Psychological safety is a shared belief that the team is safe for interpersonal risk-taking. Google's Project Aristotle found it was the strongest predictor of team effectiveness.

                Leaders build psychological safety by framing work as a learning problem, acknowledging their own fallibility, and modeling curiosity by asking questions.

                Groupthink (Janis, 1972)
                Highly cohesive groups can prioritize agreement over critical thinking. Classic examples: the Bay of Pigs invasion and the Challenger launch decision.
                Symptoms:
                - Illusion of invulnerability
                - Collective rationalization of warnings
                - Self-censorship of doubts
                - Illusion of unanimity
                - Direct pressure on dissenters
                Remedies: leader states their view last, assign a rotating devil's advocate, break into subgroups, hold a second-chance meeting before final decisions.

                Social Loafing
                Ringelmann's rope-pulling studies: individual effort declined as group size grew. Loafing increases when contributions are not identifiable and the task feels meaningless.
                Remedies: smaller teams, identifiable roles, peer evaluation, and meaningful tasks.

                Discussion: How might high psychological safety reduce the risk of groupthink?
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Stages of Group Development", front="Tuckman's five stages?", back="Forming, storming, norming, performing, adjourning."),
        Flashcard(concept="Psychological Safety", front="What is psychological safety?", back="A shared belief that the team is safe for interpersonal risk-taking (Edmondson)."),
        Flashcard(concept="Big Five Personality Traits", front="Big Five traits (OCEAN)?", back="Openness, conscientiousness, extraversion, agreeableness, neuroticism."),
        Flashcard(concept="Big Five Personality Traits", front="Which Big Five trait most consistently predicts job performance?", back="Conscientiousness."),
        Flashcard(concept="Motivation Theories", front="Expectancy theory formula?", back="Motivation = Expectancy x Instrumentality x Valence."),
        Flashcard(concept="Groupthink", front="Two remedies for groupthink?", back="Assign a devil's advocate; have the leader share their opinion last."),
        Flashcard(concept="Negotiation and BATNA", front="What is a BATNA?", back="Best Alternative To a Negotiated Agreement: what you do if the deal falls through. It sets your walk-away point."),
        Flashcard(concept="Negotiation and BATNA", front="What is the ZOPA?", back="Zone of possible agreement: the overlap between the buyer's and seller's reservation prices."),
        Flashcard(concept="Transformational Leadership", front="Four I's of transformational leadership?", back="Idealized influence, inspirational motivation, intellectual stimulation, individualized consideration."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Negotiation and BATNA", "Transformational Leadership", "Groupthink", "Motivation Theories", "Big Five Personality Traits"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Individuals at work", concepts=["Big Five Personality Traits", "Motivation Theories"]),
        Unit(name="Teams", concepts=["Stages of Group Development", "Psychological Safety", "Social Loafing", "Groupthink"]),
        Unit(name="Leading and negotiating", concepts=["Transformational Leadership", "Conflict Management Styles", "Negotiation and BATNA", "Organizational Culture"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        overview="The midterm covers weeks 1-6: personality and perception, motivation theories, and team development. Format: multiple choice plus two short essays that apply a theory to a scenario.",
        topics=[
            StudyGuideTopic(name="Motivation theories applied",
                            importance="One essay always gives a demotivated employee and asks which theory explains it and what to change.",
                            concepts=["Motivation Theories", "Social Loafing"]),
            StudyGuideTopic(name="Team development",
                            importance="Know each Tuckman stage and the leader's role; expect a scenario to classify.",
                            concepts=["Stages of Group Development", "Psychological Safety"]),
            StudyGuideTopic(name="Personality at work",
                            importance="Multiple choice on the Big Five and which traits predict performance and leadership.",
                            concepts=["Big Five Personality Traits"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Motivation Theories", difficulty="medium", days_ago=42,
            questions=[
                QuizQuestion(
                    question="An employee believes hard work will lead to a great sales number but that the company never rewards top sellers. Which expectancy component is low?",
                    options=["Instrumentality", "Expectancy", "Valence", "Self-efficacy"], correct_answer="Instrumentality",
                    explanation="Instrumentality is the belief that performance leads to rewards."),
                QuizQuestion(
                    question="According to self-determination theory, which three needs support intrinsic motivation?",
                    options=["Autonomy, competence, relatedness", "Pay, security, status", "Achievement, power, affiliation", "Expectancy, instrumentality, valence"],
                    correct_answer="Autonomy, competence, relatedness",
                    explanation="Deci and Ryan's three basic psychological needs."),
                QuizQuestion(
                    question="Goal-setting research finds the highest performance comes from goals that are:",
                    options=["Specific and difficult", "Vague and easy", "Do-your-best", "Set only by the manager"], correct_answer="Specific and difficult",
                    explanation="Locke and Latham: specific, challenging goals with commitment and feedback."),
            ],
            correct=[0, 1, 2],
        ),
        QuizAttempt(
            concept="Groupthink", difficulty="medium", days_ago=16,
            questions=[
                QuizQuestion(
                    question="Which is a symptom of groupthink?",
                    options=["Illusion of unanimity", "Frequent task conflict", "High social loafing", "Low cohesion"], correct_answer="Illusion of unanimity",
                    explanation="Members assume silence means agreement."),
                QuizQuestion(
                    question="Which practice best reduces the risk of groupthink?",
                    options=["The leader shares their opinion last", "Increasing team cohesion", "Making decisions faster", "Removing outside experts"],
                    correct_answer="The leader shares their opinion last",
                    explanation="Early leader opinions anchor the group and suppress dissent."),
                QuizQuestion(
                    question="A group's final decision is more extreme than members' individual initial views. This is called:",
                    options=["Group polarization", "Groupthink", "Social loafing", "Escalation of commitment"], correct_answer="Group polarization",
                    explanation="Polarization is about the shift toward extremes; groupthink is about suppressed dissent."),
                QuizQuestion(
                    question="Edmondson found that better-led nursing teams reported more errors because:",
                    options=["They felt safe admitting mistakes", "They actually made more mistakes", "They had less training", "They were larger"],
                    correct_answer="They felt safe admitting mistakes",
                    explanation="Higher psychological safety increased reporting, not errors."),
            ],
            correct=[0, 1, 3],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="Prepping my BATNA for the negotiation exercise",
        topic="Negotiation and BATNA",
        mode="expository",
        summary_bullets=[
            "Defined BATNA, reservation price and ZOPA with the class job-offer exercise.",
            "Explained why improving your BATNA is the strongest source of leverage.",
            "Introduced integrative bargaining: trading on issues valued differently.",
        ],
        messages=[
            ChatMessage(role="user", content="We have a negotiation role-play next week where I'm the job candidate. I keep hearing BATNA but don't really know how to use it."),
            ChatMessage(role="assistant", content="BATNA is your Best Alternative To a Negotiated Agreement: what you'll actually do if this deal falls through. In your role, if you have another offer at $62,000, that offer is your BATNA. It sets your reservation price, the worst deal you'd accept. Anything below $62,000 is worse than walking away."),
            ChatMessage(role="user", content="And the employer has one too?"),
            ChatMessage(role="assistant", content="Yes. If their next-best candidate would cost them $70,000, they shouldn't pay you more than that. The range between your reservation price ($62k) and theirs ($70k) is the ZOPA, the zone of possible agreement. Any deal in that range beats both sides' alternatives; the negotiation decides where in it you land."),
            ChatMessage(role="user", content="So should I just tell them my other offer?"),
            ChatMessage(role="assistant", content="Mentioning a strong alternative can anchor them upward, but don't reveal your exact reservation price. Also look beyond salary: your role sheet probably lists start date, remote days and a signing bonus. If you care more about remote days and they care more about an early start date, trading those is integrative bargaining, and it creates value for both of you instead of just splitting the salary range."),
        ],
    ),
)
