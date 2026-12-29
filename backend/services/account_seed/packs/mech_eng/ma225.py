"""Mechanical Engineering seed pack: CAS MA 225 — Multivariate Calculus."""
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
# CAS MA 225 — Multivariate Calculus
# ---------------------------------------------------------------------------

MA225 = Course(
    code="CAS MA 225",
    name="Multivariate Calculus",
    department="Mathematics & Statistics",
    nickname="Calc III",
    color="#7C3AED",
    concepts=[
        Concept(name="Dot and Cross Products", mastery=0.96,
                description="u·v = |u||v|cos θ for angles and projections; u×v perpendicular to both, with "
                            "|u×v| equal to the parallelogram area."),
        Concept(name="Lines and Planes in Space", mastery=0.76,
                description="Vector and parametric equations of lines, the plane a(x−x₀)+b(y−y₀)+c(z−z₀)=0 "
                            "from a normal vector, and distances between them."),
        Concept(name="Partial Derivatives", mastery=0.68,
                description="Differentiating with respect to one variable holding the others fixed; "
                            "higher-order partials and Clairaut's theorem."),
        Concept(name="Gradient and Directional Derivatives", mastery=0.57,
                description="∇f = ⟨fx, fy, fz⟩ points in the direction of steepest ascent; D_u f = ∇f · u for "
                            "a unit vector u."),
        Concept(name="Multivariable Chain Rule", mastery=0.45,
                description="dz/dt = fx dx/dt + fy dy/dt and tree diagrams for composite functions of "
                            "several variables."),
        Concept(name="Double Integrals", mastery=0.38,
                description="Iterated integrals over rectangles and general regions, choosing the order of "
                            "integration, and Fubini's theorem."),
        Concept(name="Lagrange Multipliers", mastery=0.27,
                description="Optimising f subject to g = k by solving ∇f = λ∇g together with the "
                            "constraint."),
        Concept(name="Double Integrals in Polar Coordinates", mastery=0.12,
                description="Converting with x = r cos θ, y = r sin θ and dA = r dr dθ for circular and "
                            "annular regions."),
        Concept(name="Triple Integrals", mastery=0.04,
                description="Integrating over solid regions in rectangular, cylindrical and spherical "
                            "coordinates (dV = ρ² sin φ dρ dφ dθ)."),
        Concept(name="Line Integrals and Green's Theorem", mastery=0.0,
                description="Work as ∫C F·dr, conservative fields and path independence, and Green's theorem "
                            "relating a circulation to a double integral."),
    ],
    edges=[
        Edge(source="Dot and Cross Products", target="Lines and Planes in Space", relationship="prerequisite", strength=0.85),
        Edge(source="Partial Derivatives", target="Gradient and Directional Derivatives", relationship="prerequisite", strength=0.9),
        Edge(source="Partial Derivatives", target="Multivariable Chain Rule", relationship="prerequisite", strength=0.85),
        Edge(source="Gradient and Directional Derivatives", target="Lagrange Multipliers", relationship="prerequisite", strength=0.85),
        Edge(source="Dot and Cross Products", target="Gradient and Directional Derivatives", relationship="related", strength=0.55),
        Edge(source="Double Integrals", target="Double Integrals in Polar Coordinates", relationship="prerequisite", strength=0.8),
        Edge(source="Triple Integrals", target="Double Integrals", relationship="builds_on", strength=0.8),
        Edge(source="Line Integrals and Green's Theorem", target="Double Integrals", relationship="builds_on", strength=0.65),
    ],
    mastery_events=[
        MasteryEvent(concept="Dot and Cross Products", delta=0.1, reason="WeBWorK 1 completed 20/20"),
        MasteryEvent(concept="Multivariable Chain Rule", delta=-0.07, reason="Quiz 2: missed a branch of the tree"),
        MasteryEvent(concept="Lagrange Multipliers", delta=0.09, reason="Tutor session on the box problem"),
        MasteryEvent(concept="Gradient and Directional Derivatives", delta=0.06, reason="Flashcard review"),
    ],
    categories=[
        Category(name="WeBWorK Homework", weight=0.2),
        Category(name="Quizzes", weight=0.15),
        Category(name="Exams", weight=0.65),
    ],
    assignments=[
        Assignment(title="WeBWorK 1: Vectors, Dot and Cross Products", category="WeBWorK Homework", type="homework",
                   due_in_days=-54, points_possible=20, points_earned=20),
        Assignment(title="WeBWorK 3: Partial Derivatives and Tangent Planes", category="WeBWorK Homework", type="homework",
                   due_in_days=-35, points_possible=20, points_earned=18),
        Assignment(title="Quiz 2: Chain Rule and Gradient", category="Quizzes", type="quiz",
                   due_in_days=-28, points_possible=10, points_earned=7),
        Assignment(title="WeBWorK 5: Lagrange Multipliers", category="WeBWorK Homework", type="homework",
                   due_in_days=-7, points_possible=20, points_earned=14),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="WeBWorK 8: Triple Integrals", category="WeBWorK Homework", type="homework",
                   due_in_days=26, points_possible=20),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=51, points_possible=100),
    ],
    notes=[
        Note(
            title="Gradient, directional derivative, tangent plane",
            tags=["gradient", "midterm"],
            concepts=["Gradient and Directional Derivatives", "Partial Derivatives", "Lines and Planes in Space"],
            body=(
                "**Gradient:** ∇f(x, y) = ⟨fx, fy⟩\n\n"
                "**Directional derivative** in direction of unit vector **u**: D_u f = ∇f · u\n"
                "- Must normalise u first! (lost a point on WeBWorK for using ⟨3, 4⟩ instead of ⟨3/5, 4/5⟩)\n"
                "- Max value of D_u f is |∇f|, in the direction of ∇f\n"
                "- D_u f = 0 when u is perpendicular to ∇f -> that's along the level curve\n\n"
                "**Example:** f = x²y + 3y at (1, 2)\n"
                "fx = 2xy = 4, fy = x² + 3 = 4 -> ∇f = ⟨4, 4⟩\n"
                "u = ⟨3/5, 4/5⟩ -> D_u f = 12/5 + 16/5 = **28/5**\n"
                "Steepest ascent rate = |⟨4, 4⟩| = **4√2**\n\n"
                "**Tangent plane** to z = f(x, y) at (a, b):\n"
                "z − f(a, b) = fx(a, b)(x − a) + fy(a, b)(y − b)\n\n"
                "For a level surface F(x, y, z) = k, ∇F is the **normal vector** to the tangent plane — "
                "this is the connection to the plane equations from week 2."
            ),
        ),
        Note(
            title="Lagrange multipliers — step by step",
            tags=["optimization", "lagrange"],
            concepts=["Lagrange Multipliers", "Gradient and Directional Derivatives"],
            body=(
                "**Goal:** max/min f(x, y) subject to g(x, y) = k.\n\n"
                "**Idea:** at the optimum, the level curve of f is tangent to the constraint curve, so "
                "their gradients are parallel: **∇f = λ∇g**.\n\n"
                "**Steps**\n"
                "1. Write fx = λgx, fy = λgy, and g = k (3 equations, 3 unknowns x, y, λ)\n"
                "2. Eliminate λ — usually divide the first two equations\n"
                "3. Substitute into the constraint\n"
                "4. Evaluate f at **every** candidate point; biggest = max, smallest = min\n\n"
                "**Example:** maximise f = xy on x + y = 10\n"
                "y = λ, x = λ -> x = y -> 2x = 10 -> (5, 5), f = 25 ✔\n\n"
                "Where I go wrong: dividing by a variable that could be zero and losing solutions. "
                "Check the x = 0 or y = 0 cases separately.\n\n"
                "Interpretation of λ: rate of change of the optimal value as k changes (shadow price)."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ma225-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for CAS MA 225 Multivariate Calculus: vectors, partial derivatives, optimization, "
                    "multiple integrals and vector calculus, graded by WeBWorK, quizzes, a midterm and a final.",
            concept_notes=[
                ConceptNote(name="Dot and Cross Products", description="Chapter 12, first two weeks."),
                ConceptNote(name="Lagrange Multipliers", description="End of Chapter 14, right before the midterm."),
                ConceptNote(name="Double Integrals", description="Chapter 15, included on the midterm."),
                ConceptNote(name="Line Integrals and Green's Theorem", description="Chapter 16, final weeks."),
            ],
            extracted_text=(
                "CAS MA 225 Multivariate Calculus\n"
                "Department of Mathematics & Statistics, Boston University\n\n"
                "Course Description: Vectors, lines, planes, and surfaces in three-dimensional space. "
                "Functions of several variables: partial derivatives, gradients and directional "
                "derivatives, the chain rule, tangent planes, and optimization including Lagrange "
                "multipliers. Double and triple integrals in rectangular, polar, cylindrical and spherical "
                "coordinates. Introduction to vector calculus: vector fields, line integrals and Green's "
                "theorem.\n\n"
                "Prerequisite: CAS MA 124 or equivalent.\n"
                "Text: Stewart, Calculus: Early Transcendentals, Chapters 12-16.\n\n"
                "Grading\n"
                "  WeBWorK homework  20% (lowest two dropped)\n"
                "  Discussion quizzes  15%\n"
                "  Midterm exam  30%\n"
                "  Final exam (cumulative)  35%\n\n"
                "WeBWorK sets close Thursdays at 11:59 pm. Each problem allows unlimited attempts. "
                "Discussion quizzes are 15 minutes at the start of section on weeks with no exam.\n\n"
                "Tentative schedule\n"
                "  Weeks 1-2  12.1-12.6 Vectors, dot and cross product, lines and planes\n"
                "  Weeks 3-4  14.1-14.4 Functions of several variables, partial derivatives, tangent planes\n"
                "  Weeks 5-6  14.5-14.8 Chain rule, gradient, extrema, Lagrange multipliers\n"
                "  Week 7  15.1-15.3 Double integrals\n"
                "  Week 8  15.4 Polar coordinates; MIDTERM (through 15.4)\n"
                "  Weeks 10-11  15.6-15.8 Triple integrals\n"
                "  Weeks 12-14  16.1-16.4 Vector fields, line integrals, Green's theorem"
            ),
        ),
        Document(
            file_name="ma225-lecture-15-4-polar.pdf",
            category="lecture_notes",
            summary="Lecture notes on double integrals in polar coordinates: the r dr dθ area element, "
                    "describing circular regions, and two worked examples including a volume under a paraboloid.",
            concept_notes=[
                ConceptNote(name="Double Integrals in Polar Coordinates", description="dA = r dr dθ and polar regions."),
                ConceptNote(name="Double Integrals", description="Iterated integrals as the starting point."),
                ConceptNote(name="Jacobian factor r", description="Why the extra r appears in the area element."),
            ],
            extracted_text=(
                "15.4 Double Integrals in Polar Coordinates\n\n"
                "Motivation: regions bounded by circles are awkward in x and y. The disk x² + y² ≤ 4 needs "
                "−√(4 − x²) ≤ y ≤ √(4 − x²), but in polar coordinates it is simply 0 ≤ r ≤ 2, 0 ≤ θ ≤ 2π.\n\n"
                "Conversion: x = r cos θ, y = r sin θ, x² + y² = r²\n"
                "Area element: dA = r dr dθ (do NOT forget the r)\n\n"
                "Why the r? A small polar rectangle has radial side Δr and arc side r Δθ, so its area is "
                "approximately r Δr Δθ. Equivalently, the Jacobian of (r, θ) -> (x, y) is r.\n\n"
                "Example 1: ∬_R (3x + 4y²) dA, R = upper half annulus 1 ≤ r ≤ 2, 0 ≤ θ ≤ π\n"
                "  = ∫₀^π ∫₁² (3r cos θ + 4r² sin²θ) r dr dθ = 15π/2\n\n"
                "Example 2: Volume under z = 1 − x² − y² above the xy-plane\n"
                "  The paraboloid meets z = 0 on the unit circle, so 0 ≤ r ≤ 1.\n"
                "  V = ∫₀^{2π} ∫₀¹ (1 − r²) r dr dθ = 2π [r²/2 − r⁴/4]₀¹ = 2π(1/4) = π/2\n\n"
                "Regions between curves: for r = 1 + cos θ (cardioid), the area is "
                "∫₀^{2π} ∫₀^{1+cos θ} r dr dθ = 3π/2.\n\n"
                "Exam tip: decide whether the region or the integrand is circular. Either one is a good "
                "reason to switch to polar."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Dot and Cross Products", front="Angle between vectors u and v", back="cos θ = (u·v) / (|u||v|)"),
        Flashcard(concept="Lines and Planes in Space", front="Normal vector to the plane 2x − y + 3z = 7", back="⟨2, −1, 3⟩"),
        Flashcard(concept="Gradient and Directional Derivatives", front="Directional derivative D_u f", back="∇f · u, where u is a UNIT vector."),
        Flashcard(concept="Gradient and Directional Derivatives", front="Direction and rate of steepest ascent", back="Direction of ∇f; rate equals |∇f|."),
        Flashcard(concept="Lagrange Multipliers", front="Lagrange multiplier condition", back="∇f = λ∇g together with the constraint g(x, y) = k."),
        Flashcard(concept="Double Integrals in Polar Coordinates", front="Polar area element", back="dA = r dr dθ"),
        Flashcard(concept="Partial Derivatives", front="Second derivative test discriminant", back="D = fxx fyy − (fxy)². D > 0 and fxx > 0 -> local min; D > 0 and fxx < 0 -> local max; D < 0 -> saddle."),
        Flashcard(concept="Triple Integrals", front="Spherical volume element", back="dV = ρ² sin φ dρ dφ dθ"),
    ],
    card_sets=[
        CardSet(name="Midterm Exam review", concepts=["Dot and Cross Products", "Double Integrals in Polar Coordinates", "Lagrange Multipliers", "Gradient and Directional Derivatives", "Partial Derivatives"],
                exam="Midterm Exam", days_ago=2),
    ],
    units=[
        Unit(name="Vectors and geometry", concepts=["Dot and Cross Products", "Lines and Planes in Space"]),
        Unit(name="Differential calculus", concepts=["Partial Derivatives", "Gradient and Directional Derivatives", "Multivariable Chain Rule", "Lagrange Multipliers"]),
        Unit(name="Integration", concepts=["Double Integrals", "Double Integrals in Polar Coordinates", "Triple Integrals", "Line Integrals and Green's Theorem"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        overview="The midterm covers Stewart 12.1–15.4: vectors and planes, partial derivatives through "
                 "Lagrange multipliers, and double integrals including polar. The second half is where "
                 "your quiz and WeBWorK scores dipped, so weight your review toward optimisation and "
                 "integration.",
        topics=[
            StudyGuideTopic(name="Vectors, lines and planes", importance="Reliable early points — a quick review is enough.",
                            concepts=["Dot and Cross Products", "Lines and Planes in Space"]),
            StudyGuideTopic(name="Derivatives of several variables", importance="Chain rule tree diagrams and gradients.",
                            concepts=["Partial Derivatives", "Multivariable Chain Rule", "Gradient and Directional Derivatives"]),
            StudyGuideTopic(name="Constrained optimisation", importance="Always one full Lagrange problem; practise the algebra.",
                            concepts=["Lagrange Multipliers"]),
            StudyGuideTopic(name="Double integrals", importance="Setting up bounds and switching to polar — highest priority.",
                            concepts=["Double Integrals", "Double Integrals in Polar Coordinates"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Gradient and Directional Derivatives", difficulty="medium", days_ago=36, correct=[0, 1, 3],
            questions=[
                QuizQuestion(question="For f(x, y) = x²y, ∇f at (1, 3) is:",
                             options=["⟨6, 1⟩", "⟨2, 1⟩", "⟨6, 3⟩", "⟨3, 1⟩"],
                             correct_answer="⟨6, 1⟩",
                             explanation="fx = 2xy = 6, fy = x² = 1."),
                QuizQuestion(question="The maximum rate of change of f at a point equals:",
                             options=["|∇f|", "fx + fy", "∇f · ∇f", "The largest partial derivative"],
                             correct_answer="|∇f|",
                             explanation="D_u f = |∇f| cos θ is largest when u points along ∇f."),
                QuizQuestion(question="Before computing D_u f in the direction ⟨1, 1⟩ you must:",
                             options=["Normalise it to ⟨1/√2, 1/√2⟩", "Square each component", "Take its cross product with ∇f", "Nothing"],
                             correct_answer="Normalise it to ⟨1/√2, 1/√2⟩",
                             explanation="The formula requires a unit vector."),
                QuizQuestion(question="The gradient of f is always ______ to the level curves of f.",
                             options=["Perpendicular", "Parallel", "Tangent", "Unrelated"],
                             correct_answer="Perpendicular",
                             explanation="Along a level curve f doesn't change, so ∇f · u = 0."),
            ],
        ),
        QuizAttempt(
            concept="Double Integrals in Polar Coordinates", difficulty="hard", days_ago=2, correct=[1],
            questions=[
                QuizQuestion(question="∬_D (x² + y²) dA over the disk of radius 2 equals:",
                             options=["8π", "4π", "16π", "2π"],
                             correct_answer="8π",
                             explanation="∫₀^{2π}∫₀² r²·r dr dθ = 2π · 4 = 8π."),
                QuizQuestion(question="In polar coordinates dA equals:",
                             options=["r dr dθ", "dr dθ", "r² dr dθ", "r sin θ dr dθ"],
                             correct_answer="r dr dθ",
                             explanation="The Jacobian of the polar transformation is r."),
                QuizQuestion(question="The region in the first quadrant between circles of radius 1 and 3 is:",
                             options=["1 ≤ r ≤ 3, 0 ≤ θ ≤ π/2", "0 ≤ r ≤ 3, 0 ≤ θ ≤ π/2", "1 ≤ r ≤ 3, 0 ≤ θ ≤ π", "1 ≤ r ≤ 9, 0 ≤ θ ≤ π/2"],
                             correct_answer="1 ≤ r ≤ 3, 0 ≤ θ ≤ π/2",
                             explanation="An annular sector: r between the radii, θ over the first quadrant."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Lagrange multipliers: the open box",
        topic="Lagrange Multipliers",
        mode="expository",
        summary_bullets=[
            "Set up f, g and ∇f = λ∇g for an open-top box with fixed surface area",
            "Eliminated λ by dividing equations to find x = y = 2z",
            "Checked the answer makes physical sense",
        ],
        messages=[
            ChatMessage(role="user", content="WeBWorK 5 #4: open-top box, surface area 12 m², maximise volume. I set ∇V = λ∇S but the algebra gets messy. Can you walk me through it?"),
            ChatMessage(role="assistant", content="Sure. V = xyz and the constraint is S = xy + 2xz + 2yz = 12; there's only one xy term because the top is open. The gradient equations are: yz = λ(y + 2z), xz = λ(x + 2z), and xy = λ(2x + 2y)."),
            ChatMessage(role="user", content="That's where I get stuck — three equations with λ in all of them."),
            ChatMessage(role="assistant", content="The trick is to multiply each equation so the left sides match: multiply the first by x, the second by y, the third by z. Every left side becomes xyz, so the right sides must be equal too: λ(xy + 2xz) = λ(xy + 2yz) = λ(2xz + 2yz). λ can't be 0, because then the volume would be zero, so you can cancel it."),
            ChatMessage(role="user", content="So xy + 2xz = xy + 2yz gives x = y, and xy + 2yz = 2xz + 2yz gives xy = 2xz, so y = 2z."),
            ChatMessage(role="assistant", content="Exactly — x = y = 2z. Substitute into the constraint: 4z² + 4z² + 4z² = 12, so z = 1, and x = y = 2. Maximum volume is 4 m³. Sanity check: an open box should be twice as wide as it is tall, since the missing lid lets it grow sideways. That pattern of multiplying to match the left sides works on most symmetric Lagrange problems."),
        ],
    ),
)
