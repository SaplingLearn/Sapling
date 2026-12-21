"""Computer Science seed pack: CAS CS 131 — Combinatoric Structures (discrete math)."""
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
# CAS CS 131 — Combinatoric Structures (discrete math)
# ---------------------------------------------------------------------------

CS131 = Course(
    code="CAS CS 131",
    name="Combinatoric Structures",
    department="Computer Science",
    nickname="CS 131 Discrete",
    color="#F59E0B",
    concepts=[
        Concept(name="Propositional Logic", mastery=0.96,
                description="Connectives, truth tables, implication and its contrapositive, logical equivalence, De Morgan's laws."),
        Concept(name="Sets and Set Operations", mastery=0.77,
                description="Union, intersection, difference, complement, power sets, Cartesian products and set-builder notation."),
        Concept(name="Predicate Logic and Quantifiers", mastery=0.6,
                description="Universal and existential quantifiers, nested quantifiers, and negating quantified statements."),
        Concept(name="Functions and Relations", mastery=0.48,
                description="Injective, surjective and bijective functions; relations that are reflexive, symmetric, transitive; equivalence relations."),
        Concept(name="Proof Techniques", mastery=0.42,
                description="Direct proof, proof by contrapositive, and proof by contradiction (e.g. the irrationality of sqrt(2))."),
        Concept(name="Mathematical Induction", mastery=0.29,
                description="Proving P(n) for all n >= n0 with a base case and an inductive step P(k) -> P(k+1); strong induction."),
        Concept(name="Counting Principles", mastery=0.36,
                description="The product rule, sum rule, and inclusion-exclusion |A u B| = |A| + |B| - |A n B|."),
        Concept(name="Permutations and Combinations", mastery=0.15,
                description="P(n, r) = n!/(n-r)! ordered selections; C(n, r) = n!/(r!(n-r)!) unordered; binomial coefficients."),
        Concept(name="Pigeonhole Principle", mastery=0.07,
                description="If n+1 objects go into n boxes, some box holds at least two; generalized form ceil(N/k)."),
        Concept(name="Discrete Probability", mastery=0.0,
                description="Sample spaces, events, P(E) = |E|/|S| for equally likely outcomes, and conditional probability."),
    ],
    edges=[
        Edge(source="Propositional Logic", target="Predicate Logic and Quantifiers", relationship="prerequisite", strength=0.9),
        Edge(source="Predicate Logic and Quantifiers", target="Proof Techniques", relationship="prerequisite", strength=0.7),
        Edge(source="Proof Techniques", target="Mathematical Induction", relationship="prerequisite", strength=0.8),
        Edge(source="Sets and Set Operations", target="Functions and Relations", relationship="prerequisite", strength=0.75),
        Edge(source="Counting Principles", target="Permutations and Combinations", relationship="builds_on", strength=0.85),
        Edge(source="Counting Principles", target="Pigeonhole Principle", relationship="related", strength=0.5),
        Edge(source="Permutations and Combinations", target="Discrete Probability", relationship="prerequisite", strength=0.8),
        Edge(source="Sets and Set Operations", target="Counting Principles", relationship="prerequisite", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Mathematical Induction", delta=-0.1, reason="Inductive step on HW3 used P(k+1) to prove P(k+1)"),
        MasteryEvent(concept="Proof Techniques", delta=0.07, reason="Office hours on proof by contradiction"),
        MasteryEvent(concept="Propositional Logic", delta=0.12, reason="Perfect score on truth-table section of quiz"),
        MasteryEvent(concept="Permutations and Combinations", delta=0.05, reason="Started counting practice set"),
    ],
    categories=[
        Category(name="Homework", weight=0.35, drop_lowest=1),
        Category(name="Quizzes", weight=0.1),
        Category(name="Exams", weight=0.55),
    ],
    assignments=[
        Assignment(title="HW1: Propositional Logic and Truth Tables", category="Homework", type="homework",
                   due_in_days=-49, points_possible=40, points_earned=37),
        Assignment(title="HW2: Quantifiers and Set Identities", category="Homework", type="homework",
                   due_in_days=-37, points_possible=40, points_earned=33),
        Assignment(title="Quiz 1: Logic and Sets", category="Quizzes", type="quiz",
                   due_in_days=-32, points_possible=20, points_earned=17),
        Assignment(title="HW3: Direct Proof and Contradiction", category="Homework", type="homework",
                   due_in_days=-23, points_possible=40, points_earned=27),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-9, points_possible=100, points_earned=71, is_midterm=True),
        Assignment(title="HW5: Induction and Strong Induction", category="Homework", type="homework",
                   due_in_days=9, points_possible=40),
        Assignment(title="HW6: Counting and the Pigeonhole Principle", category="Homework", type="homework",
                   due_in_days=26, points_possible=40),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=48, points_possible=150),
    ],
    notes=[
        Note(
            title="Induction proof template",
            tags=["induction", "proofs"],
            concepts=["Mathematical Induction", "Proof Techniques"],
            body=_t("""
                ## Structure (write ALL of these, graders look for each)

                **Claim:** For all integers n >= 1, P(n): 1 + 2 + ... + n = n(n+1)/2.

                **Base case (n = 1):** LHS = 1, RHS = 1(2)/2 = 1. True.

                **Inductive hypothesis:** Assume P(k) holds for some arbitrary k >= 1, i.e. 1 + ... + k = k(k+1)/2.

                **Inductive step:** Show P(k+1).
                1 + ... + k + (k+1) = k(k+1)/2 + (k+1)   *(by IH)*
                = (k+1)(k/2 + 1) = (k+1)(k+2)/2. That's P(k+1).

                **Conclusion:** By induction, P(n) holds for all n >= 1.

                ### Mistakes I made on HW3
                - Started from P(k+1) and worked "backwards" until I got something true. That's circular! Start from the LHS of P(k+1) and *use* the IH.
                - Forgot to say where I used the IH. Label it.

                Strong induction: assume P(1)...P(k) all hold. Needed for things like "every n >= 2 is a product of primes."
            """),
        ),
        Note(
            title="Permutations vs combinations — when to use which",
            tags=["counting"],
            concepts=["Permutations and Combinations", "Counting Principles"],
            body=_t("""
                Ask: **does order matter?**

                - Yes -> permutation. P(n, r) = n! / (n - r)!
                  - e.g. picking a president, VP and treasurer from 10 people: P(10, 3) = 720.
                - No -> combination. C(n, r) = n! / (r! (n - r)!)
                  - e.g. picking a 3-person committee from 10: C(10, 3) = 120.
                  - 720 / 3! = 120, because each committee can be ordered 3! ways.

                **Product rule:** if a task is a sequence of steps with m and n ways, total = m * n. (License plates: 26^3 * 10^3.)

                **Sum rule:** if a task is done one way OR another (disjoint), add.

                **Inclusion-exclusion:** |A u B| = |A| + |B| - |A n B|. Example: bit strings of length 8 that start with 1 OR end with 00: 2^7 + 2^6 - 2^5 = 160.

                Still unsure about "at least one" problems. Prof says use the complement: total minus "none." Need more practice before HW6.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="cs131-syllabus.pdf",
            category="syllabus",
            summary="CS 131 syllabus: discrete mathematics for computer science — logic, sets, functions, proof techniques, induction, counting and discrete probability — with weekly homework, in-class quizzes, a midterm and a final.",
            concept_notes=[
                ConceptNote(name="Grading", description="Homework 35% (lowest dropped), quizzes 10%, exams 55%."),
                ConceptNote(name="Homework format", description="Written solutions typeset in LaTeX or neatly handwritten and scanned to Gradescope."),
                ConceptNote(name="Textbook", description="Rosen, Discrete Mathematics and Its Applications."),
            ],
            extracted_text=_t("""
                CAS CS 131: Combinatoric Structures
                Boston University

                Course Description
                An introduction to the mathematical structures and reasoning used throughout computer science. Topics include propositional and predicate logic, sets, functions and relations, methods of proof, mathematical induction, recursion, counting, and discrete probability.

                Textbook
                Kenneth Rosen, Discrete Mathematics and Its Applications, 8th edition.

                Grading
                Homework (35%): weekly written problem sets, due Fridays on Gradescope. Your lowest homework score is dropped.
                Quizzes (10%): short in-class quizzes in discussion section.
                Midterm Exam (20%) and Final Exam (35%).

                Schedule
                Weeks 1-2: Propositional logic, truth tables, logical equivalence (Rosen 1.1-1.3)
                Weeks 3-4: Predicates and quantifiers; sets and set operations (1.4-1.5, 2.1-2.2)
                Weeks 5-6: Proof techniques: direct, contrapositive, contradiction (1.7-1.8)
                Week 7: Midterm exam
                Weeks 8-9: Mathematical and strong induction (5.1-5.2)
                Weeks 10-11: Counting, permutations, combinations, pigeonhole (6.1-6.4)
                Weeks 12-13: Discrete probability (7.1-7.2)

                Homework Policy
                You may discuss problems with classmates, but you must write up your own solutions and list your collaborators. A proof that states the correct conclusion without justification earns little credit.
            """),
        ),
        Document(
            file_name="cs131-lecture11-induction.pdf",
            category="lecture_notes",
            summary="Lecture notes introducing the principle of mathematical induction, with worked proofs for a summation formula and a divisibility claim, plus an introduction to strong induction.",
            concept_notes=[
                ConceptNote(name="Principle of induction", description="If P(1) holds and P(k) implies P(k+1) for all k >= 1, then P(n) holds for all n >= 1."),
                ConceptNote(name="Inductive hypothesis", description="The assumption that P(k) holds for an arbitrary k; it must be used in the inductive step."),
                ConceptNote(name="Strong induction", description="The inductive step may assume P(1) through P(k), not just P(k)."),
                ConceptNote(name="Domino analogy", description="The base case knocks the first domino; the inductive step ensures each domino knocks the next."),
            ],
            extracted_text=_t("""
                Lecture 11: Mathematical Induction

                Principle of Mathematical Induction
                To prove that P(n) is true for all positive integers n, we complete two steps:
                Basis step: verify that P(1) is true.
                Inductive step: show that for every positive integer k, if P(k) is true then P(k + 1) is true.

                Think of an infinite line of dominoes. The basis step knocks over the first domino; the inductive step guarantees that each falling domino knocks over the next one.

                Example 1. Show that 1 + 3 + 5 + ... + (2n - 1) = n^2 for all n >= 1.
                Basis: n = 1 gives 1 = 1^2.
                Inductive step: assume 1 + 3 + ... + (2k - 1) = k^2 (inductive hypothesis). Then
                1 + 3 + ... + (2k - 1) + (2k + 1) = k^2 + 2k + 1 = (k + 1)^2.
                Hence P(k + 1) holds.

                Example 2. Show that n^3 - n is divisible by 3 for every positive integer n.
                Basis: 1^3 - 1 = 0, which is divisible by 3.
                Inductive step: (k + 1)^3 - (k + 1) = (k^3 - k) + 3(k^2 + k). The first term is divisible by 3 by the inductive hypothesis, and the second is a multiple of 3.

                Common Errors
                Do not assume what you are trying to prove. Clearly state where the inductive hypothesis is used.

                Strong Induction
                In the inductive step we may assume P(1), P(2), ..., P(k) are all true. Useful when P(k + 1) depends on cases smaller than k.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Propositional Logic", front="What is the contrapositive of p -> q?", back="not q -> not p. It is logically equivalent to p -> q."),
        Flashcard(concept="Predicate Logic and Quantifiers", front="Negate: for all x, P(x).", back="There exists an x such that not P(x)."),
        Flashcard(concept="Propositional Logic", front="De Morgan's laws?", back="not (p and q) == (not p) or (not q); not (p or q) == (not p) and (not q)."),
        Flashcard(concept="Mathematical Induction", front="What are the two steps of a proof by induction?", back="Basis step (prove P(n0)) and inductive step (prove P(k) -> P(k+1) for arbitrary k >= n0)."),
        Flashcard(concept="Permutations and Combinations", front="C(n, r) formula?", back="n! / (r! (n - r)!) — the number of unordered r-element subsets of an n-element set."),
        Flashcard(concept="Counting Principles", front="How many subsets does a set with n elements have?", back="2^n — that's the size of its power set."),
        Flashcard(concept="Pigeonhole Principle", front="Generalized pigeonhole principle?", back="If N objects go into k boxes, some box contains at least ceil(N/k) objects."),
        Flashcard(concept="Functions and Relations", front="What makes a function a bijection?", back="It is both injective (one-to-one) and surjective (onto)."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Pigeonhole Principle", "Permutations and Combinations", "Mathematical Induction", "Counting Principles", "Functions and Relations"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Logic", concepts=["Propositional Logic", "Predicate Logic and Quantifiers"]),
        Unit(name="Sets, functions and proof", concepts=["Sets and Set Operations", "Functions and Relations", "Proof Techniques", "Mathematical Induction"]),
        Unit(name="Counting and probability", concepts=["Counting Principles", "Permutations and Combinations", "Pigeonhole Principle", "Discrete Probability"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        overview="The midterm covers logic, sets, functions and relations, and proof techniques (Rosen 1.1-1.8, 2.1-2.3). Half the exam is proofs; practice writing complete direct and contradiction proofs, not just computing answers.",
        topics=[
            StudyGuideTopic(name="Logic and equivalences",
                            importance="Truth tables and equivalence laws are the most reliable points on the exam.",
                            concepts=["Propositional Logic", "Predicate Logic and Quantifiers"]),
            StudyGuideTopic(name="Writing proofs",
                            importance="Two full proofs (one direct or contrapositive, one by contradiction) are worth about 40% of the exam.",
                            concepts=["Proof Techniques"]),
            StudyGuideTopic(name="Sets, functions and relations",
                            importance="Expect to prove a set identity and classify a function as injective/surjective.",
                            concepts=["Sets and Set Operations", "Functions and Relations"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Propositional Logic", difficulty="easy", days_ago=40,
            questions=[
                QuizQuestion(
                    question="Which statement is logically equivalent to p -> q?",
                    options=["not q -> not p", "q -> p", "not p -> not q", "p and not q"], correct_answer="not q -> not p",
                    explanation="The contrapositive is equivalent; the converse and inverse are not."),
                QuizQuestion(
                    question="When is p -> q false?",
                    options=["Only when p is true and q is false", "Whenever p is false", "Only when both are false", "Whenever q is true"],
                    correct_answer="Only when p is true and q is false",
                    explanation="An implication with a false hypothesis is vacuously true."),
                QuizQuestion(
                    question="By De Morgan's law, not (p or q) is equivalent to:",
                    options=["not p and not q", "not p or not q", "p and q", "not p or q"], correct_answer="not p and not q",
                    explanation="Negation flips 'or' to 'and' and negates each part."),
            ],
            correct=[0, 1, 2],
        ),
        QuizAttempt(
            concept="Mathematical Induction", difficulty="medium", days_ago=8,
            questions=[
                QuizQuestion(
                    question="In the inductive step of a proof that P(n) holds for all n >= 1, what do you assume?",
                    options=["P(k) for an arbitrary k >= 1", "P(n) for all n", "P(k + 1)", "P(1) only"],
                    correct_answer="P(k) for an arbitrary k >= 1",
                    explanation="You assume P(k) (the inductive hypothesis) and prove P(k + 1)."),
                QuizQuestion(
                    question="To prove 2^n > n^2 for all n >= 5, which base case should you check?",
                    options=["n = 5", "n = 0", "n = 1", "n = 4"], correct_answer="n = 5",
                    explanation="The base case must match the starting value in the claim; the statement is false for n = 4."),
                QuizQuestion(
                    question="When is strong induction typically needed?",
                    options=["When proving P(k + 1) requires P(j) for some j < k, not just P(k)",
                             "When the base case is n = 0",
                             "When the statement involves inequalities",
                             "Whenever the claim is about even numbers"],
                    correct_answer="When proving P(k + 1) requires P(j) for some j < k, not just P(k)",
                    explanation="E.g. prime factorization: k + 1 = a * b with a, b smaller than k + 1."),
                QuizQuestion(
                    question="A student proves P(k + 1) by manipulating it until reaching a true statement. What is wrong?",
                    options=["It assumes the conclusion; the argument is circular", "Nothing, this is a valid proof",
                             "It needs a second base case", "It should use the contrapositive instead"],
                    correct_answer="It assumes the conclusion; the argument is circular",
                    explanation="Deriving a true statement from P(k + 1) doesn't show P(k + 1) is true."),
            ],
            correct=[0, 3],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Stuck on HW5 induction",
        topic="Mathematical Induction",
        mode="socratic",
        summary_bullets=[
            "Proved 3 | (4^n - 1) with guided steps.",
            "Learned to rewrite 4^(k+1) - 1 so the inductive hypothesis term appears.",
            "Practiced stating exactly where the IH is used.",
        ],
        messages=[
            ChatMessage(role="user", content="I need to prove 4^n - 1 is divisible by 3 for all n >= 1. I did the base case but I don't know how to start the inductive step."),
            ChatMessage(role="assistant", content="Good, base case done. What exactly does your inductive hypothesis let you assume about 4^k - 1? Write it as an equation using an integer m."),
            ChatMessage(role="user", content="4^k - 1 = 3m for some integer m."),
            ChatMessage(role="assistant", content="Now look at what you need to show: 4^(k+1) - 1. Can you rewrite 4^(k+1) in terms of 4^k, and then try to make 4^k - 1 appear inside the expression?"),
            ChatMessage(role="user", content="4^(k+1) = 4 * 4^k. So 4 * 4^k - 1... if I write 4^k as (4^k - 1) + 1 I get 4(4^k - 1) + 4 - 1 = 4(3m) + 3?"),
            ChatMessage(role="assistant", content="That's it. And 4(3m) + 3 = 3(4m + 1), which is 3 times an integer, so 3 divides 4^(k+1) - 1. In your write-up, put '(by the inductive hypothesis)' next to the step where you replaced 4^k - 1 with 3m. Graders on HW3 took points for leaving that out. Can you see why the trick of adding and subtracting 1 was the key move?"),
        ],
    ),
)
