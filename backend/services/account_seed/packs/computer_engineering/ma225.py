"""Computer Engineering seed pack: CAS MA 225 — Multivariate Calculus."""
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
    credits=4,
    nickname="Multivariate",
    color="#7C3AED",
    concepts=[
        Concept(name="Vectors, Lines and Planes", mastery=0.96,
                description="Dot and cross products, projections, the parametric and symmetric forms of a "
                            "line, and the point-normal equation of a plane in space."),
        Concept(name="Partial Derivatives", mastery=0.86,
                description="Differentiating in one variable while the others are held fixed, higher-order "
                            "and mixed partials, Clairaut's theorem, and the multivariable chain rule."),
        Concept(name="Directional Derivatives", mastery=0.78,
                description="The rate of change of f along a unit vector u, computed as the dot product of "
                            "the gradient with u, and why u must be normalised first."),
        Concept(name="The Gradient", mastery=0.71,
                description="The vector of partials: it points in the direction of steepest increase, its "
                            "length is the maximum rate of change, and it is normal to level curves."),
        Concept(name="Multivariate Minimization", mastery=0.62,
                description="Critical points where the gradient vanishes, the second-derivative test with "
                            "the discriminant D, saddle points, and Lagrange multipliers for constraints."),
        Concept(name="Multiple Integration", mastery=0.55,
                description="Double and triple integrals as limits of Riemann sums, Fubini's theorem, and "
                            "choosing an order of integration for a general, non-rectangular region."),
        Concept(name="Cylindrical and Spherical Coordinates", mastery=0.38,
                description="Converting a triple integral into r dr dtheta dz or rho^2 sin(phi) drho dphi "
                            "dtheta, and reading the bounds off a cylinder, cone or sphere."),
        Concept(name="Scalar and Vector Fields", mastery=0.27,
                description="Functions assigning a number or a vector to each point of space, their flow "
                            "pictures, and the divergence and curl operators built from the gradient."),
        Concept(name="Potentials", mastery=0.12,
                description="Conservative vector fields written as the gradient of a scalar potential, path "
                            "independence of their line integrals, and the curl test for conservativeness."),
        Concept(name="Stokes's Theorem", mastery=0.04,
                description="Relating the circulation of a field around a closed curve to the flux of its "
                            "curl through any surface the curve bounds; Green's theorem is the flat case."),
    ],
    edges=[
        Edge(source="Vectors, Lines and Planes", target="Scalar and Vector Fields",
             relationship="prerequisite", strength=0.85),
        Edge(source="Partial Derivatives", target="Directional Derivatives",
             relationship="prerequisite", strength=0.9),
        Edge(source="Directional Derivatives", target="The Gradient",
             relationship="prerequisite", strength=0.9),
        Edge(source="The Gradient", target="Multivariate Minimization",
             relationship="prerequisite", strength=0.85),
        Edge(source="The Gradient", target="Potentials",
             relationship="prerequisite", strength=0.7),
        Edge(source="Multiple Integration", target="Cylindrical and Spherical Coordinates",
             relationship="prerequisite", strength=0.88),
        Edge(source="Scalar and Vector Fields", target="Stokes's Theorem",
             relationship="prerequisite", strength=0.8),
        Edge(source="Potentials", target="Stokes's Theorem",
             relationship="related", strength=0.6),
        Edge(source="Vectors, Lines and Planes", target="Multiple Integration",
             relationship="builds_on", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Partial Derivatives", delta=0.09, reason="HW 3 clean on mixed partials"),
        MasteryEvent(concept="The Gradient", delta=0.11, reason="Tutor session on level curves"),
        MasteryEvent(concept="Cylindrical and Spherical Coordinates", delta=-0.06,
                     reason="Dropped the Jacobian on Quiz 4"),
        MasteryEvent(concept="Multiple Integration", delta=0.05, reason="Fixed the HW 6 bounds"),
    ],
    categories=[
        Category(name="Homework", weight=0.2),
        Category(name="Discussion Quizzes", weight=0.15, drop_lowest=1),
        Category(name="Midterm Exams", weight=0.35),
        Category(name="Final Exam", weight=0.3),
    ],
    assignments=[
        Assignment(title="HW 1: Vectors, Lines and Planes", category="Homework", type="homework",
                   due_in_days=-34, points_possible=25, points_earned=25),
        Assignment(title="HW 3: Partial Derivatives and the Chain Rule", category="Homework",
                   type="homework", due_in_days=-15, points_possible=25, points_earned=23),
        Assignment(title="Quiz 2: Gradients and Directional Derivatives", category="Discussion Quizzes",
                   type="quiz", due_in_days=-6, points_possible=20, points_earned=17),
        Assignment(title="Midterm Exam 1", category="Midterm Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="HW 6: Double Integrals over General Regions", category="Homework",
                   type="homework", due_in_days=20, points_possible=25),
        Assignment(title="Quiz 4: Cylindrical and Spherical Coordinates", category="Discussion Quizzes",
                   type="quiz", due_in_days=32, points_possible=20),
        Assignment(title="Midterm Exam 2", category="Midterm Exams", type="exam",
                   due_in_days=45, points_possible=100),
        Assignment(title="Final Exam", category="Final Exam", type="exam",
                   due_in_days=67, points_possible=150),
    ],
    notes=[
        Note(
            title="Gradient, directional derivative, level curves — one picture",
            tags=["gradient", "midterm1", "ma225"],
            concepts=["The Gradient", "Directional Derivatives"],
            body=(
                "Three things that are actually one thing, which I kept treating as three.\n\n"
                "**The gradient** is just the vector of partials:\n"
                "```\n"
                "grad f = < f_x , f_y >\n"
                "```\n\n"
                "**The directional derivative** along a direction v is the gradient dotted with the "
                "UNIT vector:\n"
                "```\n"
                "D_u f = grad f . u ,   u = v / |v|\n"
                "```\n"
                "Normalising is the step I keep skipping. If v = <3, 4> then u = <3/5, 4/5>. Dotting with "
                "<3, 4> itself gives an answer 5x too big, and that was most of the Quiz 2 damage.\n\n"
                "**Why the gradient is special:** D_u f = |grad f| |u| cos(theta) = |grad f| cos(theta), "
                "since |u| = 1. That is largest when theta = 0 — when u points along grad f. So:\n\n"
                "- steepest increase: direction of grad f, rate |grad f|\n"
                "- steepest decrease: direction of -grad f, rate -|grad f|\n"
                "- no change at all: any u perpendicular to grad f\n\n"
                "**Level curves.** That last bullet is the whole reason grad f is normal to the level "
                "curve f(x, y) = c. Walking along a level curve, f does not change, so D_u f = 0, so u is "
                "perpendicular to grad f. Every contour-map picture in lecture is that one sentence.\n\n"
                "Worked check: f(x, y) = x^2 y + 3y^2 at (1, 2). f_x = 2xy = 4, f_y = x^2 + 6y = 13, so "
                "grad f = <4, 13>, steepest climb is along <4, 13>/sqrt(185), and that direction is the "
                "normal to the level curve through (1, 2)."
            ),
        ),
        Note(
            title="Bounds in polar, cylindrical and spherical (still shaky)",
            tags=["integration", "coordinates", "hw6"],
            concepts=["Cylindrical and Spherical Coordinates", "Multiple Integration"],
            body=(
                "I can do the integral once the bounds are written down. Writing them down is the problem, "
                "and Quiz 4 proved it. Collecting the three templates in one place.\n\n"
                "## The volume elements (memorise these, they are free points)\n"
                "```\n"
                "polar        dA = r dr dtheta\n"
                "cylindrical  dV = r dr dtheta dz\n"
                "spherical    dV = rho^2 sin(phi) drho dphi dtheta\n"
                "```\n"
                "The extra factors are Jacobians, not decoration. I dropped sin(phi) on the quiz and the "
                "answer came out off by a clean factor of 2 — which is exactly what integrating sin(phi) "
                "from 0 to pi gives you, so that error has a signature.\n\n"
                "## Spherical conventions in this class\n"
                "phi is measured DOWN from the positive z-axis, so phi runs 0 to pi; theta runs 0 to 2pi "
                "in the xy-plane.\n"
                "```\n"
                "x = rho sin(phi) cos(theta)\n"
                "y = rho sin(phi) sin(theta)\n"
                "z = rho cos(phi)\n"
                "```\n"
                "The one I get wrong under time pressure is z: it is rho cos(phi), NOT rho sin(phi).\n\n"
                "## Which coordinates for which solid\n"
                "- a cylinder, or anything with a fixed radius and a z-range -> cylindrical\n"
                "- a sphere, a ball, an ice-cream cone, anything with rho bounds -> spherical\n"
                "- the cone z = sqrt(x^2 + y^2) is just phi = pi/4 in spherical. That is a CONSTANT bound, "
                "which is the entire reason to switch.\n\n"
                "HW 6 example: inside x^2 + y^2 = 4, between z = 0 and z = 3. In cylindrical that is "
                "0 <= r <= 2, 0 <= theta <= 2pi, 0 <= z <= 3. Radius 2, not 4 — the equation gives r^2 = 4."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ma225-syllabus-fall.pdf",
            category="syllabus",
            summary="Syllabus for CAS MA 225 Multivariate Calculus: lecture MWF with a required discussion "
                    "section, weekly homework, discussion quizzes, two midterms and a cumulative final.",
            concept_notes=[
                ConceptNote(name="Vectors, Lines and Planes", description="Weeks 1-2, the geometry warm-up."),
                ConceptNote(name="Partial Derivatives",
                            description="Weeks 4-5, through the chain rule and Clairaut's theorem."),
                ConceptNote(name="Multiple Integration", description="Weeks 9-10, after Midterm 1."),
                ConceptNote(name="Stokes's Theorem",
                            description="Week 14, the last topic before the final."),
            ],
            extracted_text=(
                "CAS MA 225 Multivariate Calculus\n"
                "Boston University, Department of Mathematics and Statistics\n"
                "Lecture A1 MWF 10:10-11:00, CAS 224. Students registering for MA 225 A1 must also "
                "register for a discussion section A2-A6.\n\n"
                "Prerequisites: CAS MA 124 or CAS MA 129. This course cannot be taken for credit in "
                "addition to CAS MA 230.\n\n"
                "Course Description: Vectors, lines, planes. Multiple integration, cylindrical and "
                "spherical coordinates. Partial derivatives, directional derivatives, scalar and vector "
                "fields, the gradient, potentials, approximation, multivariate minimization, Stokes's and "
                "related theorems.\n\n"
                "Grading\n"
                "  Written homework (weekly)             20%\n"
                "  Discussion quizzes (lowest dropped)   15%\n"
                "  Midterm Exam 1                        17.5%\n"
                "  Midterm Exam 2                        17.5%\n"
                "  Final Exam                            30%\n\n"
                "Calculators are not permitted on exams. Collaboration on homework is encouraged; the "
                "write-up you hand in must be your own.\n\n"
                "Weekly schedule\n"
                "  1-2   Vectors, dot and cross products, lines and planes in space\n"
                "  3     Vector-valued functions, curves, velocity and acceleration\n"
                "  4-5   Partial derivatives, the chain rule, tangent planes and linear approximation\n"
                "  6     Directional derivatives and the gradient\n"
                "  7     Multivariate minimization: critical points and the second-derivative test\n"
                "  8     MIDTERM EXAM 1 (weeks 1-7); Lagrange multipliers\n"
                "  9-10  Double integrals, general regions, polar coordinates\n"
                "  11    Triple integrals; cylindrical and spherical coordinates\n"
                "  12    MIDTERM EXAM 2; scalar and vector fields, divergence and curl\n"
                "  13    Line integrals, conservative fields and potentials\n"
                "  14    Green's theorem; Stokes's theorem and the divergence theorem\n"
                "  15    Review, then the cumulative final exam\n"
            ),
        ),
        Document(
            file_name="ma225-lecture-gradient-and-tangent-planes.pdf",
            category="lecture_notes",
            summary="Lecture notes covering the gradient, directional derivatives, tangent planes and the "
                    "second-derivative test for classifying critical points of a surface.",
            concept_notes=[
                ConceptNote(name="The Gradient",
                            description="Defined, then shown to be normal to every level curve."),
                ConceptNote(name="Directional Derivatives",
                            description="Derived as the gradient dotted with a unit vector."),
                ConceptNote(name="Multivariate Minimization",
                            description="Critical points and the discriminant test."),
            ],
            extracted_text=(
                "MA 225 Lectures 14-16: The Gradient, Tangent Planes and Optimization\n\n"
                "Definition. For f(x, y) the gradient is grad f = < f_x, f_y >. For f(x, y, z) it is "
                "< f_x, f_y, f_z >. The gradient is a VECTOR field built out of a SCALAR field.\n\n"
                "Directional derivative. For a unit vector u, D_u f = grad f . u. The vector must be "
                "normalised: given a direction v, use u = v/|v| first. Since D_u f = |grad f| cos(theta), "
                "the derivative is maximal when u points along grad f, minimal when it points along "
                "-grad f, and zero when u is perpendicular to grad f.\n\n"
                "Consequence. grad f is normal to the level curve f(x, y) = c, and to the level surface "
                "f(x, y, z) = c. Walking along a level set leaves f unchanged, so the direction of travel "
                "has zero directional derivative and is therefore perpendicular to the gradient.\n\n"
                "Tangent plane. The surface z = f(x, y) has tangent plane at (a, b):\n"
                "  z = f(a, b) + f_x(a, b)(x - a) + f_y(a, b)(y - b)\n"
                "This is the linear approximation, and the same formula estimates f near (a, b).\n\n"
                "Optimization. Interior extrema occur at critical points, where grad f = 0. Classify them "
                "with the discriminant D = f_xx f_yy - (f_xy)^2 evaluated at the critical point:\n"
                "  D > 0 and f_xx > 0   local minimum\n"
                "  D > 0 and f_xx < 0   local maximum\n"
                "  D < 0                saddle point\n"
                "  D = 0                test inconclusive\n\n"
                "Constrained optimization. To extremise f subject to g = k, solve grad f = lambda grad g "
                "together with the constraint. Geometrically the level curves of f and g are tangent at "
                "the optimum, so their normal vectors are parallel.\n"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Directional Derivatives", front="Directional derivative of f along a direction v",
                  back="D_u f = grad f . u where u = v/|v|. Normalise v first — forgetting to is the "
                       "classic factor-of-|v| error."),
        Flashcard(concept="The Gradient", front="In what direction does f increase fastest, and how fast?",
                  back="Along grad f, at rate |grad f|. The fastest decrease is along -grad f."),
        Flashcard(concept="The Gradient", front="Why is the gradient perpendicular to a level curve?",
                  back="Along a level curve f is constant, so D_u f = 0, so grad f . u = 0 — the gradient "
                       "is normal to the direction of travel."),
        Flashcard(concept="Multivariate Minimization", front="Second-derivative test: the discriminant D",
                  back="D = f_xx f_yy - (f_xy)^2. D > 0 with f_xx > 0 is a minimum, D > 0 with f_xx < 0 is "
                       "a maximum, D < 0 is a saddle, D = 0 is inconclusive."),
        Flashcard(concept="Cylindrical and Spherical Coordinates", front="Volume element in cylindrical coordinates",
                  back="dV = r dr dtheta dz. The factor r is the Jacobian, and it is not optional."),
        Flashcard(concept="Cylindrical and Spherical Coordinates", front="Volume element in spherical coordinates",
                  back="dV = rho^2 sin(phi) drho dphi dtheta, with phi measured from the positive z-axis."),
        Flashcard(concept="Cylindrical and Spherical Coordinates", front="Spherical conversion formulas",
                  back="x = rho sin(phi) cos(theta), y = rho sin(phi) sin(theta), z = rho cos(phi). "
                       "The z-component uses the COSINE of phi."),
        Flashcard(concept="Scalar and Vector Fields", front="When is a vector field F conservative?",
                  back="When F = grad f for some scalar potential f. Then line integrals are path "
                       "independent and curl F = 0; on a simply connected domain the converse holds too."),
        Flashcard(concept="Multivariate Minimization", front="Lagrange multipliers",
                  back="To extremise f subject to g = k, solve grad f = lambda grad g alongside g = k."),
        Flashcard(concept="Stokes's Theorem", front="Stokes's theorem",
                  back="The circulation of F around a closed curve C equals the flux of curl F through any "
                       "surface S bounded by C. Green's theorem is the flat, two-dimensional case."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam 1 review", concepts=["Directional Derivatives", "Multivariate Minimization", "The Gradient"],
                exam="Midterm Exam 1", days_ago=2),
        CardSet(name="Weak spots", concepts=["Stokes's Theorem", "Scalar and Vector Fields", "Cylindrical and Spherical Coordinates"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Vectors and derivatives", concepts=["Vectors, Lines and Planes", "Partial Derivatives", "Directional Derivatives", "The Gradient", "Multivariate Minimization"]),
        Unit(name="Integration", concepts=["Multiple Integration", "Cylindrical and Spherical Coordinates"]),
        Unit(name="Vector calculus", concepts=["Scalar and Vector Fields", "Potentials", "Stokes's Theorem"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        overview=(
            "Midterm Exam 1 covers weeks 1-7: the geometry of space, partial derivatives, and everything "
            "built on the gradient up to the second-derivative test. No calculators. The gradient block is "
            "where the points are — roughly half the exam depends on knowing that D_u f = grad f . u with "
            "u normalised, and the last question is reliably an optimization problem."
        ),
        topics=[
            StudyGuideTopic(
                name="Vector geometry in space",
                importance="Two guaranteed opening questions, and every later topic is written in this "
                           "language. The cheapest points on the exam.",
                concepts=["Vectors, Lines and Planes"],
            ),
            StudyGuideTopic(
                name="Partial derivatives and the chain rule",
                importance="Mechanical once practised, but the multivariable chain rule with a tree "
                           "diagram has appeared on both of the last two Midterm 1s.",
                concepts=["Partial Derivatives"],
            ),
            StudyGuideTopic(
                name="The gradient and directional derivatives",
                importance="The core of the exam. Expect to compute a gradient, a directional derivative "
                           "along a non-unit vector, and the direction of steepest ascent.",
                concepts=["The Gradient", "Directional Derivatives"],
            ),
            StudyGuideTopic(
                name="Critical points and optimization",
                importance="The final long-form question. Find where the gradient vanishes, then classify "
                           "with the discriminant; Lagrange multipliers appear only if lecture reached "
                           "them before the exam.",
                concepts=["Multivariate Minimization"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Partial Derivatives", difficulty="easy", days_ago=22,
            questions=[
                QuizQuestion(
                    question="For f(x, y) = x^3 y^2, what is the partial derivative of f with respect to x?",
                    options=["3x^2 y^2", "2x^3 y", "3x^2 y", "x^3 y^2"],
                    correct_answer="3x^2 y^2",
                    explanation="Treat y as a constant. The derivative of x^3 is 3x^2, and the factor y^2 "
                                "rides along unchanged, giving 3x^2 y^2.",
                ),
                QuizQuestion(
                    question="Clairaut's theorem says that when the second partial derivatives are "
                             "continuous near a point, which equality holds there?",
                    options=["f_xy = f_yx", "f_xx = f_yy", "f_xy = 0", "f_x = f_y"],
                    correct_answer="f_xy = f_yx",
                    explanation="Mixed partials taken in either order agree when they are continuous, so "
                                "the order of differentiation does not matter.",
                ),
                QuizQuestion(
                    question="For f(x, y) = sin(xy), what is the partial derivative of f with respect to y?",
                    options=["x cos(xy)", "y cos(xy)", "cos(xy)", "xy cos(xy)"],
                    correct_answer="x cos(xy)",
                    explanation="By the chain rule the derivative of sin(xy) is cos(xy) times the partial "
                                "of xy with respect to y, which is x.",
                ),
            ],
            correct=[0, 1, 2],
        ),
        QuizAttempt(
            concept="The Gradient", difficulty="medium", days_ago=12,
            questions=[
                QuizQuestion(
                    question="For f(x, y) = x^2 y + 3y^2, what is the gradient at the point (1, 2)?",
                    options=["<4, 13>", "<2, 13>", "<4, 7>", "<13, 4>"],
                    correct_answer="<4, 13>",
                    explanation="f_x = 2xy = 2(1)(2) = 4 and f_y = x^2 + 6y = 1 + 12 = 13, so the gradient "
                                "is <4, 13>.",
                ),
                QuizQuestion(
                    question="The directional derivative of f at a point P, along a unit vector u, is "
                             "largest when u points which way?",
                    options=["In the direction of the gradient of f",
                             "Opposite to the gradient of f",
                             "Perpendicular to the gradient of f",
                             "Along the positive x-axis"],
                    correct_answer="In the direction of the gradient of f",
                    explanation="D_u f = |grad f| cos(theta), which is maximal at theta = 0 — that is, "
                                "when u is aligned with the gradient.",
                ),
                QuizQuestion(
                    question="What is the maximum rate of change of f at a point P?",
                    options=["|grad f(P)|", "grad f(P) . u for any unit vector u", "Zero", "f(P)"],
                    correct_answer="|grad f(P)|",
                    explanation="Taking u along the gradient gives D_u f = |grad f| cos(0) = |grad f|, the "
                                "length of the gradient vector.",
                ),
                QuizQuestion(
                    question="At a point where the gradient is nonzero, how is grad f oriented relative to "
                             "the level curve through that point?",
                    options=["Normal (perpendicular) to it", "Tangent to it", "Parallel to it",
                             "It is undefined on a level curve"],
                    correct_answer="Normal (perpendicular) to it",
                    explanation="Moving along a level curve leaves f unchanged, so the directional "
                                "derivative in that direction is zero and the gradient is perpendicular.",
                ),
            ],
            correct=[0, 1, 2],
        ),
        QuizAttempt(
            concept="Cylindrical and Spherical Coordinates", difficulty="hard", days_ago=0, state="open",
            questions=[
                QuizQuestion(
                    question="In spherical coordinates, what is the volume element dV?",
                    options=["rho^2 sin(phi) drho dphi dtheta", "rho sin(phi) drho dphi dtheta",
                             "rho^2 drho dphi dtheta", "r dr dtheta dz"],
                    correct_answer="rho^2 sin(phi) drho dphi dtheta",
                    explanation="The Jacobian of the spherical transformation is rho^2 sin(phi); dropping "
                                "the sin(phi) is the most common error on this question.",
                ),
                QuizQuestion(
                    question="In cylindrical coordinates, what is the volume element dV?",
                    options=["r dr dtheta dz", "dr dtheta dz", "r^2 dr dtheta dz",
                             "rho^2 sin(phi) drho dphi dtheta"],
                    correct_answer="r dr dtheta dz",
                    explanation="Cylindrical coordinates are polar coordinates in the xy-plane with z left "
                                "alone, so the polar factor r carries straight over.",
                ),
                QuizQuestion(
                    question="With phi measured from the positive z-axis, which spherical conversion is "
                             "correct?",
                    options=["z = rho cos(phi)", "z = rho sin(phi)", "z = rho sin(phi) cos(theta)",
                             "z = rho cos(theta)"],
                    correct_answer="z = rho cos(phi)",
                    explanation="Because phi is the angle down from the z-axis, the z-component is the "
                                "adjacent side, rho cos(phi). The sine of phi gives the distance to the "
                                "z-axis instead.",
                ),
                QuizQuestion(
                    question="Which cylindrical description matches the solid inside x^2 + y^2 = 4 between "
                             "z = 0 and z = 3?",
                    options=["0 <= r <= 2, 0 <= theta <= 2pi, 0 <= z <= 3",
                             "0 <= r <= 4, 0 <= theta <= 2pi, 0 <= z <= 3",
                             "0 <= r <= 2, 0 <= theta <= pi, 0 <= z <= 3",
                             "0 <= rho <= 2, 0 <= phi <= pi, 0 <= theta <= 2pi"],
                    correct_answer="0 <= r <= 2, 0 <= theta <= 2pi, 0 <= z <= 3",
                    explanation="x^2 + y^2 = 4 means r^2 = 4, so the radius is 2, not 4; a full cylinder "
                                "also needs theta to sweep all the way to 2pi.",
                ),
            ],
            correct=[1],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Why the gradient is perpendicular to level curves",
        topic="The Gradient",
        mode="socratic",
        summary_bullets=[
            "Derived D_u f = |grad f| cos(theta) and read all three special directions off it.",
            "Connected a zero directional derivative along a level curve to perpendicularity.",
            "Caught the habit of dotting with a non-unit vector, which cost points on Quiz 2.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I can compute gradients fine but I don't get why the gradient is always perpendicular to "
                "the level curve. It feels like a fact I'm supposed to memorize."
            )),
            ChatMessage(role="assistant", content=(
                "Then let's not memorize it. Start from the directional derivative: D_u f = grad f . u, "
                "with u a unit vector. Write that dot product using the angle theta between grad f and u. "
                "What do you get?"
            )),
            ChatMessage(role="user", content=(
                "D_u f = |grad f| |u| cos(theta), and |u| = 1, so it's just |grad f| cos(theta)."
            )),
            ChatMessage(role="assistant", content=(
                "Good — and notice everything now hinges on theta, because |grad f| is fixed once you fix "
                "the point. Now: a level curve is where f stays constant. If you walk along one, what is "
                "the rate of change of f in that direction?"
            )),
            ChatMessage(role="user", content=(
                "Zero, because f isn't changing. So |grad f| cos(theta) = 0, and since |grad f| isn't "
                "zero, cos(theta) has to be zero, so theta is 90 degrees."
            )),
            ChatMessage(role="assistant", content=(
                "That is the whole proof, and you just did it. The gradient is perpendicular to the level "
                "curve because the level curve is exactly the direction in which f does not change. The "
                "same formula hands you the other two cases free: theta = 0 is steepest ascent at rate "
                "|grad f|, theta = 180 degrees is steepest descent."
            )),
            ChatMessage(role="user", content=(
                "That also explains my Quiz 2 mistake — I dotted with <3, 4> instead of <3/5, 4/5>, so my "
                "answer came out 5 times too big."
            )),
            ChatMessage(role="assistant", content=(
                "Exactly, and now you know why normalising is not a formality: the cos(theta) reading of "
                "the dot product only holds when |u| = 1. Here is a cheap check — if a directional "
                "derivative ever comes out larger than |grad f|, you forgot to normalise."
            )),
        ],
    ),
)
