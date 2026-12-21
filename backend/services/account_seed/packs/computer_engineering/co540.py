"""Computer Engineering seed pack: COM CO 540 — COM Core Special Topics."""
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
# COM CO 540 — COM Core Special Topics
# Fall 2026 section A1 topic: Media Innovation & Social Impact Practicum (MiSIP)
# ---------------------------------------------------------------------------

CO540 = Course(
    code="COM CO 540",
    name="COM Core Special Topics",
    department="Communication",
    credits=2,
    nickname="MiSIP",
    color="#DB2777",
    concepts=[
        Concept(name="Community Partner Collaboration", mastery=0.96,
                description="Working inside a partner organisation rather than studying it: showing up "
                            "to their meetings, learning their constraints, and taking direction."),
        Concept(name="Stakeholder Interviewing", mastery=0.8,
                description="Open questions, silence as a tool, following the answer rather than the "
                            "script, and capturing field notes that survive contact with a deadline."),
        Concept(name="Media Production for Advocacy", mastery=0.76,
                description="Making a short video, photo essay or written piece that serves a partner's "
                            "campaign goal rather than the maker's portfolio ambitions."),
        Concept(name="Scoping a Deliverable", mastery=0.63,
                description="Turning a partner's broad wish into a specific artifact with an owner, a "
                            "due date and an explicit definition of done, written down and agreed."),
        Concept(name="Professional Communication", mastery=0.55,
                description="Status updates a busy partner can read in thirty seconds, raising a problem "
                            "early, and the difference between a question and a request."),
        Concept(name="Audience and Channel Strategy", mastery=0.47,
                description="Choosing who a piece is actually for and where it will reach them, and "
                            "letting that decision drive length, format and tone."),
        Concept(name="Ethics of Representation", mastery=0.4,
                description="Informed consent, asset framing over deficit framing, participant review, "
                            "and who holds editorial control over a community's own story."),
        Concept(name="Portfolio Documentation", mastery=0.3,
                description="Recording process as well as product: the brief, the drafts, the partner's "
                            "feedback, and a clear account of what you personally contributed."),
        Concept(name="Impact Measurement", mastery=0.15,
                description="Separating outputs from outcomes, choosing an indicator a partner can "
                            "actually collect, and establishing a baseline before the work starts."),
        Concept(name="Theory of Change", mastery=0.05,
                description="The explicit chain from inputs through activities and outputs to outcomes "
                            "and long-term impact, with the assumptions between each link named."),
    ],
    edges=[
        Edge(source="Stakeholder Interviewing", target="Community Partner Collaboration",
             relationship="prerequisite", strength=0.85),
        Edge(source="Professional Communication", target="Community Partner Collaboration",
             relationship="builds_on", strength=0.7),
        Edge(source="Community Partner Collaboration", target="Scoping a Deliverable",
             relationship="prerequisite", strength=0.8),
        Edge(source="Audience and Channel Strategy", target="Media Production for Advocacy",
             relationship="prerequisite", strength=0.75),
        Edge(source="Ethics of Representation", target="Media Production for Advocacy",
             relationship="prerequisite", strength=0.8),
        Edge(source="Theory of Change", target="Impact Measurement",
             relationship="prerequisite", strength=0.9),
        Edge(source="Scoping a Deliverable", target="Portfolio Documentation",
             relationship="related", strength=0.6),
        Edge(source="Impact Measurement", target="Portfolio Documentation",
             relationship="related", strength=0.55),
    ],
    mastery_events=[
        MasteryEvent(concept="Community Partner Collaboration", delta=0.09,
                     reason="Partner kickoff meeting went well"),
        MasteryEvent(concept="Stakeholder Interviewing", delta=0.08,
                     reason="Second interview round, sharper questions"),
        MasteryEvent(concept="Impact Measurement", delta=-0.06,
                     reason="Could not name a baseline indicator"),
    ],
    categories=[
        Category(name="Partner Work", weight=0.4),
        Category(name="Reflection Memos", weight=0.25),
        Category(name="Final Portfolio", weight=0.35),
    ],
    assignments=[
        Assignment(title="Partner Brief and Scope Agreement", category="Partner Work", type="project",
                   due_in_days=-46, points_possible=25, points_earned=24),
        Assignment(title="Reflection Memo 1: Entering the Partnership", category="Reflection Memos",
                   type="homework", due_in_days=-33, points_possible=15, points_earned=14),
        Assignment(title="Midterm Partner Check-in", category="Partner Work", type="exam",
                   due_in_days=-18, points_possible=50, points_earned=41, is_midterm=True),
        Assignment(title="Interview Round and Field Notes", category="Partner Work", type="homework",
                   due_in_days=-5, points_possible=25, points_earned=22),
        Assignment(title="Reflection Memo 2: Ethics in the Field", category="Reflection Memos",
                   type="homework", due_in_days=9, points_possible=15),
        Assignment(title="Draft Deliverable for Partner Review", category="Partner Work", type="project",
                   due_in_days=25, points_possible=30),
        Assignment(title="Final Portfolio and Public Presentation", category="Final Portfolio",
                   type="project", due_in_days=39, points_possible=100),
    ],
    notes=[
        Note(
            title="Scope agreement with the partner — what I'd do differently",
            tags=["partner", "scoping", "misip"],
            concepts=["Scoping a Deliverable", "Community Partner Collaboration"],
            body=(
                "Kickoff with the partner went well right up to the point where we tried to write down "
                "what we were actually making. Notes from the second meeting, where it finally worked.\n\n"
                "## What they said first\n"
                "\"We'd love help telling our story better.\" That is a direction, not a deliverable. "
                "Three of us left the first meeting with three different pictures in our heads, which is "
                "exactly the failure mode the seminar reading warned about.\n\n"
                "## The four questions that unstuck it\n"
                "1. **Who is this for?** Not \"the public\" — the answer turned out to be prospective "
                "volunteers aged roughly 20-35.\n"
                "2. **Where will they see it?** Instagram and the volunteer signup page. That single "
                "answer killed the eight-minute documentary idea on the spot.\n"
                "3. **What should they do after seeing it?** Click through to the signup form. Having a "
                "specific action made every later editing decision easier.\n"
                "4. **What does done look like?** Three vertical videos, 45-60 seconds, captioned, "
                "delivered as files they own, by the second week of November.\n\n"
                "## The written agreement\n"
                "One page, and we both have a copy: the artifact, the owner on each side, the review "
                "dates, and — the part I would have skipped — what is explicitly NOT in scope. We wrote "
                "down that we are not rebuilding their website. That sentence has already saved one "
                "awkward conversation.\n\n"
                "## Lesson\n"
                "The partner is not being vague on purpose. They live inside the problem and I asked them "
                "to describe it from outside. Specific questions are the service here, not an imposition."
            ),
        ),
        Note(
            title="Outputs vs outcomes — the thing I still can't do",
            tags=["impact", "measurement", "memo2"],
            concepts=["Impact Measurement", "Theory of Change"],
            body=(
                "Half marks on the impact section of the midterm check-in. I can describe what we made; "
                "I cannot say what changed because of it. Trying to fix that here.\n\n"
                "## The ladder from the reading\n"
                "```\n"
                "inputs      what we put in         staff hours, equipment, our time\n"
                "activities  what we did            shot and edited three videos\n"
                "outputs     what exists now        three captioned videos, published\n"
                "outcomes    what changed           volunteer signups went from 4 to 11 a month\n"
                "impact      the long-run goal      the program runs at full staffing\n"
                "```\n"
                "Everything I wrote in the check-in was in the first three rows. Views, likes and "
                "follower counts are all OUTPUTS — they describe the artifact's reach, not anyone's "
                "changed behaviour.\n\n"
                "## Why this is hard and not just pedantic\n"
                "An outcome needs something measured BEFORE we started. We have no baseline for signups "
                "because nobody wrote the number down in September. Without it, even a real improvement "
                "is unattributable — the partner could reasonably say it was the season.\n\n"
                "## What I asked the partner for\n"
                "- monthly volunteer signups for the last twelve months (they have this in the CRM)\n"
                "- the signup-page click-through rate before the campaign\n"
                "- one qualitative measure: are new volunteers mentioning the videos at intake?\n\n"
                "## Leading vs lagging\n"
                "Signups are a lagging indicator — by the time they move, the work is long done. "
                "Click-through on the signup link is a leading one; it moves within days and predicts "
                "the signups. For a semester-length project, the leading indicator is the one we can "
                "actually report on in the final portfolio."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="co540-misip-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for the Fall section of COM CO 540, COM Core Special Topics, whose topic "
                    "this term is the Media Innovation and Social Impact Practicum (MiSIP).",
            concept_notes=[
                ConceptNote(name="Community Partner Collaboration",
                            description="The spine of the course; partners are assigned in week 2."),
                ConceptNote(name="Ethics of Representation",
                            description="Weeks 5-6 seminar, before any filming in the field."),
                ConceptNote(name="Impact Measurement",
                            description="Weeks 9-10, and a required section of the final portfolio."),
                ConceptNote(name="Portfolio Documentation",
                            description="Assembled continuously, presented publicly in week 14."),
            ],
            extracted_text=(
                "COM CO 540 COM Core Special Topics — 2 units\n"
                "Boston University College of Communication\n"
                "Section A1, COM 206, Tuesdays 11:00-12:15. Instructor: Gordon.\n"
                "Topics vary each semester. This semester's topic: Media Innovation and Social Impact "
                "Practicum.\n\n"
                "Course Description: Media Innovation & Social Impact Practicum (MiSIP) is a "
                "practice-oriented course that bridges academic study and real-world engagement by "
                "placing students directly alongside community partners. Rather than examining media's "
                "role in social change from a distance, students gain hands-on experience navigating the "
                "challenges and opportunities of impact-driven media work in collaboration with "
                "practitioners already doing it. Through this embedded partnership model, students "
                "develop professional skills, build meaningful relationships across sectors, and "
                "contribute substantively to ongoing initiatives, leaving the course not only with a "
                "deeper understanding of how media can advance social good, but with the experience and "
                "portfolio to prove it.\n\n"
                "Format: one seminar meeting a week, plus field hours with your assigned partner "
                "organisation. Expect roughly four field hours a week. The seminar exists to support the "
                "field work, not the other way round.\n\n"
                "Grading\n"
                "  Partner work (brief, check-in, field notes, draft)   40%\n"
                "  Reflection memos                                     25%\n"
                "  Final portfolio and public presentation              35%\n\n"
                "A note on partners: these are real organisations with real deadlines. Missing a partner "
                "meeting is not equivalent to missing a class. If something goes wrong, tell the "
                "instructor and the partner early; the course is far more forgiving of a problem raised "
                "in week six than of one discovered in week thirteen.\n\n"
                "Schedule\n"
                "  1      What impact-driven media work actually involves\n"
                "  2      Partner assignments; the embedded partnership model\n"
                "  3-4    Scoping: turning a wish into a deliverable; writing the scope agreement\n"
                "  5-6    Ethics of representation: consent, framing, participant review\n"
                "  7      Interviewing and field notes\n"
                "  8      MIDTERM PARTNER CHECK-IN (partner attends)\n"
                "  9-10   Theory of change; outputs, outcomes and indicators\n"
                "  11-12  Audience and channel strategy; production work\n"
                "  13     Partner review of drafts\n"
                "  14     Final portfolio and public presentation\n"
            ),
        ),
        Document(
            file_name="co540-scope-agreement-template.pdf",
            category="reading",
            summary="The one-page scope agreement template the practicum requires every student team to "
                    "complete with its partner organisation before production begins.",
            concept_notes=[
                ConceptNote(name="Scoping a Deliverable",
                            description="The template's required fields, including what is out of scope."),
                ConceptNote(name="Professional Communication",
                            description="Named owners and review dates on both sides."),
            ],
            extracted_text=(
                "MiSIP Scope Agreement — one page, signed by both sides before production begins\n\n"
                "Why this exists. Most practicum partnerships that go badly go badly for the same "
                "reason: the student and the partner each held a reasonable but different picture of "
                "what was being made, and neither discovered the gap until the deliverable arrived. The "
                "agreement is not a contract. It is a forcing function for a conversation.\n\n"
                "Required fields\n"
                "  1. The artifact. What physically exists at the end? Name a format, a quantity and a "
                "length. 'Three vertical videos, 45-60 seconds, captioned' is a deliverable; 'social "
                "media support' is not.\n"
                "  2. The audience. Who is this for, specifically enough to exclude someone? If the "
                "answer is 'the general public', keep asking.\n"
                "  3. The desired action. What should a member of that audience do after encountering "
                "it? This decides length, platform and tone more than any aesthetic preference will.\n"
                "  4. Owners. One named person on the student side and one on the partner side. Not a "
                "team, a person.\n"
                "  5. Review dates. At minimum a draft review and a final review, as calendar dates.\n"
                "  6. Out of scope. The field students most want to skip and most need. Write down the "
                "adjacent work you are NOT doing: the website, the annual report, the ongoing posting "
                "schedule.\n"
                "  7. Assets and access. Who provides footage, logos, interviewees and permissions, and "
                "by when.\n"
                "  8. Ownership. Who holds the files and the usage rights at the end. The default in "
                "this practicum is that the partner owns the deliverable and the student retains the "
                "right to show it in a portfolio.\n\n"
                "Revising the agreement is normal and expected. Scope changes are fine; silent scope "
                "changes are the failure. If the work moves, update the page and have both owners "
                "initial it.\n"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Impact Measurement", front="Output versus outcome",
                  back="An output is what now exists because of the work (three published videos). An "
                       "outcome is what changed in someone's behaviour or situation because of it."),
        Flashcard(concept="Impact Measurement", front="Why does a baseline matter?",
                  back="Without the indicator's value before the work began, any later change cannot be "
                       "attributed to the work. Collect the baseline before production starts."),
        Flashcard(concept="Impact Measurement", front="Leading versus lagging indicator",
                  back="A leading indicator moves early and predicts later change (link click-through); "
                       "a lagging one confirms it after the fact (volunteer signups)."),
        Flashcard(concept="Theory of Change", front="The theory-of-change chain",
                  back="Inputs, then activities, then outputs, then outcomes, then long-run impact — "
                       "with the assumption between each pair of links stated explicitly."),
        Flashcard(concept="Ethics of Representation", front="Asset framing versus deficit framing",
                  back="Deficit framing defines a community by what it lacks; asset framing leads with "
                       "its existing strengths, expertise and relationships."),
        Flashcard(concept="Ethics of Representation", front="What does informed consent require?",
                  back="The participant understands how the material will be used, where it will "
                       "appear, and that they can decline or withdraw without penalty."),
        Flashcard(concept="Scoping a Deliverable", front="Four questions that turn a wish into a deliverable",
                  back="Who is it for? Where will they see it? What should they do next? What does done "
                       "look like, as a format, quantity and date?"),
        Flashcard(concept="Scoping a Deliverable", front="Why does the scope agreement list what is OUT of scope?",
                  back="Adjacent work expands silently otherwise. Naming the website or the posting "
                       "schedule as excluded prevents the awkward later conversation."),
        Flashcard(concept="Portfolio Documentation", front="What belongs in a practicum portfolio besides the finished piece?",
                  back="The brief, the drafts, the partner's feedback, and a clear statement of what you "
                       "personally contributed — process is assessed alongside product."),
    ],
    card_sets=[
        CardSet(name="Draft deliverable prep", concepts=["Theory of Change", "Impact Measurement", "Portfolio Documentation", "Ethics of Representation", "Scoping a Deliverable"],
                exam="Draft Deliverable for Partner Review", days_ago=2),
    ],
    units=[
        Unit(name="Working with a partner", concepts=["Community Partner Collaboration", "Stakeholder Interviewing", "Scoping a Deliverable", "Professional Communication"]),
        Unit(name="Making the work", concepts=["Media Production for Advocacy", "Audience and Channel Strategy", "Ethics of Representation"]),
        Unit(name="Showing the impact", concepts=["Portfolio Documentation", "Impact Measurement", "Theory of Change"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        overview=(
            "The Midterm Partner Check-in is a joint meeting: your partner is in the room, and the "
            "instructor is assessing whether the partnership is actually working, not whether you can "
            "recite the seminar readings. Bring the signed scope agreement, evidence of field hours, and "
            "an honest account of what is behind. The impact section is the one most students lose "
            "points on, because they describe what they made instead of what they expect to change."
        ),
        topics=[
            StudyGuideTopic(
                name="The scope agreement, as signed",
                importance="The first thing asked for. Be able to state the artifact, the audience and "
                           "the desired action in one sentence each, and point to what is out of scope.",
                concepts=["Scoping a Deliverable", "Community Partner Collaboration"],
            ),
            StudyGuideTopic(
                name="Evidence from the field",
                importance="Field notes and interview records, not a summary written the night before. "
                           "Dated notes showing how the plan changed on contact are what earn credit.",
                concepts=["Stakeholder Interviewing", "Professional Communication"],
            ),
            StudyGuideTopic(
                name="Ethics decisions already made",
                importance="Expect to be asked who consented to what, and whether anyone portrayed in "
                           "the work has seen it. Have an answer about framing ready.",
                concepts=["Ethics of Representation"],
            ),
            StudyGuideTopic(
                name="How this work will be measured",
                importance="The weakest section last time. Name one indicator, its baseline value, and "
                           "who collects it — and be able to say which outcome it stands in for.",
                concepts=["Impact Measurement", "Theory of Change"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Ethics of Representation", difficulty="medium", days_ago=16,
            questions=[
                QuizQuestion(
                    question="In community-engaged media practice, what does the principle \"nothing "
                             "about us without us\" require?",
                    options=["People affected by a story take part in deciding how it is told",
                             "Stories should avoid naming the communities they describe",
                             "Only community members may operate cameras",
                             "Journalists should not collaborate with nonprofit organisations"],
                    correct_answer="People affected by a story take part in deciding how it is told",
                    explanation="The principle is about shared editorial authority, not about avoiding "
                                "the subject or restricting who holds the equipment.",
                ),
                QuizQuestion(
                    question="What characterises a deficit framing of a community?",
                    options=["It defines the community primarily by its problems and what it lacks",
                             "It leads with the community's existing strengths and expertise",
                             "It relies exclusively on statistics",
                             "It avoids interviewing residents"],
                    correct_answer="It defines the community primarily by its problems and what it lacks",
                    explanation="Asset framing is the alternative: it opens from capability and "
                                "relationships rather than from need.",
                ),
                QuizQuestion(
                    question="For a filmed interview, informed consent requires that the participant "
                             "understands what?",
                    options=["How the footage will be used, where it will appear, and that they may "
                             "withdraw",
                             "Only that a camera is present and recording",
                             "The full production budget",
                             "The names of every other participant"],
                    correct_answer="How the footage will be used, where it will appear, and that they "
                                   "may withdraw",
                    explanation="Consent is to a specific use, in a specific place, revocably. Merely "
                                "noticing the camera is not consent to publication.",
                ),
                QuizQuestion(
                    question="What is the main purpose of letting a partner organisation review a draft "
                             "before publication?",
                    options=["To check accuracy and context with the people closest to the work",
                             "To transfer editorial control to the partner permanently",
                             "To satisfy a legal requirement that applies to all media",
                             "To shorten the production timeline"],
                    correct_answer="To check accuracy and context with the people closest to the work",
                    explanation="Participant review catches factual and contextual errors an outsider "
                                "cannot see; it is a practice norm here rather than a legal mandate.",
                ),
            ],
            correct=[0, 1, 2],
        ),
        QuizAttempt(
            concept="Impact Measurement", difficulty="hard", days_ago=6,
            questions=[
                QuizQuestion(
                    question="In a theory of change, which ordering is correct?",
                    options=["Outputs come before outcomes, which come before long-run impact",
                             "Impact comes before outcomes",
                             "Outcomes and outputs describe the same thing",
                             "Inputs come after outputs"],
                    correct_answer="Outputs come before outcomes, which come before long-run impact",
                    explanation="The chain runs inputs, activities, outputs, outcomes, impact — each "
                                "link depending on an assumption about the one before it.",
                ),
                QuizQuestion(
                    question="A campaign video records 2,400 views. What is that figure best classified "
                             "as?",
                    options=["An output", "An outcome", "An impact", "A theory of change"],
                    correct_answer="An output",
                    explanation="Views measure the artifact's reach. Only a change in what someone does "
                                "or experiences would count as an outcome.",
                ),
                QuizQuestion(
                    question="What is a baseline measurement?",
                    options=["The indicator's value before the work begins, so later change can be "
                             "attributed",
                             "The minimum result considered acceptable",
                             "The average across all partner organisations",
                             "The lowest budget the project can run on"],
                    correct_answer="The indicator's value before the work begins, so later change can be "
                                   "attributed",
                    explanation="Without a before-value, an improvement cannot be distinguished from "
                                "seasonality or any other coincident cause.",
                ),
                QuizQuestion(
                    question="How does a leading indicator differ from a lagging one?",
                    options=["It moves early and predicts later change",
                             "It can only be measured once the project has ended",
                             "It is always qualitative rather than numerical",
                             "It requires a randomised control group"],
                    correct_answer="It moves early and predicts later change",
                    explanation="Click-through on a signup link moves within days; the signups it "
                                "predicts arrive much later, which is why short projects report the "
                                "leading measure.",
                ),
            ],
            correct=[0],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="Turning the partner's wish into a deliverable",
        topic="Scoping a Deliverable",
        mode="socratic",
        summary_bullets=[
            "Converted \"tell our story better\" into three captioned vertical videos with a date.",
            "Used audience and desired action to rule out the long-documentary approach.",
            "Added an explicit out-of-scope line to the agreement before signing it.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "Our partner said they want help telling their story better. Everyone on my team heard "
                "something different. How do I get from that to something we can actually build?"
            )),
            ChatMessage(role="assistant", content=(
                "You narrow it with questions rather than guesses, and the order matters. Start with "
                "audience, because it constrains everything downstream. When they picture someone "
                "encountering this and it working, who is that person?"
            )),
            ChatMessage(role="user", content=(
                "I asked and at first they said 'the public'. When I pushed, it turned out they mean "
                "people who might volunteer — roughly twenties to mid-thirties."
            )),
            ChatMessage(role="assistant", content=(
                "That is a real audience, and pushing was the right move. Now the second question, which "
                "does most of the work: where will those people actually encounter it? Not where it "
                "could theoretically live — where this partner already reaches them."
            )),
            ChatMessage(role="user", content=(
                "Instagram, and the volunteer signup page on their site. Which... kills the eight-minute "
                "documentary we'd been sketching, doesn't it."
            )),
            ChatMessage(role="assistant", content=(
                "It does, and better now than in week twelve. Those two channels imply short, vertical "
                "and captioned, because most of that audience watches without sound. Third question: "
                "after someone watches, what do you want them to do? Name one action."
            )),
            ChatMessage(role="user", content=(
                "Click through and fill in the volunteer form. So the piece has to end on that, and it "
                "has to be short enough that they still have the attention to click."
            )),
            ChatMessage(role="assistant", content=(
                "Now you have a deliverable: three vertical videos, 45 to 60 seconds, captioned, each "
                "ending on the signup call to action, delivered as files the partner owns, by a named "
                "date. Write that on the scope page — and add the line most teams skip: what you are NOT "
                "doing. If their website is out of scope, say so now, while it is an easy sentence "
                "rather than an awkward conversation."
            )),
        ],
    ),
)
