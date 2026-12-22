"""Computer Engineering seed pack: CAS CH 131 — General Chemistry for the Engineering Sciences."""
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
# CAS CH 131 — General Chemistry for the Engineering Sciences
# ---------------------------------------------------------------------------

CH131 = Course(
    code="CAS CH 131",
    name="General Chemistry for the Engineering Sciences",
    department="Chemistry",
    credits=4,
    nickname="Gen Chem",
    color="#059669",
    concepts=[
        Concept(name="Stoichiometry", mastery=0.96,
                description="Moles as the bridge between mass and particles, balancing equations, "
                            "limiting reagents, and percent yield in a real reaction."),
        Concept(name="Atomic and Molecular Structure", mastery=0.81,
                description="Electron configurations and orbitals, periodic trends in size and "
                            "electronegativity, Lewis structures and VSEPR shapes."),
        Concept(name="Theories of Bonding", mastery=0.76,
                description="Ionic, covalent and metallic bonding, bond polarity, and the valence-bond "
                            "and molecular-orbital pictures of why a bond forms at all."),
        Concept(name="Gases, Liquids and Solids", mastery=0.64,
                description="The ideal gas law and when it fails, intermolecular forces, phase diagrams, "
                            "and the lattice types that give a solid its properties."),
        Concept(name="Properties of Solutions", mastery=0.57,
                description="Molarity and dilution, solubility and the like-dissolves-like rule, and "
                            "colligative properties such as boiling-point elevation."),
        Concept(name="Titrations and Lab Technique", mastery=0.49,
                description="Standardising a solution, reading a burette, finding an equivalence point "
                            "with an indicator or a pH meter, and reporting a result with its uncertainty."),
        Concept(name="Chemical Equilibrium", mastery=0.34,
                description="The equilibrium constant and reaction quotient, ICE tables, and Le "
                            "Chatelier's principle for predicting the direction of a shift."),
        Concept(name="Acids and Bases", mastery=0.28,
                description="Strong versus weak acids, pH and pOH, Ka and Kb, buffers, and the "
                            "Henderson-Hasselbalch equation for a conjugate pair."),
        Concept(name="Chemical Thermodynamics", mastery=0.17,
                description="Enthalpy, entropy and Gibbs free energy, Hess's law, and what the sign of "
                            "delta G says about whether a reaction is spontaneous."),
        Concept(name="Electrochemistry", mastery=0.06,
                description="Oxidation and reduction half-reactions, galvanic cells and cell potential, "
                            "the Nernst equation, and the link between cell potential and free energy."),
    ],
    edges=[
        Edge(source="Atomic and Molecular Structure", target="Theories of Bonding",
             relationship="prerequisite", strength=0.9),
        Edge(source="Theories of Bonding", target="Gases, Liquids and Solids",
             relationship="prerequisite", strength=0.75),
        Edge(source="Stoichiometry", target="Properties of Solutions",
             relationship="prerequisite", strength=0.8),
        Edge(source="Stoichiometry", target="Titrations and Lab Technique",
             relationship="prerequisite", strength=0.85),
        Edge(source="Chemical Equilibrium", target="Acids and Bases",
             relationship="prerequisite", strength=0.9),
        Edge(source="Acids and Bases", target="Titrations and Lab Technique",
             relationship="related", strength=0.7),
        Edge(source="Chemical Thermodynamics", target="Chemical Equilibrium",
             relationship="prerequisite", strength=0.8),
        Edge(source="Chemical Thermodynamics", target="Electrochemistry",
             relationship="prerequisite", strength=0.75),
        Edge(source="Chemical Equilibrium", target="Electrochemistry",
             relationship="builds_on", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Stoichiometry", delta=0.1, reason="Limiting-reagent set full marks"),
        MasteryEvent(concept="Titrations and Lab Technique", delta=0.07,
                     reason="Lab 5 result within tolerance"),
        MasteryEvent(concept="Chemical Equilibrium", delta=-0.08, reason="ICE table wrong on Exam 2"),
        MasteryEvent(concept="Acids and Bases", delta=-0.05, reason="Confused Ka with pKa on the quiz"),
    ],
    categories=[
        Category(name="Lecture Exams", weight=0.45),
        Category(name="Problem Sets", weight=0.15, drop_lowest=1),
        Category(name="Laboratory", weight=0.25),
        Category(name="Final Exam", weight=0.15),
    ],
    assignments=[
        Assignment(title="Problem Set 2: Stoichiometry and Limiting Reagents", category="Problem Sets",
                   type="homework", due_in_days=-54, points_possible=30, points_earned=29),
        Assignment(title="Lab 2: Solution Preparation and Dilution", category="Laboratory",
                   type="project", due_in_days=-47, points_possible=25, points_earned=23),
        Assignment(title="Lecture Exam 1", category="Lecture Exams", type="exam",
                   due_in_days=-33, points_possible=100, points_earned=86, is_midterm=True),
        Assignment(title="Problem Set 5: Gas Laws and Intermolecular Forces", category="Problem Sets",
                   type="homework", due_in_days=-19, points_possible=30, points_earned=25),
        Assignment(title="Lab 5: Acid-Base Titration", category="Laboratory", type="project",
                   due_in_days=-5, points_possible=25, points_earned=21),
        Assignment(title="Lecture Exam 2", category="Lecture Exams", type="exam",
                   due_in_days=9, points_possible=100),
        Assignment(title="Lab 8: Electrochemical Cells and the Voltmeter", category="Laboratory",
                   type="project", due_in_days=23, points_possible=25),
        Assignment(title="Final Exam", category="Final Exam", type="exam",
                   due_in_days=38, points_possible=150),
    ],
    notes=[
        Note(
            title="ICE tables — the part I keep getting wrong",
            tags=["equilibrium", "ice table", "exam2"],
            concepts=["Chemical Equilibrium", "Acids and Bases"],
            body=(
                "I lost most of the equilibrium section on Exam 2 and it was the same error three times, "
                "so writing it out properly.\n\n"
                "## The table\n"
                "For `N2 + 3 H2 <-> 2 NH3`, starting from 1.00 M N2 and 2.00 M H2:\n"
                "```\n"
                "            N2        H2         NH3\n"
                "I         1.00      2.00        0\n"
                "C          -x       -3x        +2x\n"
                "E       1.00-x    2.00-3x       2x\n"
                "```\n\n"
                "**The error:** I wrote `-x`, `-x`, `+x`. The Change row is the ONLY row where the "
                "balanced coefficients appear, and they must appear. Three moles of hydrogen disappear "
                "for every mole of nitrogen, so it is `-3x`. Initial and Equilibrium rows are just "
                "concentrations and carry no coefficients.\n\n"
                "## Where the coefficients go in K\n"
                "They show up again as EXPONENTS, not multipliers:\n"
                "```\n"
                "K = [NH3]^2 / ( [N2] [H2]^3 )\n"
                "```\n"
                "Products over reactants, each raised to its coefficient. Pure solids and pure liquids "
                "are left out entirely — their concentration does not change.\n\n"
                "## Q vs K\n"
                "Same expression, but Q uses whatever concentrations you have right now.\n"
                "- Q < K: not enough product yet, shifts RIGHT\n"
                "- Q > K: too much product, shifts LEFT\n"
                "- Q = K: already at equilibrium\n\n"
                "## Le Chatelier, stated so I actually believe it\n"
                "Adding a reactant pushes toward products. Removing a product pulls toward products. "
                "Temperature is the different one: it is the only change that alters K itself. Treat heat "
                "as a product for an exothermic reaction, so heating an exothermic reaction shifts it "
                "LEFT and lowers K. Adding a catalyst changes nothing at equilibrium — it reaches the "
                "same place sooner."
            ),
        ),
        Note(
            title="Titration technique and where my Lab 5 error came from",
            tags=["lab", "titration", "uncertainty"],
            concepts=["Titrations and Lab Technique", "Properties of Solutions"],
            body=(
                "Lab 5 came in a few percent high and the TA's comment was that it was technique, not "
                "arithmetic. Working back through it.\n\n"
                "## The calculation\n"
                "At the equivalence point the moles of acid and base have reacted in the balanced ratio:\n"
                "```\n"
                "M_acid V_acid = M_base V_base      (for a 1:1 reaction)\n"
                "```\n"
                "For a diprotic acid it is NOT 1:1 — two moles of base per mole of acid — and that factor "
                "is the first thing to check before blaming the glassware.\n\n"
                "## The four technique errors on the handout\n"
                "1. **Air bubble in the burette tip.** It fills with titrant partway through, so the "
                "volume read off is larger than the volume delivered. Result reads HIGH. This is almost "
                "certainly mine; I did not run the tip through before starting.\n"
                "2. **Reading the meniscus from the wrong height.** Read at eye level, bottom of the "
                "meniscus. Parallax one way or the other.\n"
                "3. **Overshooting the endpoint.** The indicator should turn on a half drop and STAY. A "
                "faint pink that fades is not the endpoint yet; a strong pink has gone past it.\n"
                "4. **Rinsing the flask with distilled water.** This one is fine — extra water changes "
                "the concentration but not the moles of analyte, so the endpoint is unaffected. Rinsing "
                "the BURETTE with water is the one that ruins the run.\n\n"
                "## Reporting\n"
                "Three trials, report the mean and the standard deviation, and keep significant figures "
                "consistent with the burette's 0.05 mL precision. Dropping the uncertainty entirely cost "
                "two points even where the number was right."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ch131-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for CAS CH 131 General Chemistry for the Engineering Sciences: a one-semester "
                    "terminal sequence with lecture, discussion, pre-lab and laboratory sections.",
            concept_notes=[
                ConceptNote(name="Stoichiometry", description="Weeks 1-2, assumed afterwards."),
                ConceptNote(name="Theories of Bonding", description="Weeks 4-5, before Lecture Exam 1."),
                ConceptNote(name="Chemical Equilibrium",
                            description="Weeks 9-10, the hinge of the second half."),
                ConceptNote(name="Electrochemistry",
                            description="Weeks 13-14, the last unit and the final lab."),
            ],
            extracted_text=(
                "CAS CH 131 General Chemistry for the Engineering Sciences\n"
                "Boston University, Department of Chemistry — 4 units\n"
                "Lecture A1, MOR 101, TR 9:30-10:45. Students registering for CAS CH 131 must register "
                "for four sections: lecture, discussion, laboratory and pre-lab.\n\n"
                "Corequisite: CAS MA 123.\n\n"
                "Course Description: A one-semester, terminal general chemistry course for engineering "
                "students who do not require a two-semester general chemistry sequence. Lecture topics "
                "include stoichiometry; atomic and molecular structure; theories of bonding; chemistry of "
                "the solid, liquid, and gaseous states; properties of solutions; chemical thermodynamics; "
                "equilibrium; acids and bases; electrochemistry. Laboratory includes training in basic "
                "laboratory techniques such as data collection and recording, statistical interpretation "
                "of data, solution preparation, titrations, conducting chemical reactions, use of "
                "spectrophotometers, pH and voltmeters. Carries natural science divisional credit (with "
                "lab) in CAS.\n\n"
                "Grading\n"
                "  Lecture Exam 1 and Lecture Exam 2   45%\n"
                "  Problem sets (lowest dropped)       15%\n"
                "  Laboratory and pre-lab              25%\n"
                "  Final Exam                          15%\n\n"
                "Laboratory policy: the pre-lab assignment must be submitted before the session begins, "
                "and a student who arrives without it is not admitted to the bench. Safety goggles are "
                "required at all times. A missed laboratory cannot be made up.\n\n"
                "Lecture schedule\n"
                "  1-2    Matter and measurement; stoichiometry, limiting reagents, percent yield\n"
                "  3      Aqueous reactions; molarity and dilution\n"
                "  4-5    Atomic structure, periodic trends, Lewis structures and VSEPR\n"
                "  6      Bonding theories: valence bond and molecular orbital\n"
                "  7      LECTURE EXAM 1 (weeks 1-6)\n"
                "  8      Gases and the ideal gas law; real-gas deviations\n"
                "  9      Intermolecular forces, liquids, solids and phase diagrams\n"
                "  10-11  Chemical equilibrium; the equilibrium constant and Le Chatelier's principle\n"
                "  12     Acids and bases; pH, weak-acid equilibria and buffers\n"
                "  13     LECTURE EXAM 2; thermodynamics: enthalpy, entropy and free energy\n"
                "  14     Electrochemistry: half-reactions, galvanic cells and the Nernst equation\n"
                "  15     Review and cumulative final exam\n"
            ),
        ),
        Document(
            file_name="ch131-lab5-titration-handout.pdf",
            category="reading",
            summary="Pre-lab reading for the acid-base titration: standardisation, burette technique, "
                    "identifying the equivalence point, and the statistical treatment of three trials.",
            concept_notes=[
                ConceptNote(name="Titrations and Lab Technique",
                            description="Burette handling and endpoint determination."),
                ConceptNote(name="Acids and Bases",
                            description="Why the equivalence point of a weak acid is above pH 7."),
                ConceptNote(name="Properties of Solutions",
                            description="Molarity, standardisation and dilution arithmetic."),
            ],
            extracted_text=(
                "CH 131 Laboratory 5: Acid-Base Titration\n\n"
                "Objective. Determine the concentration of an unknown acid by titration against a "
                "standardised sodium hydroxide solution, and report the result with an uncertainty "
                "derived from three independent trials.\n\n"
                "Standardisation. Sodium hydroxide absorbs water and carbon dioxide from the air, so its "
                "concentration cannot be trusted from the label. Standardise it first against a primary "
                "standard, potassium hydrogen phthalate, which is dry, pure and of accurately known molar "
                "mass. Every later calculation depends on this number.\n\n"
                "Burette technique. Rinse the burette with the titrant it will hold, never with distilled "
                "water: a water film dilutes the titrant and biases every reading. Run titrant through "
                "the tip until no air bubble remains below the stopcock; a bubble that fills during the "
                "titration makes the delivered volume smaller than the volume read, and the calculated "
                "concentration of the analyte comes out high. Read the bottom of the meniscus at eye "
                "level, estimating to 0.01 mL on a burette graduated in 0.05 mL.\n\n"
                "The equivalence point is where the moles of titrant added equal the moles of analyte "
                "present, in the ratio of the balanced equation. The endpoint is where the indicator "
                "changes, and a well-chosen indicator puts the two close together. For a strong acid "
                "titrated with a strong base the equivalence point is at pH 7; for a WEAK acid with a "
                "strong base it lies above pH 7, because the conjugate base left in solution is itself "
                "basic. Phenolphthalein, changing around pH 8.2, is the right choice for the weak-acid "
                "case and the wrong instinct to apply everywhere.\n\n"
                "Data treatment. Perform three trials. Report the mean concentration and the sample "
                "standard deviation; discard a trial only with a stated statistical reason, and record "
                "that you did so. A result quoted without an uncertainty is incomplete and will not "
                "receive full credit.\n"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Stoichiometry", front="How do you find the limiting reagent?",
                  back="Convert each reactant to moles, divide by its coefficient, and the smallest "
                       "quotient is the limiting reagent. Comparing raw masses is the classic trap."),
        Flashcard(concept="Chemical Equilibrium", front="Equilibrium constant for N2 + 3 H2 <-> 2 NH3",
                  back="K = [NH3]^2 / ([N2][H2]^3). Products over reactants, each raised to its "
                       "coefficient; pure solids and liquids are omitted."),
        Flashcard(concept="Chemical Equilibrium", front="Where do stoichiometric coefficients appear in an ICE table?",
                  back="Only in the Change row, as multipliers of x (-x, -3x, +2x). The Initial and "
                       "Equilibrium rows carry plain concentrations."),
        Flashcard(concept="Chemical Equilibrium", front="Q versus K",
                  back="Q uses current concentrations in the K expression. Q < K shifts right, Q > K "
                       "shifts left, Q = K means equilibrium."),
        Flashcard(concept="Chemical Equilibrium", front="What is the only change that alters K itself?",
                  back="Temperature. Concentration and pressure changes shift the position of "
                       "equilibrium; a catalyst only changes how fast it is reached."),
        Flashcard(concept="Acids and Bases", front="pH of 0.010 M HCl",
                  back="HCl is a strong acid, so [H+] = 0.010 M and pH = -log(0.010) = 2.00."),
        Flashcard(concept="Acids and Bases", front="Henderson-Hasselbalch equation",
                  back="pH = pKa + log([A-]/[HA]). When the conjugate base and weak acid are equal in "
                       "concentration, pH = pKa."),
        Flashcard(concept="Chemical Thermodynamics", front="Sign of delta G and spontaneity",
                  back="delta G = delta H - T delta S. Negative delta G means spontaneous as written; "
                       "zero means the system is at equilibrium."),
        Flashcard(concept="Electrochemistry", front="Oxidation versus reduction",
                  back="Oxidation is loss of electrons and happens at the anode; reduction is gain of "
                       "electrons and happens at the cathode."),
        Flashcard(concept="Titrations and Lab Technique", front="Why rinse a burette with titrant, not water?",
                  back="A film of distilled water dilutes the titrant, so every delivered volume is "
                       "weaker than assumed. Rinsing the flask with water is harmless by comparison."),
    ],
    card_sets=[
        CardSet(name="Lecture Exam 2 review", concepts=["Electrochemistry", "Chemical Thermodynamics", "Acids and Bases", "Chemical Equilibrium", "Titrations and Lab Technique"],
                exam="Lecture Exam 2", days_ago=2),
    ],
    units=[
        Unit(name="Matter and bonding", concepts=["Atomic and Molecular Structure", "Theories of Bonding", "Gases, Liquids and Solids"]),
        Unit(name="Reactions in solution", concepts=["Stoichiometry", "Properties of Solutions", "Titrations and Lab Technique"]),
        Unit(name="Equilibrium and energy", concepts=["Chemical Equilibrium", "Acids and Bases", "Chemical Thermodynamics", "Electrochemistry"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        overview=(
            "Lecture Exam 1 covers weeks 1-6: stoichiometry, aqueous reactions and solution "
            "concentration, atomic structure and periodic trends, Lewis structures and VSEPR, and the "
            "bonding theories. Equilibrium and thermodynamics are NOT on this exam. A periodic table is "
            "provided; a formula sheet is not. The front half of the exam is calculation and is where "
            "the reliable points are."
        ),
        topics=[
            StudyGuideTopic(
                name="Stoichiometry and limiting reagents",
                importance="Roughly a quarter of the exam and the most mechanical part of it. Divide "
                           "moles by coefficient to find the limiting reagent rather than comparing "
                           "masses.",
                concepts=["Stoichiometry"],
            ),
            StudyGuideTopic(
                name="Solution concentration and dilution",
                importance="Short calculation questions, and the same arithmetic the titration lab "
                           "depends on. Know molarity and the dilution relation cold.",
                concepts=["Properties of Solutions", "Titrations and Lab Technique"],
            ),
            StudyGuideTopic(
                name="Atomic structure and periodic trends",
                importance="Conceptual multiple choice. Be able to justify a trend in atomic radius or "
                           "electronegativity, not just recite its direction.",
                concepts=["Atomic and Molecular Structure"],
            ),
            StudyGuideTopic(
                name="Lewis structures, VSEPR and bonding",
                importance="The long-form question at the end: draw the structure, count electron "
                           "domains, name the shape, then decide polarity from the shape and the bonds.",
                concepts=["Theories of Bonding", "Atomic and Molecular Structure"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Stoichiometry", difficulty="easy", days_ago=26,
            questions=[
                QuizQuestion(
                    question="How many moles are in 36.0 g of water, given a molar mass of 18.0 g/mol?",
                    options=["2.00 mol", "1.00 mol", "0.500 mol", "18.0 mol"],
                    correct_answer="2.00 mol",
                    explanation="Moles are mass divided by molar mass: 36.0 g / 18.0 g per mol = 2.00 mol.",
                ),
                QuizQuestion(
                    question="For 2 H2 + O2 -> 2 H2O, 4.0 mol of hydrogen is mixed with 1.0 mol of "
                             "oxygen. Which reactant is limiting?",
                    options=["Oxygen, because it runs out first",
                             "Hydrogen, because there is more of it",
                             "Neither; the mixture is exactly stoichiometric",
                             "Water, because it is the product"],
                    correct_answer="Oxygen, because it runs out first",
                    explanation="Dividing by coefficients gives 4.0/2 = 2.0 for hydrogen and 1.0/1 = 1.0 "
                                "for oxygen. The smaller quotient is the limiting reagent.",
                ),
                QuizQuestion(
                    question="In that same reaction, how much water can form?",
                    options=["2.0 mol", "4.0 mol", "1.0 mol", "3.0 mol"],
                    correct_answer="2.0 mol",
                    explanation="Yield is set by the limiting reagent: 1.0 mol of oxygen produces 2.0 mol "
                                "of water by the 1:2 ratio in the balanced equation.",
                ),
                QuizQuestion(
                    question="The coefficients in a balanced chemical equation give the ratio of what?",
                    options=["Moles of each species", "Masses of each species",
                             "Volumes of each solid", "Densities of each species"],
                    correct_answer="Moles of each species",
                    explanation="Balancing conserves atoms, so the coefficients are a particle ratio and "
                                "therefore a mole ratio. Masses only follow after multiplying by molar "
                                "masses.",
                ),
            ],
            correct=[0, 1, 2, 3],
        ),
        QuizAttempt(
            concept="Acids and Bases", difficulty="medium", days_ago=14,
            questions=[
                QuizQuestion(
                    question="What is the pH of a 0.010 M solution of hydrochloric acid?",
                    options=["2.00", "1.00", "12.00", "0.010"],
                    correct_answer="2.00",
                    explanation="HCl is a strong acid and dissociates completely, so [H+] = 0.010 M and "
                                "pH = -log(0.010) = 2.00.",
                ),
                QuizQuestion(
                    question="At 25 degrees Celsius, what does pH + pOH equal?",
                    options=["14.00", "7.00", "1.00", "Zero"],
                    correct_answer="14.00",
                    explanation="The ion product of water is 1.0 x 10^-14 at this temperature, and taking "
                                "negative logarithms of both sides gives pH + pOH = 14.00.",
                ),
                QuizQuestion(
                    question="What makes a solution act as a buffer?",
                    options=["It contains a weak acid and its conjugate base in comparable amounts",
                             "It contains a strong acid and a strong base",
                             "It contains only a concentrated strong acid",
                             "It contains water and the salt of a strong acid and a strong base"],
                    correct_answer="It contains a weak acid and its conjugate base in comparable amounts",
                    explanation="The pair consumes added base and added acid respectively, so the ratio "
                                "in the Henderson-Hasselbalch equation moves only slightly.",
                ),
                QuizQuestion(
                    question="In a buffer where the conjugate base and the weak acid are at equal "
                             "concentrations, what is the pH?",
                    options=["Equal to the pKa", "Always 7.00", "Equal to 14 minus the pKa", "Zero"],
                    correct_answer="Equal to the pKa",
                    explanation="Henderson-Hasselbalch gives pH = pKa + log(1), and the logarithm of one "
                                "is zero, so the pH sits exactly at the pKa.",
                ),
            ],
            correct=[0, 1],
        ),
        QuizAttempt(
            concept="Chemical Equilibrium", difficulty="hard", days_ago=7,
            questions=[
                QuizQuestion(
                    question="What is the equilibrium constant expression for N2 + 3 H2 <-> 2 NH3?",
                    options=["[NH3]^2 / ([N2] [H2]^3)", "([N2] [H2]^3) / [NH3]^2",
                             "[NH3] / ([N2] [H2])", "2[NH3] / ([N2] + 3[H2])"],
                    correct_answer="[NH3]^2 / ([N2] [H2]^3)",
                    explanation="Products over reactants, each concentration raised to its stoichiometric "
                                "coefficient as an exponent rather than a multiplier.",
                ),
                QuizQuestion(
                    question="More nitrogen is added to the system at constant temperature. Which way "
                             "does the equilibrium shift?",
                    options=["Toward the products", "Toward the reactants", "It does not shift",
                             "It shifts toward the products and increases K"],
                    correct_answer="Toward the products",
                    explanation="Adding a reactant makes Q smaller than K, so the system consumes the "
                                "added nitrogen and shifts right. K itself is unchanged.",
                ),
                QuizQuestion(
                    question="An exothermic reaction at equilibrium is heated. What happens?",
                    options=["It shifts toward the reactants and K decreases",
                             "It shifts toward the products and K increases",
                             "It shifts toward the products but K is unchanged",
                             "The rate falls but nothing else changes"],
                    correct_answer="It shifts toward the reactants and K decreases",
                    explanation="Treat heat as a product of an exothermic reaction: adding heat pushes "
                                "the system left. Temperature is the one change that alters K.",
                ),
                QuizQuestion(
                    question="The entries in the Change row of an ICE table must be what?",
                    options=["In the stoichiometric ratio of the balanced equation",
                             "All equal to x", "Always positive",
                             "The equilibrium concentrations themselves"],
                    correct_answer="In the stoichiometric ratio of the balanced equation",
                    explanation="Three moles of hydrogen are consumed per mole of nitrogen, so the row "
                                "reads -x, -3x, +2x. The coefficients appear nowhere else in the table.",
                ),
            ],
            correct=[0],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Le Chatelier without memorising the cases",
        topic="Chemical Equilibrium",
        mode="expository",
        summary_bullets=[
            "Replaced four memorised Le Chatelier cases with one comparison of Q against K.",
            "Separated shifting the position of equilibrium from changing K itself.",
            "Pinned down why heating an exothermic reaction lowers K.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "Le Chatelier is four separate rules in my notes and I mix them up under time pressure. "
                "Is there a way to think about it that isn't memorisation?"
            )),
            ChatMessage(role="assistant", content=(
                "There is, and it collapses three of your four cases into one. Write the equilibrium "
                "expression, then evaluate it with whatever concentrations are in the flask right now. "
                "That number is Q. Equilibrium is the state where Q has reached K, so every "
                "concentration or pressure change is really just one question: did that change make Q "
                "bigger or smaller than K? If Q is below K the system runs forward to raise it; if Q is "
                "above K it runs backward."
            )),
            ChatMessage(role="assistant", content=(
                "Try it on your ammonia system. K = [NH3]^2 / ([N2][H2]^3). You inject extra nitrogen. "
                "Nitrogen sits in the denominator, so Q drops below K, and the system moves forward to "
                "build it back up — it shifts toward products. You did not have to recall a rule about "
                "adding reactants; you read it off the expression."
            )),
            ChatMessage(role="user", content=(
                "That does cover adding and removing things. But temperature is in my notes as a separate "
                "case, and I never understood why."
            )),
            ChatMessage(role="assistant", content=(
                "Because it genuinely is different, and this is the distinction worth keeping. "
                "Concentration and pressure changes move the system along a fixed target: K does not "
                "move, only your position relative to it. Temperature moves the target itself. K is a "
                "function of temperature, so changing it gives the system a different number to chase."
            )),
            ChatMessage(role="assistant", content=(
                "The trick for the direction: write heat into the equation as if it were a species. An "
                "exothermic reaction releases heat, so heat belongs on the product side. Heating the "
                "flask is then 'adding a product', which pushes the reaction left — and because the "
                "target has genuinely moved, K is now smaller, not merely unmet."
            )),
            ChatMessage(role="user", content=(
                "So the exam question about heating an exothermic reaction is really asking whether I "
                "know K changed, not just which way it shifted."
            )),
            ChatMessage(role="assistant", content=(
                "Precisely — and the matching trap is the catalyst question. A catalyst lowers the "
                "barrier in both directions equally, so it changes neither Q at equilibrium nor K. It "
                "gets you to the same place sooner. If an answer choice says a catalyst shifts an "
                "equilibrium, it is wrong every time."
            )),
        ],
    ),
)
