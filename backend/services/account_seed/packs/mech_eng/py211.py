"""Mechanical Engineering seed pack: CAS PY 211 — General Physics 1."""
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
# CAS PY 211 — General Physics 1
# ---------------------------------------------------------------------------

PY211 = Course(
    code="CAS PY 211",
    name="General Physics 1",
    department="Physics",
    nickname="Physics 1",
    color="#16A34A",
    concepts=[
        Concept(name="One-Dimensional Kinematics", mastery=0.96,
                description="Displacement, velocity and acceleration; the constant-acceleration equations "
                            "v = v₀ + at, x = x₀ + v₀t + ½at², v² = v₀² + 2aΔx."),
        Concept(name="Projectile Motion", mastery=0.8,
                description="Independent horizontal (constant velocity) and vertical (a = −g) motion; range, "
                            "maximum height and time of flight."),
        Concept(name="Newton's Laws of Motion", mastery=0.76,
                description="Inertia, ΣF = ma, and action–reaction pairs; drawing force diagrams and applying "
                            "Newton's second law along chosen axes."),
        Concept(name="Friction and Inclined Planes", mastery=0.64,
                description="Static and kinetic friction (fs ≤ μs N, fk = μk N), tilted axes on an incline, "
                            "and N = mg cos θ."),
        Concept(name="Uniform Circular Motion", mastery=0.52,
                description="Centripetal acceleration a = v²/r, the net force toward the centre, banked "
                            "curves and vertical loops."),
        Concept(name="Work-Energy Theorem", mastery=0.47,
                description="W = F·d = Fd cos θ, kinetic energy ½mv², and W_net = ΔK; work by variable "
                            "forces like springs (½kx²)."),
        Concept(name="Conservation of Energy", mastery=0.36,
                description="K + U conserved when only conservative forces act; Ki + Ui + W_nc = Kf + Uf when "
                            "friction does work."),
        Concept(name="Momentum and Collisions", mastery=0.2,
                description="p = mv, impulse J = FΔt = Δp, and conservation of momentum in elastic and "
                            "perfectly inelastic collisions."),
        Concept(name="Rotational Dynamics", mastery=0.07,
                description="Torque τ = rF sin θ, moment of inertia, τ = Iα, and rotational kinetic energy "
                            "½Iω² for rolling objects."),
        Concept(name="Simple Harmonic Motion", mastery=0.0,
                description="Mass-spring and pendulum oscillators, ω = √(k/m), period T = 2π√(L/g), and "
                            "energy exchange in oscillation."),
    ],
    edges=[
        Edge(source="One-Dimensional Kinematics", target="Projectile Motion", relationship="prerequisite", strength=0.9),
        Edge(source="Newton's Laws of Motion", target="Friction and Inclined Planes", relationship="prerequisite", strength=0.85),
        Edge(source="Newton's Laws of Motion", target="Uniform Circular Motion", relationship="prerequisite", strength=0.8),
        Edge(source="Conservation of Energy", target="Work-Energy Theorem", relationship="builds_on", strength=0.8),
        Edge(source="Newton's Laws of Motion", target="Momentum and Collisions", relationship="related", strength=0.6),
        Edge(source="Momentum and Collisions", target="Rotational Dynamics", relationship="related", strength=0.5),
        Edge(source="Conservation of Energy", target="Simple Harmonic Motion", relationship="related", strength=0.6),
        Edge(source="Newton's Laws of Motion", target="Rotational Dynamics", relationship="prerequisite", strength=0.7),
    ],
    mastery_events=[
        MasteryEvent(concept="Projectile Motion", delta=0.12, reason="Mastering Physics HW 2: 19/20"),
        MasteryEvent(concept="Friction and Inclined Planes", delta=0.07, reason="Midterm incline problem full credit"),
        MasteryEvent(concept="Conservation of Energy", delta=-0.06, reason="Forgot friction work on a ramp problem"),
        MasteryEvent(concept="Momentum and Collisions", delta=0.08, reason="Tutor session on inelastic collisions"),
    ],
    categories=[
        Category(name="Mastering Physics", weight=0.2),
        Category(name="Labs", weight=0.2),
        Category(name="Exams", weight=0.6),
    ],
    assignments=[
        Assignment(title="Mastering Physics HW 2: Projectile Motion", category="Mastering Physics", type="homework",
                   due_in_days=-48, points_possible=20, points_earned=19),
        Assignment(title="Lab 2: Measuring g with a Picket Fence", category="Labs", type="project",
                   due_in_days=-41, points_possible=20, points_earned=18),
        Assignment(title="Mastering Physics HW 5: Newton's Laws and Friction", category="Mastering Physics", type="homework",
                   due_in_days=-25, points_possible=20, points_earned=17),
        Assignment(title="Midterm Exam 1", category="Exams", type="exam",
                   due_in_days=-15, points_possible=100, points_earned=86, is_midterm=True),
        Assignment(title="Lab 5: Ballistic Pendulum", category="Labs", type="project",
                   due_in_days=9, points_possible=20),
        Assignment(title="Mastering Physics HW 8: Momentum and Collisions", category="Mastering Physics", type="homework",
                   due_in_days=19, points_possible=20),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=50, points_possible=100),
    ],
    notes=[
        Note(
            title="Inclined planes — tilt your axes",
            tags=["newton", "friction", "midterm"],
            concepts=["Friction and Inclined Planes", "Newton's Laws of Motion"],
            body=(
                "**Always tilt the axes** so x is along the incline and y is perpendicular to it.\n\n"
                "Forces on a block on a ramp at angle θ:\n"
                "- Gravity components: **mg sin θ** down the slope, **mg cos θ** into the surface\n"
                "- Normal: N = mg cos θ (if nothing else pushes perpendicular)\n"
                "- Friction opposes motion (or *tendency* of motion)\n\n"
                "**Sliding down with kinetic friction:**\n"
                "ma = mg sin θ − μk mg cos θ -> **a = g(sin θ − μk cos θ)**\n\n"
                "**Example (HW 5 #3):** θ = 30°, μk = 0.20\n"
                "a = 9.8(0.500 − 0.20 × 0.866) = 9.8(0.327) = **3.2 m/s²**\n\n"
                "**Will it slide at all?** It starts sliding when tan θ > μs. "
                "So at θ = 30°, tan θ = 0.577; with μs = 0.6 it stays put.\n\n"
                "Mass cancels in all of these — a heavy and a light box with the same μ slide the same."
            ),
        ),
        Note(
            title="Energy vs momentum — which one when?",
            tags=["energy", "momentum", "review"],
            concepts=["Conservation of Energy", "Momentum and Collisions", "Work-Energy Theorem"],
            body=(
                "## Energy\n"
                "Ki + Ui + W_nc = Kf + Uf\n"
                "- U_grav = mgh, U_spring = ½kx²\n"
                "- W_nc is negative for friction: −μk N d\n"
                "- Use when you care about **speeds and heights/positions**, not time\n\n"
                "## Momentum\n"
                "Σp_before = Σp_after when no external impulse (collisions, explosions)\n"
                "- Elastic: KE also conserved\n"
                "- Perfectly inelastic: objects stick, KE is **lost** -> m₁v₁ = (m₁ + m₂)v_f\n\n"
                "## The ballistic pendulum (Lab 5) uses BOTH, in order\n"
                "1. Collision (bullet embeds): **momentum only** — energy is lost to deformation\n"
                "   v_f = m v / (m + M)\n"
                "2. Swing up: **energy only** — ½(m + M)v_f² = (m + M)g h\n"
                "   v_f = √(2gh)\n\n"
                "My mistake on the practice exam: I used energy conservation across the collision and "
                "got a bullet speed way too low."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="py211-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for CAS PY 211 General Physics 1: calculus-based mechanics from kinematics "
                    "through oscillations, with weekly Mastering Physics homework, labs and three exams.",
            concept_notes=[
                ConceptNote(name="One-Dimensional Kinematics", description="Chapters 2–3, weeks 1–2."),
                ConceptNote(name="Newton's Laws of Motion", description="Chapters 4–5, core of Midterm 1."),
                ConceptNote(name="Conservation of Energy", description="Chapters 7–8 after the midterm."),
                ConceptNote(name="Rotational Dynamics", description="Chapters 10–11, late semester."),
            ],
            extracted_text=(
                "CAS PY 211 General Physics 1\n"
                "Boston University Department of Physics\n\n"
                "Course Description: The first semester of a two-semester introductory physics sequence "
                "for science and engineering students. Topics: kinematics in one and two dimensions, "
                "Newton's laws, friction and circular motion, work and energy, conservation of energy, "
                "linear momentum and collisions, rotational motion and torque, static equilibrium, and "
                "simple harmonic motion. Calculus is used where appropriate.\n\n"
                "Corequisite: CAS MA 123 or equivalent.\n\n"
                "Course components\n"
                "  Lectures (3 per week) with clicker questions\n"
                "  Discussion section (1 per week)\n"
                "  Laboratory (biweekly, 2 hours) — lab reports due at the end of the session\n\n"
                "Grading\n"
                "  Mastering Physics homework  20%\n"
                "  Labs  20%\n"
                "  Midterm exam 1  25%\n"
                "  Final exam  35%\n"
                "A formula sheet is provided on exams. Bring a scientific calculator; no phones.\n\n"
                "Schedule\n"
                "  Wk 1-2  Units, vectors, 1D kinematics\n"
                "  Wk 3  Projectile motion\n"
                "  Wk 4-5  Newton's laws; friction; inclined planes\n"
                "  Wk 6  Circular motion; MIDTERM 1 end of week 6\n"
                "  Wk 7-8  Work, kinetic energy, potential energy, conservation of energy\n"
                "  Wk 9-10  Momentum, impulse, collisions\n"
                "  Wk 11-12  Rotation, torque, angular momentum\n"
                "  Wk 13-14  Oscillations; review"
            ),
        ),
        Document(
            file_name="py211-lecture-projectiles.pdf",
            category="lecture_notes",
            summary="Lecture notes on projectile motion: splitting launch velocity into components, solving "
                    "for time of flight, range and maximum height, with a worked cliff-launch example.",
            concept_notes=[
                ConceptNote(name="Projectile Motion", description="Horizontal and vertical motion are independent."),
                ConceptNote(name="One-Dimensional Kinematics", description="Each axis uses the constant-acceleration equations."),
                ConceptNote(name="Range equation", description="R = v₀² sin 2θ / g, valid only for level ground."),
            ],
            extracted_text=(
                "Lecture 6 — Projectile Motion\n\n"
                "Key idea: once launched, the only force is gravity (ignoring air resistance). The "
                "horizontal and vertical motions are INDEPENDENT and share only the time t.\n\n"
                "Launch at speed v₀ and angle θ above horizontal:\n"
                "  v₀x = v₀ cos θ (constant)\n"
                "  v₀y = v₀ sin θ, and ay = −g = −9.8 m/s²\n\n"
                "Equations\n"
                "  x = v₀x t\n"
                "  y = v₀y t − ½ g t²\n"
                "  vy = v₀y − g t\n\n"
                "Results for level ground (launch and landing at the same height)\n"
                "  Time of flight: T = 2 v₀ sin θ / g\n"
                "  Maximum height: H = v₀² sin²θ / (2g)\n"
                "  Range: R = v₀² sin 2θ / g, maximized at θ = 45°\n"
                "  Complementary angles (30° and 60°) give the same range\n\n"
                "Worked example: A ball is thrown horizontally at 12 m/s from a 20 m cliff.\n"
                "  Vertical: 20 = ½(9.8)t², so t = 2.02 s\n"
                "  Horizontal: x = 12 × 2.02 = 24.2 m from the base\n"
                "  Impact speed: vy = 9.8 × 2.02 = 19.8 m/s; v = √(12² + 19.8²) = 23.2 m/s\n\n"
                "Common mistake: using the range equation when the launch and landing heights differ. "
                "In that case, solve the y equation for t first, then use x = v₀x t.\n\n"
                "Clicker: at the top of the trajectory, vy = 0 but the acceleration is still g downward."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="One-Dimensional Kinematics", front="Constant-acceleration equation without time", back="v² = v₀² + 2aΔx"),
        Flashcard(concept="Projectile Motion", front="Range on level ground", back="R = v₀² sin 2θ / g; maximum at 45°."),
        Flashcard(concept="Friction and Inclined Planes", front="Acceleration of a block sliding down an incline with friction", back="a = g(sin θ − μk cos θ)"),
        Flashcard(concept="Uniform Circular Motion", front="Centripetal acceleration", back="a_c = v²/r, directed toward the centre of the circle."),
        Flashcard(concept="Work-Energy Theorem", front="Work-energy theorem", back="W_net = ΔK = ½mv_f² − ½mv_i²"),
        Flashcard(concept="Momentum and Collisions", front="Impulse", back="J = FΔt = Δp — the change in momentum."),
        Flashcard(concept="Momentum and Collisions", front="Perfectly inelastic collision final velocity", back="v_f = (m₁v₁ + m₂v₂) / (m₁ + m₂); kinetic energy is not conserved."),
        Flashcard(concept="Newton's Laws of Motion", front="Newton's third law pair for a book on a table", back="Earth pulls the book down; the book pulls Earth up. (The normal force is NOT the pair of gravity.)"),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Momentum and Collisions", "Work-Energy Theorem", "Uniform Circular Motion", "Friction and Inclined Planes", "Newton's Laws of Motion"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Kinematics", concepts=["One-Dimensional Kinematics", "Projectile Motion"]),
        Unit(name="Dynamics", concepts=["Newton's Laws of Motion", "Friction and Inclined Planes", "Uniform Circular Motion"]),
        Unit(name="Energy and momentum", concepts=["Work-Energy Theorem", "Conservation of Energy", "Momentum and Collisions"]),
        Unit(name="Rotation and oscillation", concepts=["Rotational Dynamics", "Simple Harmonic Motion"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        overview="Midterm 1 covers chapters 2–6: kinematics, projectiles, Newton's laws, friction and "
                 "circular motion. Expect four multi-part problems plus conceptual multiple choice; a "
                 "formula sheet is provided, so focus on setting up force diagrams and choosing axes.",
        topics=[
            StudyGuideTopic(name="Kinematics and projectiles", importance="Your strongest area; a quick refresher.",
                            concepts=["One-Dimensional Kinematics", "Projectile Motion"]),
            StudyGuideTopic(name="Newton's laws with friction", importance="At least two problems; draw the FBD first every time.",
                            concepts=["Newton's Laws of Motion", "Friction and Inclined Planes"]),
            StudyGuideTopic(name="Circular motion", importance="One problem; identify which force supplies the centripetal force.",
                            concepts=["Uniform Circular Motion"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Projectile Motion", difficulty="medium", days_ago=50, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(question="At the top of a projectile's path, its acceleration is:",
                             options=["9.8 m/s² downward", "Zero", "9.8 m/s² upward", "Horizontal"],
                             correct_answer="9.8 m/s² downward",
                             explanation="Gravity acts throughout; only vy is zero at the peak."),
                QuizQuestion(question="Which launch angle gives the same range as 30° on level ground?",
                             options=["60°", "45°", "15°", "75°"],
                             correct_answer="60°",
                             explanation="sin 2θ is equal for complementary angles."),
                QuizQuestion(question="A ball rolls off a 1.25 m table at 3 m/s. How far from the table does it land?",
                             options=["1.5 m", "3.0 m", "0.75 m", "2.5 m"],
                             correct_answer="1.5 m",
                             explanation="t = √(2 × 1.25 / 9.8) ≈ 0.5 s; x = 3 × 0.5 = 1.5 m."),
                QuizQuestion(question="Ignoring air resistance, the horizontal velocity of a projectile:",
                             options=["Stays constant", "Increases", "Decreases", "Is zero at the top"],
                             correct_answer="Stays constant",
                             explanation="No horizontal force acts."),
            ],
        ),
        QuizAttempt(
            concept="Momentum and Collisions", difficulty="medium", days_ago=5, correct=[0, 2],
            questions=[
                QuizQuestion(question="A 2 kg cart at 3 m/s sticks to a stationary 1 kg cart. Their final speed is:",
                             options=["2 m/s", "3 m/s", "1 m/s", "1.5 m/s"],
                             correct_answer="2 m/s",
                             explanation="(2)(3) = (3)v_f, so v_f = 2 m/s."),
                QuizQuestion(question="In the collision above, the kinetic energy lost is:",
                             options=["3 J", "0 J", "9 J", "6 J"],
                             correct_answer="3 J",
                             explanation="Ki = 9 J, Kf = ½(3)(2²) = 6 J, so 3 J is lost."),
                QuizQuestion(question="Airbags reduce injury mainly by:",
                             options=["Increasing the stopping time so the force is smaller", "Reducing the change in momentum",
                                      "Increasing the passenger's mass", "Making the collision elastic"],
                             correct_answer="Increasing the stopping time so the force is smaller",
                             explanation="Δp is fixed; a longer Δt means a smaller F."),
                QuizQuestion(question="In a perfectly elastic collision, which quantities are conserved?",
                             options=["Both momentum and kinetic energy", "Only momentum", "Only kinetic energy", "Neither"],
                             correct_answer="Both momentum and kinetic energy",
                             explanation="Elastic means no kinetic energy is lost."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="Ballistic pendulum prep",
        topic="Momentum and Collisions",
        mode="socratic",
        summary_bullets=[
            "Split the ballistic pendulum into a collision stage and a swing stage",
            "Used momentum conservation for the collision and energy for the swing",
            "Explained why energy is not conserved through the inelastic collision",
        ],
        messages=[
            ChatMessage(role="user", content="For Lab 5 we fire a ball into a pendulum and measure how high it swings. I tried ½mv² = (m+M)gh to get the launch speed but the TA said that's wrong. Why?"),
            ChatMessage(role="assistant", content="Let's break the event into two stages. Stage one is the ball hitting and sticking in the pendulum, stage two is the pendulum swinging up. During stage one, what kind of collision is it?"),
            ChatMessage(role="user", content="Perfectly inelastic, since they stick together."),
            ChatMessage(role="assistant", content="Right. And what happens to kinetic energy in a perfectly inelastic collision?"),
            ChatMessage(role="user", content="It isn't conserved — some goes into deformation and heat. So I can't use energy across the collision?"),
            ChatMessage(role="assistant", content="Exactly. Use momentum for stage one: m v = (m + M) V. Then use energy for stage two, where only gravity does work: ½(m + M)V² = (m + M)gh, so V = √(2gh). Combine them: v = ((m + M)/m)·√(2gh). Your energy-only version skipped the energy lost in the collision, which is why it gave a launch speed that was too low."),
        ],
    ),
)
