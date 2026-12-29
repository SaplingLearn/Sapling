"""Mechanical Engineering seed pack: ENG EK 301 — Engineering Mechanics 1 (Statics)."""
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
# ENG EK 301 — Engineering Mechanics 1 (Statics)
# ---------------------------------------------------------------------------

EK301 = Course(
    code="ENG EK 301",
    name="Engineering Mechanics 1",
    department="Engineering Core",
    nickname="Statics",
    color="#EA580C",
    concepts=[
        Concept(name="Force Vectors", mastery=0.96,
                description="Resolving forces into Cartesian components, unit vectors and direction cosines, "
                            "and position vectors r = (xB − xA)i + (yB − yA)j + (zB − zA)k."),
        Concept(name="Free-Body Diagrams", mastery=0.78,
                description="Isolating a body, replacing supports with reactions (pin: 2 forces, roller: 1, "
                            "fixed: 2 forces + moment), and drawing every external load."),
        Concept(name="Particle Equilibrium", mastery=0.7,
                description="ΣF = 0 for a particle: ΣFx = 0, ΣFy = 0 (and ΣFz = 0 in 3D), applied to cables, "
                            "pulleys and springs."),
        Concept(name="Moments and Couples", mastery=0.55,
                description="Moment of a force M = r × F, the scalar form M = Fd, Varignon's theorem, couple "
                            "moments and equivalent force-couple systems."),
        Concept(name="Rigid Body Equilibrium", mastery=0.48,
                description="ΣFx = 0, ΣFy = 0, ΣM = 0 for a rigid body; choosing a moment point to eliminate "
                            "unknowns; statically determinate vs indeterminate supports."),
        Concept(name="Method of Joints", mastery=0.4,
                description="Analysing a truss joint by joint as concurrent-force particles; tension positive, "
                            "compression negative; spotting zero-force members."),
        Concept(name="Distributed Loads", mastery=0.3,
                description="Replacing a distributed load w(x) with a resultant equal to the area under the "
                            "load curve, acting through its centroid."),
        Concept(name="Method of Sections", mastery=0.22,
                description="Cutting a truss through at most three members of unknown force and using "
                            "rigid-body equilibrium of one side to find them directly."),
        Concept(name="Friction", mastery=0.05,
                description="Dry (Coulomb) friction F ≤ μs N, impending motion, tipping vs slipping, and "
                            "wedges."),
        Concept(name="Centroids and Moments of Inertia", mastery=0.0,
                description="Centroids of composite areas x̄ = ΣxA/ΣA, area moments of inertia, and the "
                            "parallel-axis theorem I = Ic + Ad²."),
    ],
    edges=[
        Edge(source="Force Vectors", target="Particle Equilibrium", relationship="prerequisite", strength=0.9),
        Edge(source="Free-Body Diagrams", target="Particle Equilibrium", relationship="prerequisite", strength=0.85),
        Edge(source="Free-Body Diagrams", target="Rigid Body Equilibrium", relationship="prerequisite", strength=0.9),
        Edge(source="Moments and Couples", target="Rigid Body Equilibrium", relationship="prerequisite", strength=0.9),
        Edge(source="Particle Equilibrium", target="Method of Joints", relationship="prerequisite", strength=0.85),
        Edge(source="Method of Sections", target="Method of Joints", relationship="builds_on", strength=0.7),
        Edge(source="Rigid Body Equilibrium", target="Method of Sections", relationship="prerequisite", strength=0.85),
        Edge(source="Distributed Loads", target="Centroids and Moments of Inertia", relationship="related", strength=0.7),
        Edge(source="Free-Body Diagrams", target="Friction", relationship="prerequisite", strength=0.7),
    ],
    mastery_events=[
        MasteryEvent(concept="Force Vectors", delta=0.12, reason="HW 1: 28/30"),
        MasteryEvent(concept="Moments and Couples", delta=-0.06, reason="Sign errors on HW 3 cross products"),
        MasteryEvent(concept="Method of Joints", delta=-0.08, reason="HW 4: mixed up tension and compression"),
        MasteryEvent(concept="Method of Sections", delta=0.1, reason="Tutor session cutting a Pratt truss"),
    ],
    categories=[
        Category(name="Homework", weight=0.2),
        Category(name="Exams", weight=0.55),
        Category(name="Truss Project", weight=0.25),
    ],
    assignments=[
        Assignment(title="HW 1: Force Vectors in 2D and 3D", category="Homework", type="homework",
                   due_in_days=-67, points_possible=30, points_earned=28),
        Assignment(title="HW 2: Particle Equilibrium and FBDs", category="Homework", type="homework",
                   due_in_days=-55, points_possible=30, points_earned=26),
        Assignment(title="HW 3: Moments, Couples and Equivalent Systems", category="Homework", type="homework",
                   due_in_days=-41, points_possible=30, points_earned=22),
        Assignment(title="Midterm Exam: Particles and Rigid Bodies", category="Exams", type="exam",
                   due_in_days=-28, points_possible=100, points_earned=71, is_midterm=True),
        Assignment(title="HW 4: Method of Joints and Sections", category="Homework", type="homework",
                   due_in_days=-14, points_possible=30, points_earned=19),
        Assignment(title="Truss Analysis Project: Design Report", category="Truss Project", type="project",
                   due_in_days=9, points_possible=100),
        Assignment(title="HW 5: Distributed Loads and Friction", category="Homework", type="homework",
                   due_in_days=18, points_possible=30),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=34, points_possible=100),
    ],
    notes=[
        Note(
            title="Rigid body equilibrium — my checklist",
            tags=["equilibrium", "FBD", "midterm"],
            concepts=["Rigid Body Equilibrium", "Free-Body Diagrams", "Moments and Couples"],
            body=(
                "1. **Draw the FBD.** Remove every support and replace with reactions:\n"
                "   - Pin -> Ax, Ay\n"
                "   - Roller -> one force normal to the surface\n"
                "   - Fixed support -> Ax, Ay, **M_A**\n"
                "2. **Count unknowns.** 2D gives 3 equations. More than 3 unknowns = statically indeterminate "
                "(not on our exams).\n"
                "3. **Take moments about the point with the most unknowns** — they drop out.\n"
                "4. Then ΣFx = 0 and ΣFy = 0 for the rest.\n"
                "5. **Sanity check** with a moment sum about a different point.\n\n"
                "**Sign convention:** counterclockwise moments positive. I lost points on HW 3 because I "
                "switched conventions halfway through a problem.\n\n"
                "**Example (simply supported beam):** 6 m span, 12 kN point load 2 m from A.\n"
                "ΣM_A = 0: B_y(6) − 12(2) = 0 -> **B_y = 4 kN**\n"
                "ΣFy = 0: A_y + 4 − 12 = 0 -> **A_y = 8 kN**\n"
                "Makes sense: the load is closer to A, so A carries more.\n\n"
                "A negative answer just means the reaction points the other way — don't redraw the FBD."
            ),
        ),
        Note(
            title="Trusses — joints vs sections",
            tags=["trusses", "project"],
            concepts=["Method of Joints", "Method of Sections", "Particle Equilibrium"],
            body=(
                "**Assumptions:** members are two-force members, pinned at the joints, loads only at the joints, "
                "weight neglected. So each member force is purely axial.\n\n"
                "### Method of joints\n"
                "- Find support reactions first (whole-truss FBD)\n"
                "- Start at a joint with **≤ 2 unknowns**\n"
                "- Assume every member is in **tension** (arrow pulling away from the joint). A negative "
                "result = compression. Keep the sign when moving to the next joint!\n\n"
                "### Zero-force members\n"
                "- Two non-collinear members at an unloaded joint -> both zero\n"
                "- Three members, two collinear, unloaded joint -> the third is zero\n\n"
                "### Method of sections\n"
                "- Cut through **at most 3** members including the one you want\n"
                "- Take moments about the point where the other two cut members intersect -> one equation, "
                "one unknown\n\n"
                "For the truss project we need the force in every member to size them, so joints for the "
                "full table and sections to double-check the critical members at midspan."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ek301-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for ENG EK 301 Engineering Mechanics 1: statics of particles and rigid bodies, "
                    "trusses, distributed loads, friction and centroids, plus a team truss design project.",
            concept_notes=[
                ConceptNote(name="Force Vectors", description="Weeks 1–2, 2D and 3D components."),
                ConceptNote(name="Rigid Body Equilibrium", description="Weeks 5–6, core of the midterm."),
                ConceptNote(name="Method of Joints", description="Weeks 8–9, basis of the truss project."),
                ConceptNote(name="Friction", description="Week 12, after distributed loads."),
            ],
            extracted_text=(
                "ENG EK 301 Engineering Mechanics 1\n"
                "Boston University College of Engineering\n\n"
                "Course Description: Vector description of forces and moments. Equilibrium of particles and "
                "rigid bodies in two and three dimensions. Analysis of trusses, frames and machines. "
                "Distributed loads, centroids and area moments of inertia. Dry friction. Emphasis on "
                "drawing correct free-body diagrams and on systematic problem solving.\n\n"
                "Prerequisites: CAS PY 211 or concurrent enrollment; CAS MA 124 or equivalent.\n\n"
                "Grading\n"
                "  Homework  20%\n"
                "  Midterm exam  25%\n"
                "  Final exam  30%\n"
                "  Truss design project  25%\n\n"
                "Truss Design Project: Teams of three design a planar truss to span a fixed gap and carry "
                "a specified joint load at the lowest cost, where cost = material cost per unit length + "
                "cost per joint. Teams must compute every member force by the method of joints in MATLAB, "
                "identify the critical compression member using the provided buckling strength fit, and "
                "predict the failure load. Deliverables: design report, MATLAB code, and a cost table.\n\n"
                "Homework is due Fridays at 11:59 pm. Show the FBD for every problem: an answer without a "
                "free-body diagram receives at most half credit.\n\n"
                "Schedule\n"
                "  1-2  Force vectors, dot product, unit vectors\n"
                "  3-4  Particle equilibrium; moments and couples\n"
                "  5-6  Rigid body equilibrium in 2D and 3D\n"
                "  7  MIDTERM\n"
                "  8-9  Trusses: method of joints, method of sections\n"
                "  10-11  Distributed loads; centroids\n"
                "  12  Friction; 13 Moments of inertia"
            ),
        ),
        Document(
            file_name="ek301-lecture15-method-of-sections.pdf",
            category="lecture_notes",
            summary="Lecture on the method of sections for trusses: choosing a cut, taking moments about the "
                    "intersection of two cut members, and a worked Howe truss example.",
            concept_notes=[
                ConceptNote(name="Method of Sections", description="Cut through no more than three unknown members."),
                ConceptNote(name="Rigid Body Equilibrium", description="Each side of the cut is a rigid body in equilibrium."),
                ConceptNote(name="Zero-force members", description="Identify them first to simplify the analysis."),
                ConceptNote(name="Method of Joints", description="Used to check the sections result at one joint."),
            ],
            extracted_text=(
                "Lecture 15 — Trusses: The Method of Sections\n\n"
                "When to use it: you need the force in a few specific members, usually in the middle of a "
                "long truss, and working joint by joint from the support would take many steps and "
                "accumulate rounding error.\n\n"
                "Procedure\n"
                "  1. Find the support reactions from the FBD of the entire truss.\n"
                "  2. Pass an imaginary section through the truss, cutting the member of interest and no "
                "more than three members with unknown forces.\n"
                "  3. Draw the FBD of ONE side of the cut. Show each cut member force as tension (pointing "
                "away from the section).\n"
                "  4. Apply rigid-body equilibrium: ΣFx = 0, ΣFy = 0, ΣM = 0.\n"
                "  5. Choose the moment point at the intersection of two unknown member lines of action so "
                "that the third force is found from a single equation.\n\n"
                "Example: Howe truss, 6 panels at 3 m, height 4 m, 20 kN at each lower joint. By symmetry "
                "Ay = Gy = 50 kN. Cut through panel 3. Moments about the upper joint above the cut "
                "give the bottom chord force: F_bottom(4) = 50(9) − 20(6) − 20(3) = 270, so "
                "F_bottom = 67.5 kN (T). Moments about the lower joint give the top chord in compression. "
                "Vertical force balance gives the diagonal.\n\n"
                "Check: the top and bottom chords near midspan carry the largest forces — the truss acts "
                "like a deep beam, with compression on top and tension on the bottom."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Rigid Body Equilibrium", front="Reactions at a pin, a roller and a fixed support (2D)", back="Pin: 2 forces. Roller: 1 force normal to the surface. Fixed: 2 forces + 1 couple moment."),
        Flashcard(concept="Moments and Couples", front="Moment of a force (vector form)", back="M_O = r × F, where r runs from O to any point on the line of action of F."),
        Flashcard(concept="Moments and Couples", front="Varignon's theorem", back="The moment of a force about a point equals the sum of the moments of its components about that point."),
        Flashcard(concept="Rigid Body Equilibrium", front="Equilibrium equations for a 2D rigid body", back="ΣFx = 0, ΣFy = 0, ΣM_O = 0 — three independent equations."),
        Flashcard(concept="Method of Joints", front="Zero-force member rule (two members)", back="If only two non-collinear members meet at an unloaded joint, both carry zero force."),
        Flashcard(concept="Method of Sections", front="Method of sections: max unknown members per cut", back="Three — one for each 2D equilibrium equation."),
        Flashcard(concept="Distributed Loads", front="Resultant of a triangular distributed load", back="Magnitude = ½ w₀ L, acting at L/3 from the large end (2L/3 from the zero end)."),
        Flashcard(concept="Friction", front="Static friction condition", back="F ≤ μs N; at impending motion F = μs N."),
        Flashcard(concept="Centroids and Moments of Inertia", front="Parallel-axis theorem", back="I = I_c + A d², where d is the distance from the centroidal axis."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Centroids and Moments of Inertia", "Friction", "Method of Sections", "Distributed Loads", "Method of Joints"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Forces and particles", concepts=["Force Vectors", "Free-Body Diagrams", "Particle Equilibrium"]),
        Unit(name="Rigid bodies", concepts=["Moments and Couples", "Rigid Body Equilibrium", "Distributed Loads"]),
        Unit(name="Trusses", concepts=["Method of Joints", "Method of Sections"]),
        Unit(name="Friction and section properties", concepts=["Friction", "Centroids and Moments of Inertia"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        overview="The midterm covers weeks 1–6: force vectors, particle equilibrium, moments and rigid "
                 "body equilibrium. Every problem starts from a free-body diagram, and FBDs are graded "
                 "separately — a correct FBD earns partial credit even if the algebra goes wrong.",
        topics=[
            StudyGuideTopic(name="Forces in 3D", importance="One full problem with position vectors and unit vectors.",
                            concepts=["Force Vectors", "Particle Equilibrium"]),
            StudyGuideTopic(name="Moments", importance="Cross products are where you've been losing points; practise the sign.",
                            concepts=["Moments and Couples"]),
            StudyGuideTopic(name="Rigid body equilibrium", importance="Two of the four exam problems.",
                            concepts=["Rigid Body Equilibrium", "Free-Body Diagrams"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Moments and Couples", difficulty="medium", days_ago=38, correct=[0, 2],
            questions=[
                QuizQuestion(question="A 50 N force acts perpendicular to a 0.4 m wrench. The moment about the bolt is:",
                             options=["20 N·m", "125 N·m", "50.4 N·m", "12.5 N·m"],
                             correct_answer="20 N·m",
                             explanation="M = Fd = 50 × 0.4 = 20 N·m."),
                QuizQuestion(question="r = 2i m and F = 3j N. M = r × F equals:",
                             options=["6k N·m", "−6k N·m", "6i N·m", "0"],
                             correct_answer="6k N·m",
                             explanation="i × j = k, so (2)(3)k = 6k."),
                QuizQuestion(question="A couple moment has the same value about:",
                             options=["Every point", "Only its centroid", "Only the origin", "Points on its line of action"],
                             correct_answer="Every point",
                             explanation="A couple is a free vector."),
                QuizQuestion(question="Moving a force to a parallel line of action requires adding:",
                             options=["A couple moment equal to F times the offset distance", "A second equal force",
                                      "Nothing, forces are free vectors", "A distributed load"],
                             correct_answer="A couple moment equal to F times the offset distance",
                             explanation="An equivalent force-couple system keeps the same resultant moment."),
            ],
        ),
        QuizAttempt(
            concept="Method of Joints", difficulty="hard", days_ago=8, state="abandoned", correct=[1],
            questions=[
                QuizQuestion(question="At an unloaded joint, members AB and AC are collinear and AD is not. The force in AD is:",
                             options=["Zero", "Equal to AB", "Equal to AB + AC", "Cannot be determined"],
                             correct_answer="Zero",
                             explanation="With no load, nothing balances AD's perpendicular component, so it must be zero."),
                QuizQuestion(question="Solving a joint you get F_AB = −12 kN with tension assumed. Member AB is:",
                             options=["In compression, 12 kN", "In tension, 12 kN", "A zero-force member", "Statically indeterminate"],
                             correct_answer="In compression, 12 kN",
                             explanation="A negative result reverses the assumed tension."),
                QuizQuestion(question="Why start the method of joints at a support joint?",
                             options=["It usually has at most two unknown member forces once reactions are known",
                                      "Supports carry no force", "Moments are zero there", "It avoids zero-force members"],
                             correct_answer="It usually has at most two unknown member forces once reactions are known",
                             explanation="A joint is a particle, so it gives only two equations in 2D."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Method of sections on a Pratt truss",
        topic="Method of Sections",
        mode="socratic",
        summary_bullets=[
            "Chose a cut through three members including the one asked for",
            "Picked the moment point where two unknown members intersect",
            "Interpreted the sign to call the member tension or compression",
        ],
        messages=[
            ChatMessage(role="user", content="HW 4 asks for the force in member CD in the middle of a Pratt truss. Doing joints from A takes forever and my numbers keep drifting. Is there a faster way?"),
            ChatMessage(role="assistant", content="That's exactly what the method of sections is for. Since you already have the reactions, where would you cut so you slice through CD and no more than two other members?"),
            ChatMessage(role="user", content="Through CD on the top chord, the diagonal DI, and the bottom chord IJ?"),
            ChatMessage(role="assistant", content="Good, that's three unknowns, which a 2D rigid body can handle. Now, if you only want CD, which point could you take moments about so that DI and IJ both drop out?"),
            ChatMessage(role="user", content="Where DI and IJ meet — joint I. Then only CD and the left reaction plus the loads make moments."),
            ChatMessage(role="assistant", content="Exactly. Sum moments about I on the left piece: Ay times its distance to I, minus each joint load times its distance, plus F_CD times the truss height. If F_CD comes out negative while assumed in tension, CD is in compression, which is what you'd expect for a top chord near midspan. One equation, one unknown, and no drift from earlier joints."),
        ],
    ),
)
