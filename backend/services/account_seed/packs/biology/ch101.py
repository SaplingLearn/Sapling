"""Biology major seed pack: CAS CH 101 — General Chemistry 1."""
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
# CAS CH 101 — General Chemistry 1
# ---------------------------------------------------------------------------

CH101 = Course(
    code="CAS CH 101",
    name="General Chemistry 1",
    department="Chemistry",
    nickname="Gen Chem",
    color="#D9734E",
    concepts=[
        Concept(name="Mole Concept and Molar Mass", mastery=0.96,
                description="Avogadro's number (6.022 x 10^23), converting between grams, moles and "
                            "particles using molar mass."),
        Concept(name="Stoichiometry", mastery=0.77,
                description="Balancing equations and using mole ratios to predict amounts of products "
                            "and reactants."),
        Concept(name="Electron Configuration", mastery=0.63,
                description="Aufbau principle, Hund's rule and the Pauli exclusion principle; writing "
                            "configurations and orbital diagrams."),
        Concept(name="Limiting Reagents", mastery=0.56,
                description="Identifying the reactant that runs out first, theoretical yield and percent yield."),
        Concept(name="Atomic Structure and Quantum Numbers", mastery=0.49,
                description="Bohr model, the hydrogen emission spectrum, and the n, l, ml and ms quantum numbers."),
        Concept(name="Periodic Trends", mastery=0.46,
                description="Atomic radius, ionization energy, electron affinity and electronegativity "
                            "across periods and down groups; effective nuclear charge."),
        Concept(name="Ideal Gas Law", mastery=0.38,
                description="PV = nRT with R = 0.08206 L atm/(mol K); Boyle's, Charles's and Dalton's laws."),
        Concept(name="Lewis Structures and VSEPR", mastery=0.31,
                description="Drawing Lewis structures, formal charge, resonance, and predicting molecular "
                            "geometry from electron domains."),
        Concept(name="Thermochemistry", mastery=0.12,
                description="Enthalpy, q = mc(delta T), coffee-cup calorimetry, Hess's law and standard "
                            "enthalpies of formation."),
        Concept(name="Intermolecular Forces", mastery=0.04,
                description="London dispersion, dipole-dipole and hydrogen bonding, and their effect on "
                            "boiling points."),
    ],
    edges=[
        Edge(source="Mole Concept and Molar Mass", target="Stoichiometry", relationship="prerequisite", strength=0.9),
        Edge(source="Stoichiometry", target="Limiting Reagents", relationship="prerequisite", strength=0.9),
        Edge(source="Atomic Structure and Quantum Numbers", target="Electron Configuration", relationship="prerequisite", strength=0.85),
        Edge(source="Electron Configuration", target="Periodic Trends", relationship="prerequisite", strength=0.8),
        Edge(source="Electron Configuration", target="Lewis Structures and VSEPR", relationship="prerequisite", strength=0.7),
        Edge(source="Lewis Structures and VSEPR", target="Intermolecular Forces", relationship="prerequisite", strength=0.8),
        Edge(source="Stoichiometry", target="Thermochemistry", relationship="builds_on", strength=0.6),
        Edge(source="Mole Concept and Molar Mass", target="Ideal Gas Law", relationship="related", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Stoichiometry", delta=0.14, reason="Perfect score on the stoichiometry quiz"),
        MasteryEvent(concept="Ideal Gas Law", delta=-0.09, reason="Forgot to convert Celsius to Kelvin on quiz"),
        MasteryEvent(concept="Thermochemistry", delta=0.05, reason="Tutor session on coffee-cup calorimetry"),
        MasteryEvent(concept="Lewis Structures and VSEPR", delta=-0.06, reason="Missed NH3 geometry on quiz"),
    ],
    categories=[
        Category(name="Exams", weight=0.60),
        Category(name="Labs", weight=0.20),
        Category(name="Online Homework", weight=0.20, drop_lowest=2),
    ],
    assignments=[
        Assignment(title="Online Homework 3: Stoichiometry", category="Online Homework", type="homework",
                   due_in_days=-44, points_possible=20, points_earned=18),
        Assignment(title="Lab 2: Empirical Formula of a Hydrate", category="Labs", type="project",
                   due_in_days=-39, points_possible=30, points_earned=26),
        Assignment(title="Online Homework 5: Gas Laws", category="Online Homework", type="homework",
                   due_in_days=-23, points_possible=20, points_earned=13),
        Assignment(title="Midterm Exam 1", category="Exams", type="exam",
                   due_in_days=-17, points_possible=100, points_earned=71, is_midterm=True),
        Assignment(title="Lab 4: Calorimetry and Heat of Neutralization", category="Labs", type="project",
                   due_in_days=-3, points_possible=30, points_earned=23),
        Assignment(title="Online Homework 8: Thermochemistry", category="Online Homework", type="homework",
                   due_in_days=9, points_possible=20),
        Assignment(title="Lab 6: Molecular Models and VSEPR", category="Labs", type="project",
                   due_in_days=23, points_possible=30),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=50, points_possible=150),
    ],
    notes=[
        Note(
            title="Gas laws - stop forgetting Kelvin",
            tags=["gases", "exam 1", "mistakes"],
            concepts=["Ideal Gas Law", "Mole Concept and Molar Mass"],
            body=(
                "## PV = nRT\n\n"
                "- R = **0.08206 L atm / (mol K)** (use 8.314 J/(mol K) only for energy problems)\n"
                "- T MUST be in **Kelvin**: K = C + 273.15. I lost 7 points on HW5 for this. Again.\n"
                "- At STP (0 C, 1 atm), 1 mol of ideal gas = **22.4 L**.\n\n"
                "### Special cases (just PV = nRT with things held constant)\n"
                "- Boyle: P1V1 = P2V2 (n, T constant)\n"
                "- Charles: V1/T1 = V2/T2 (n, P constant)\n"
                "- Avogadro: V proportional to n\n\n"
                "### Dalton's law\n"
                "P_total = P_A + P_B + ...; mole fraction X_A = P_A / P_total.\n"
                "Collecting gas over water: subtract the vapor pressure of water at that temperature.\n\n"
                "### Molar mass from gas density\n"
                "M = dRT / P. Showed up on the practice exam."
            ),
        ),
        Note(
            title="VSEPR shapes table",
            tags=["bonding", "geometry"],
            concepts=["Lewis Structures and VSEPR", "Electron Configuration"],
            body=(
                "## Count electron DOMAINS around the central atom\n"
                "(a double or triple bond counts as ONE domain)\n\n"
                "| Domains | Lone pairs | Shape | Angle | Example |\n"
                "|---|---|---|---|---|\n"
                "| 2 | 0 | linear | 180 | CO2 |\n"
                "| 3 | 0 | trigonal planar | 120 | BF3 |\n"
                "| 4 | 0 | tetrahedral | 109.5 | CH4 |\n"
                "| 4 | 1 | trigonal pyramidal | ~107 | NH3 |\n"
                "| 4 | 2 | bent | ~104.5 | H2O |\n"
                "| 5 | 1 | seesaw | - | SF4 |\n"
                "| 6 | 0 | octahedral | 90 | SF6 |\n\n"
                "**Electron geometry vs molecular geometry**: lone pairs count for electron geometry but "
                "you only *name* the shape by the atoms. NH3 is tetrahedral electron geometry but "
                "trigonal pyramidal molecular geometry. This is exactly what I got wrong on the quiz.\n\n"
                "Lone pairs squeeze bond angles below 109.5 because they take up more space."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ch101-syllabus.pdf",
            category="syllabus",
            summary=(
                "CH 101 General Chemistry 1 syllabus: topics from measurement through bonding, the lab "
                "schedule, online homework policy and grading breakdown."
            ),
            concept_notes=[
                ConceptNote(name="Stoichiometry", description="Chapters 3-4, the foundation for every later unit."),
                ConceptNote(name="Ideal Gas Law", description="Chapter 5, the last topic on Midterm 1."),
                ConceptNote(name="Thermochemistry", description="Chapter 6, paired with the calorimetry lab."),
                ConceptNote(name="Lewis Structures and VSEPR", description="Chapters 9-10, final weeks of the course."),
            ],
            extracted_text=(
                "CH 101 GENERAL CHEMISTRY 1\n"
                "Text: Chemistry: The Central Science, 15th ed. (Brown, LeMay et al.)\n\n"
                "TOPICS BY WEEK\n"
                "Wk 1-2 Measurement, significant figures, dimensional analysis\n"
                "Wk 3-4 Atoms, molecules, ions; the mole; stoichiometry (Ch. 2-3)\n"
                "Wk 5 Aqueous reactions and solution stoichiometry (Ch. 4)\n"
                "Wk 6 Gases (Ch. 5) -- MIDTERM 1 covers Ch. 1-5\n"
                "Wk 7-8 Thermochemistry (Ch. 6)\n"
                "Wk 9-10 Electronic structure of atoms; periodic properties (Ch. 7-8)\n"
                "Wk 11-13 Chemical bonding, Lewis structures, VSEPR, intermolecular forces (Ch. 9-11)\n\n"
                "GRADING\n"
                "Midterm exam 25% | Final exam (cumulative) 35% | Laboratory 20% | Online homework 20%\n"
                "The two lowest online homework scores are dropped. Homework is due Sundays at 11:59 pm "
                "and is graded for correctness with three attempts per question.\n\n"
                "LABORATORY\n"
                "Goggles and lab coats are required; you will be sent home without them. Pre-lab "
                "questions must be completed before entering the lab. Experiments: (2) empirical formula "
                "of a hydrate by dehydration of CuSO4 x H2O, (4) coffee-cup calorimetry of HCl + NaOH, "
                "(6) molecular models and VSEPR geometry.\n\n"
                "EXAMS\n"
                "A periodic table and constants sheet are provided. Bring a non-programmable calculator."
            ),
        ),
        Document(
            file_name="ch101-lecture-thermochemistry.pdf",
            category="lecture_notes",
            summary=(
                "Lecture notes on thermochemistry: system vs surroundings, enthalpy, specific heat, "
                "calorimetry and Hess's law with worked examples."
            ),
            concept_notes=[
                ConceptNote(name="Thermochemistry", description="Sign conventions for q and delta H and calorimetry calculations."),
                ConceptNote(name="Stoichiometry", description="Scaling delta H by moles of reaction."),
                ConceptNote(name="Limiting Reagents", description="Calorimetry heat depends on the limiting reactant."),
            ],
            extracted_text=(
                "CH 101 - THERMOCHEMISTRY (Ch. 6)\n\n"
                "System vs surroundings. Energy leaving the system is negative. An exothermic reaction "
                "has delta H < 0 and warms its surroundings; an endothermic reaction has delta H > 0.\n\n"
                "Heat and temperature: q = m c delta T. Specific heat of water c = 4.184 J/(g C). "
                "Example: heating 250. g of water from 22.0 C to 98.0 C requires "
                "q = (250. g)(4.184 J/g C)(76.0 C) = 7.95 x 10^4 J = 79.5 kJ.\n\n"
                "Coffee-cup calorimetry (constant pressure): q_rxn = -q_solution. Assume the solution "
                "has the density and specific heat of water and the cup absorbs negligible heat.\n\n"
                "Worked example: 50.0 mL of 1.00 M HCl + 50.0 mL of 1.00 M NaOH, temperature rises "
                "6.8 C. q_soln = (100. g)(4.184)(6.8) = 2.85 kJ, so q_rxn = -2.85 kJ for 0.0500 mol "
                "H2O formed. delta H = -57 kJ/mol.\n\n"
                "Hess's law: if a reaction is the sum of steps, delta H is the sum of the step enthalpies. "
                "Reverse a reaction -> flip the sign of delta H. Multiply a reaction -> multiply delta H.\n\n"
                "Standard enthalpy of formation: delta H_rxn = sum n delta Hf(products) - sum m "
                "delta Hf(reactants). delta Hf of an element in its standard state is zero."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Mole Concept and Molar Mass", front="Avogadro's number", back="6.022 x 10^23 particles per mole."),
        Flashcard(concept="Ideal Gas Law", front="Value of R for PV = nRT in L and atm", back="0.08206 L atm / (mol K)."),
        Flashcard(concept="Thermochemistry", front="Specific heat of liquid water", back="4.184 J/(g C)."),
        Flashcard(concept="Thermochemistry", front="Sign of delta H for an exothermic reaction", back="Negative: heat flows from the system to the surroundings."),
        Flashcard(concept="Lewis Structures and VSEPR", front="Molecular geometry of NH3", back="Trigonal pyramidal (4 electron domains, 1 lone pair), bond angle about 107 degrees."),
        Flashcard(concept="Periodic Trends", front="Trend in first ionization energy across a period",
                  back="Increases left to right because effective nuclear charge increases."),
        Flashcard(concept="Limiting Reagents", front="Percent yield formula", back="(actual yield / theoretical yield) x 100%."),
        Flashcard(concept="Electron Configuration", front="Hund's rule",
                  back="Electrons fill degenerate orbitals singly with parallel spins before pairing."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Thermochemistry", "Lewis Structures and VSEPR", "Ideal Gas Law", "Periodic Trends", "Limiting Reagents"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Moles and reactions", concepts=["Mole Concept and Molar Mass", "Stoichiometry", "Limiting Reagents"]),
        Unit(name="Atoms and bonding", concepts=["Atomic Structure and Quantum Numbers", "Electron Configuration", "Periodic Trends", "Lewis Structures and VSEPR"]),
        Unit(name="Gases and energy", concepts=["Ideal Gas Law", "Thermochemistry", "Intermolecular Forces"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        exam_concepts=["Mole Concept and Molar Mass", "Stoichiometry", "Limiting Reagents", "Ideal Gas Law"],
        overview=(
            "Midterm 1 covers chapters 1-5: measurement, the mole, stoichiometry, solution reactions and "
            "gases. Most points come from multi-step calculations, so show units on every line and watch "
            "significant figures and temperature units."
        ),
        topics=[
            StudyGuideTopic(
                name="Moles and stoichiometry",
                importance="Nearly every calculation on the exam runs through a mole ratio.",
                concepts=["Grams to moles to grams", "Balancing combustion reactions",
                          "Limiting reagent and theoretical yield", "Percent yield"],
            ),
            StudyGuideTopic(
                name="Solution chemistry",
                importance="Molarity and titration problems are a guaranteed free-response question.",
                concepts=["Molarity and dilution (M1V1 = M2V2)", "Net ionic equations",
                          "Acid-base titration stoichiometry"],
            ),
            StudyGuideTopic(
                name="Gases",
                importance="This was my weakest homework set and it is the last chapter on the exam.",
                concepts=["PV = nRT with Kelvin temperatures", "Combined gas law",
                          "Dalton's law of partial pressures", "Molar mass from gas density"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Stoichiometry", difficulty="easy", days_ago=48, correct=[0, 1, 2],
            questions=[
                QuizQuestion(
                    question="How many grams of CO2 form when 16.0 g of CH4 burns completely in excess O2?",
                    options=["44.0 g", "22.0 g", "16.0 g", "88.0 g"],
                    correct_answer="44.0 g",
                    explanation="16.0 g CH4 is 1.00 mol; CH4 + 2 O2 -> CO2 + 2 H2O gives 1.00 mol CO2 = 44.0 g."),
                QuizQuestion(
                    question="When C3H8 + O2 -> CO2 + H2O is balanced with smallest whole numbers, the coefficient of O2 is:",
                    options=["5", "3", "4", "7"],
                    correct_answer="5",
                    explanation="C3H8 + 5 O2 -> 3 CO2 + 4 H2O."),
                QuizQuestion(
                    question="What is the molar mass of glucose, C6H12O6?",
                    options=["180.16 g/mol", "174.12 g/mol", "162.14 g/mol", "196.16 g/mol"],
                    correct_answer="180.16 g/mol",
                    explanation="6(12.01) + 12(1.008) + 6(16.00) = 180.16 g/mol."),
            ],
        ),
        QuizAttempt(
            concept="Ideal Gas Law", difficulty="medium", days_ago=27, correct=[0, 3],
            questions=[
                QuizQuestion(
                    question="What volume do 2.00 mol of an ideal gas occupy at 1.00 atm and 300. K?",
                    options=["49.2 L", "4.92 L", "24.6 L", "0.0492 L"],
                    correct_answer="49.2 L",
                    explanation="V = nRT/P = (2.00)(0.08206)(300.)/1.00 = 49.2 L."),
                QuizQuestion(
                    question="A gas at 27 C is heated at constant pressure to 327 C. Its volume:",
                    options=["Doubles", "Increases about 12-fold", "Halves", "Stays the same"],
                    correct_answer="Doubles",
                    explanation="300 K -> 600 K; by Charles's law V doubles. Using Celsius gives the wrong 12x."),
                QuizQuestion(
                    question="A mixture has 0.40 mol N2 and 0.10 mol O2 at a total pressure of 2.0 atm. The partial pressure of O2 is:",
                    options=["0.40 atm", "0.10 atm", "1.6 atm", "0.20 atm"],
                    correct_answer="0.40 atm",
                    explanation="X(O2) = 0.10/0.50 = 0.20; P(O2) = 0.20 x 2.0 atm = 0.40 atm."),
                QuizQuestion(
                    question="At STP, one mole of an ideal gas occupies approximately:",
                    options=["22.4 L", "1.00 L", "24.5 L", "8.31 L"],
                    correct_answer="22.4 L",
                    explanation="At 273.15 K and 1 atm, V = RT/P = 22.4 L."),
            ],
        ),
        QuizAttempt(
            concept="Lewis Structures and VSEPR", difficulty="medium", days_ago=4, correct=[2],
            questions=[
                QuizQuestion(
                    question="What is the molecular geometry of NH3?",
                    options=["Trigonal pyramidal", "Trigonal planar", "Tetrahedral", "Bent"],
                    correct_answer="Trigonal pyramidal",
                    explanation="Four electron domains with one lone pair give a trigonal pyramidal shape."),
                QuizQuestion(
                    question="The H-O-H bond angle in water is closest to:",
                    options=["104.5 degrees", "109.5 degrees", "120 degrees", "180 degrees"],
                    correct_answer="104.5 degrees",
                    explanation="Two lone pairs compress the tetrahedral angle to about 104.5 degrees."),
                QuizQuestion(
                    question="Which molecule is linear?",
                    options=["CO2", "H2O", "SO2", "NH3"],
                    correct_answer="CO2",
                    explanation="Carbon has two electron domains (two double bonds) and no lone pairs."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Calorimetry lab prep",
        topic="Thermochemistry",
        mode="expository",
        summary_bullets=[
            "In coffee-cup calorimetry, q_rxn = -q_solution.",
            "Use the total solution mass (both solutions) with water's specific heat.",
            "Divide q_rxn by moles of the limiting reactant to get delta H per mole.",
            "A temperature rise means an exothermic reaction, so delta H is negative.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I have to do the pre-lab for the calorimetry lab and I don't get why q_rxn is the negative "
                "of q_solution. Isn't the heat the same?")),
            ChatMessage(role="assistant", content=(
                "The amount is the same, but the direction differs. Think of the cup as a closed box: "
                "energy released by the reaction (the system) is absorbed by the water (the surroundings). "
                "If the water gains +2.85 kJ, the reaction must have lost 2.85 kJ, so q_rxn = -2.85 kJ. "
                "The minus sign is just bookkeeping for which side lost energy.")),
            ChatMessage(role="user", content=(
                "Ok. So for 50 mL of 1.0 M HCl and 50 mL of 1.0 M NaOH with a 6.8 degree rise, do I use 50 g "
                "or 100 g for m?")),
            ChatMessage(role="assistant", content=(
                "Use 100 g: after mixing, the whole 100 mL of solution warms up, and we assume its density is "
                "1.00 g/mL. So q_soln = (100 g)(4.184 J/g C)(6.8 C) = 2,845 J, about 2.85 kJ. Next, how many "
                "moles of water formed? Both reactants are 0.0500 mol, so neither is in excess.")),
            ChatMessage(role="user", content="So 0.0500 mol, and delta H = -2.85 kJ / 0.0500 mol = -57 kJ/mol?"),
            ChatMessage(role="assistant", content=(
                "Exactly, and the negative sign matches what you saw: the temperature rose, so the reaction "
                "is exothermic. The accepted value is about -56 kJ/mol; in your lab report, heat lost to the "
                "cup and the room is the main reason your measured value will come out a bit smaller in size.")),
        ],
    ),
)
