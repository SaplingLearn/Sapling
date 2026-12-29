"""Biology major seed pack: CAS BI 107 — Biology 1 (evolution, ecology, organismal)."""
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
# CAS BI 107 — Biology 1 (evolution, ecology, organismal)
# ---------------------------------------------------------------------------

BI107 = Course(
    code="CAS BI 107",
    name="Biology 1",
    department="Biology",
    nickname="Bio 1 (Evo/Eco)",
    color="#2E8B57",
    concepts=[
        Concept(name="Natural Selection", mastery=0.96,
                description="Differential survival and reproduction of heritable variants; the Grants' "
                            "Geospiza fortis beak-depth shift after the 1977 Daphne Major drought."),
        Concept(name="Phylogenetics", mastery=0.79,
                description="Reading and building evolutionary trees: clades, synapomorphies, "
                            "monophyletic vs paraphyletic groups, and maximum parsimony."),
        Concept(name="Population Ecology", mastery=0.82,
                description="Exponential vs logistic growth (dN/dt = rN(1 - N/K)), carrying capacity, "
                            "and r- vs K-selected life histories."),
        Concept(name="Genetic Drift", mastery=0.66,
                description="Random change in allele frequencies, strongest in small populations; "
                            "bottlenecks (northern elephant seals) and founder effects."),
        Concept(name="Speciation", mastery=0.57,
                description="Allopatric vs sympatric speciation and the prezygotic/postzygotic barriers "
                            "that keep species reproductively isolated."),
        Concept(name="Community Interactions", mastery=0.48,
                description="Competition, predation, mutualism; Gause's competitive exclusion, Connell's "
                            "barnacles, and Paine's Pisaster keystone experiment."),
        Concept(name="Hardy-Weinberg Equilibrium", mastery=0.34,
                description="The null model p^2 + 2pq + q^2 = 1 for a non-evolving population and the "
                            "five assumptions it requires."),
        Concept(name="Ecosystem Energy Flow", mastery=0.21,
                description="Gross vs net primary production, trophic levels, and the roughly 10% "
                            "transfer efficiency between them."),
        Concept(name="Plant Form and Function", mastery=0.05,
                description="Xylem and phloem transport, transpiration and the cohesion-tension "
                            "mechanism, stomatal regulation."),
    ],
    edges=[
        Edge(source="Hardy-Weinberg Equilibrium", target="Genetic Drift", relationship="prerequisite", strength=0.8),
        Edge(source="Hardy-Weinberg Equilibrium", target="Natural Selection", relationship="related", strength=0.6),
        Edge(source="Natural Selection", target="Speciation", relationship="prerequisite", strength=0.85),
        Edge(source="Genetic Drift", target="Speciation", relationship="builds_on", strength=0.6),
        Edge(source="Speciation", target="Phylogenetics", relationship="related", strength=0.7),
        Edge(source="Population Ecology", target="Community Interactions", relationship="prerequisite", strength=0.8),
        Edge(source="Community Interactions", target="Ecosystem Energy Flow", relationship="builds_on", strength=0.65),
        Edge(source="Plant Form and Function", target="Ecosystem Energy Flow", relationship="related", strength=0.4),
    ],
    mastery_events=[
        MasteryEvent(concept="Natural Selection", delta=0.15, reason="Scored 4/4 on the natural selection quiz"),
        MasteryEvent(concept="Hardy-Weinberg Equilibrium", delta=-0.08, reason="Missed carrier-frequency questions on quiz"),
        MasteryEvent(concept="Hardy-Weinberg Equilibrium", delta=0.06, reason="Tutor session on 2pq carrier frequency"),
        MasteryEvent(concept="Population Ecology", delta=0.12, reason="Duckweed logistic growth lab write-up"),
        MasteryEvent(concept="Phylogenetics", delta=0.1, reason="Problem Set 2 on tree reading"),
    ],
    categories=[
        Category(name="Exams", weight=0.55),
        Category(name="Lab Reports", weight=0.25),
        Category(name="Problem Sets", weight=0.20, drop_lowest=1),
    ],
    assignments=[
        Assignment(title="Problem Set 1: Hardy-Weinberg Calculations", category="Problem Sets",
                   type="homework", due_in_days=-27, points_possible=20, points_earned=15.5),
        Assignment(title="Lab Report 1: Bean Beetle Host Preference", category="Lab Reports",
                   type="project", due_in_days=-17, points_possible=50, points_earned=44),
        Assignment(title="Problem Set 2: Reading Phylogenetic Trees", category="Problem Sets",
                   type="homework", due_in_days=-8, points_possible=20, points_earned=19),
        Assignment(title="Midterm Exam 1", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="Lab Report 2: Logistic Growth in Duckweed", category="Lab Reports",
                   type="project", due_in_days=20, points_possible=50),
        Assignment(title="Problem Set 3: Trophic Efficiency", category="Problem Sets",
                   type="homework", due_in_days=34, points_possible=20),
        Assignment(title="Lab Report 3: Transpiration Rates", category="Lab Reports",
                   type="project", due_in_days=48, points_possible=50),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=71, points_possible=150),
    ],
    notes=[
        Note(
            title="Hardy-Weinberg: the null model",
            tags=["evolution", "population genetics", "exam 1"],
            concepts=["Hardy-Weinberg Equilibrium", "Genetic Drift", "Natural Selection"],
            body=(
                "## Hardy-Weinberg = what happens when *nothing* happens\n\n"
                "- Allele freqs: **p + q = 1**\n"
                "- Genotype freqs: **p^2 + 2pq + q^2 = 1** (AA, Aa, aa)\n\n"
                "### The 5 assumptions (if any break, the population is evolving)\n"
                "1. No mutation\n"
                "2. Random mating\n"
                "3. No natural selection\n"
                "4. Very large population (no drift)\n"
                "5. No gene flow\n\n"
                "### How to actually solve problems\n"
                "Always start from the **homozygous recessive** class, because it's the only phenotype "
                "where you know the genotype. If 1 in 2,500 newborns has cystic fibrosis, q^2 = 0.0004, "
                "so q = 0.02 and p = 0.98. Carriers = 2pq = 2(0.98)(0.02) = 0.039, about 1 in 25.\n\n"
                "**My mistake on PS1:** I took the square root of the *dominant* phenotype frequency. "
                "That frequency is p^2 + 2pq, not p^2, so the root is meaningless.\n\n"
                "Prof said: HW is a **null hypothesis**. A chi-square test against HW expectations tells "
                "you *that* something is evolving, not *which* mechanism."
            ),
        ),
        Note(
            title="Community ecology: Connell & Paine",
            tags=["ecology", "experiments"],
            concepts=["Community Interactions", "Population Ecology"],
            body=(
                "## Two field experiments to know cold\n\n"
                "**Connell (1961), Scottish rocky intertidal**\n"
                "- *Chthamalus* lives high on the rocks, *Semibalanus* lower down.\n"
                "- Removing *Semibalanus* let *Chthamalus* settle and survive lower.\n"
                "- So Chthamalus's **fundamental niche > realized niche**; competition sets the lower "
                "limit, desiccation sets the upper limit of Semibalanus.\n\n"
                "**Paine (1966), Makah Bay, Washington**\n"
                "- Removed the sea star *Pisaster ochraceus* from plots.\n"
                "- Mussels (*Mytilus*) took over; species richness dropped from 15 to 8.\n"
                "- Pisaster = **keystone species**: its effect is far larger than its biomass.\n\n"
                "### Link to logistic growth\n"
                "Competition effectively lowers K for each species. Lotka-Volterra competition just "
                "adds an alpha term to the logistic equation.\n\n"
                "TODO: re-read the textbook section on character displacement before the final."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="bi107-syllabus.pdf",
            category="syllabus",
            summary=(
                "Course syllabus for BI 107 Biology 1: evolution, ecology and organismal biology, "
                "with grading weights, the lab schedule and exam dates."
            ),
            concept_notes=[
                ConceptNote(name="Natural Selection", description="Weeks 1-3 open the course with Darwin and the evidence for selection."),
                ConceptNote(name="Hardy-Weinberg Equilibrium", description="Population genetics unit, tested on Midterm 1."),
                ConceptNote(name="Population Ecology", description="Ecology half begins week 8 with population growth models."),
                ConceptNote(name="Plant Form and Function", description="Organismal unit in the final three weeks."),
            ],
            extracted_text=(
                "BI 107 BIOLOGY 1 - Fall Semester\n"
                "Lectures: Tues/Thurs 9:30-10:45, Metcalf Science Center\n\n"
                "COURSE DESCRIPTION\n"
                "An introduction to the principles of evolution, ecology and organismal biology. "
                "We begin with the mechanisms of evolution (natural selection, genetic drift, gene "
                "flow, mutation) and the population genetics used to detect them, then turn to "
                "speciation and phylogenetic reconstruction. The second half of the course covers "
                "population, community and ecosystem ecology, and closes with plant form and function.\n\n"
                "GRADING\n"
                "Exams (Midterm 1 and cumulative Final) ........ 55%\n"
                "Laboratory reports (3) ......................... 25%\n"
                "Problem sets (lowest score dropped) ............ 20%\n\n"
                "LABORATORY\n"
                "Lab attendance is mandatory. Lab 1: host preference in the bean beetle Callosobruchus "
                "maculatus. Lab 2: logistic growth of duckweed (Lemna minor) populations. Lab 3: "
                "measuring transpiration with a potometer. Reports are due one week after the final "
                "session of each lab and must follow the scientific-paper format posted on Blackboard.\n\n"
                "POLICIES\n"
                "Late work loses 10% per day. Make-up exams require documentation from the Dean of "
                "Students. Office hours: Wednesdays 2-4 pm, BRB room 213."
            ),
        ),
        Document(
            file_name="bi107-lecture09-speciation.pdf",
            category="lecture_notes",
            summary=(
                "Lecture 9 slides on speciation: the biological species concept, reproductive barriers, "
                "and allopatric vs sympatric speciation with case studies."
            ),
            concept_notes=[
                ConceptNote(name="Speciation", description="Biological species concept and its limits for asexual and fossil taxa."),
                ConceptNote(name="Genetic Drift", description="Drift in small isolated populations accelerates divergence."),
                ConceptNote(name="Natural Selection", description="Divergent selection drives both allopatric and sympatric splits."),
                ConceptNote(name="Phylogenetics", description="Sister species identified on trees as the two tips of one node."),
            ],
            extracted_text=(
                "LECTURE 9 - HOW NEW SPECIES FORM\n\n"
                "Biological species concept (Mayr): a species is a group of populations whose members "
                "can interbreed in nature and produce viable, fertile offspring. Limitations: does not "
                "apply to asexual organisms or fossils; hybridization blurs boundaries (e.g. grizzly x "
                "polar bear hybrids).\n\n"
                "Reproductive barriers\n"
                "PREZYGOTIC: habitat isolation, temporal isolation (Rana aurora vs R. boylii breeding "
                "seasons), behavioral isolation (blue-footed booby courtship), mechanical isolation, "
                "gametic isolation (sea urchin bindin proteins).\n"
                "POSTZYGOTIC: reduced hybrid viability, reduced hybrid fertility (mule: 63 chromosomes, "
                "meiosis fails), hybrid breakdown.\n\n"
                "Allopatric speciation: a geographic barrier splits a population; drift and divergent "
                "selection act independently. Example: snapping shrimp (Alpheus) on either side of the "
                "Isthmus of Panama, ~3 million years.\n\n"
                "Sympatric speciation: divergence without geographic separation. Example: the apple "
                "maggot fly Rhagoletis pomonella, host shift from hawthorn to apple in the 1800s; "
                "mating occurs on the host fruit, so host choice is also mate choice. Polyploidy in "
                "plants can produce a new species in a single generation.\n\n"
                "Clicker Q: Which barrier is postzygotic? (answer: hybrid sterility)"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Hardy-Weinberg Equilibrium", front="Five assumptions of Hardy-Weinberg equilibrium",
                  back="No mutation, random mating, no selection, very large population (no drift), no gene flow."),
        Flashcard(concept="Genetic Drift", front="Bottleneck effect vs founder effect",
                  back="Bottleneck: a population shrinks drastically (elephant seals). Founder: a few individuals "
                       "colonize a new area (Amish polydactyly). Both are forms of genetic drift."),
        Flashcard(concept="Population Ecology", front="Logistic growth equation",
                  back="dN/dt = rN(1 - N/K); growth is fastest at N = K/2 and stops at carrying capacity K."),
        Flashcard(concept="Phylogenetics", front="What is a synapomorphy?",
                  back="A shared derived character that defines a clade, e.g. feathers for birds."),
        Flashcard(concept="Community Interactions", front="Keystone species (Paine 1966)",
                  back="Pisaster ochraceus: removing it let mussels monopolize the rocks and species richness fell."),
        Flashcard(concept="Community Interactions", front="Fundamental vs realized niche",
                  back="Fundamental = where a species could live; realized = where it actually lives given "
                       "competitors (Connell's Chthamalus)."),
        Flashcard(concept="Ecosystem Energy Flow", front="Approximate energy transfer efficiency between trophic levels",
                  back="About 10%; the rest is lost mostly as heat from respiration and as undigested material."),
        Flashcard(concept="Speciation", front="Example of sympatric speciation",
                  back="Rhagoletis pomonella host races on hawthorn vs apple; also plant polyploidy."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam 1 review", concepts=["Phylogenetics", "Hardy-Weinberg Equilibrium", "Speciation", "Genetic Drift"],
                exam="Midterm Exam 1", days_ago=2),
        CardSet(name="Weak spots", concepts=["Ecosystem Energy Flow", "Hardy-Weinberg Equilibrium", "Community Interactions"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Evolution", concepts=["Natural Selection", "Genetic Drift", "Hardy-Weinberg Equilibrium", "Speciation", "Phylogenetics"]),
        Unit(name="Ecology and plants", concepts=["Population Ecology", "Community Interactions", "Ecosystem Energy Flow", "Plant Form and Function"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        exam_concepts=["Natural Selection", "Genetic Drift", "Hardy-Weinberg Equilibrium", "Speciation", "Phylogenetics"],
        overview=(
            "Midterm 1 covers the evolution half of the course: the mechanisms of evolution, Hardy-"
            "Weinberg calculations, speciation and phylogenetics. Expect roughly a third of points from "
            "calculation problems, so practice HW problems until starting from q^2 is automatic."
        ),
        topics=[
            StudyGuideTopic(
                name="Mechanisms of evolution",
                importance="Every short-answer question asks you to name which mechanism explains an observed change.",
                concepts=["Natural selection modes: directional, stabilizing, disruptive",
                          "Genetic drift: bottleneck and founder effects",
                          "Gene flow homogenizes populations",
                          "The Grants' Galapagos finch data"],
            ),
            StudyGuideTopic(
                name="Hardy-Weinberg calculations",
                importance="The professor said at least two exam problems will require HW math.",
                concepts=["Start from the homozygous recessive frequency (q^2)",
                          "Carrier frequency = 2pq",
                          "Chi-square test against HW expectations",
                          "Which violated assumption explains a deviation"],
            ),
            StudyGuideTopic(
                name="Speciation and phylogenies",
                importance="Tree-reading questions are quick points if you can identify clades correctly.",
                concepts=["Prezygotic vs postzygotic barriers",
                          "Allopatric vs sympatric speciation examples",
                          "Monophyletic, paraphyletic and polyphyletic groups",
                          "Rotating nodes does not change relationships"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Natural Selection", difficulty="medium", days_ago=41, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(
                    question="After the 1977 drought on Daphne Major, mean beak depth in Geospiza fortis increased. This is an example of:",
                    options=["Directional selection", "Stabilizing selection", "Disruptive selection", "Genetic drift"],
                    correct_answer="Directional selection",
                    explanation="Large, hard seeds dominated, so birds with deeper beaks survived; the mean shifted in one direction."),
                QuizQuestion(
                    question="Which of the following is required for natural selection to cause evolution?",
                    options=["Heritable variation in a trait affecting fitness", "A very large population",
                             "Random mating", "A new mutation every generation"],
                    correct_answer="Heritable variation in a trait affecting fitness",
                    explanation="Selection acts on phenotypes, but only heritable variation passes to the next generation."),
                QuizQuestion(
                    question="Human birth weight, where very small and very large babies have higher mortality, illustrates:",
                    options=["Stabilizing selection", "Directional selection", "Sexual selection", "Founder effect"],
                    correct_answer="Stabilizing selection",
                    explanation="Selection against both extremes keeps the mean and narrows the variance."),
                QuizQuestion(
                    question="Fitness in evolutionary biology is best measured by:",
                    options=["Relative reproductive success", "Physical strength", "Lifespan", "Body size"],
                    correct_answer="Relative reproductive success",
                    explanation="Fitness is the contribution of offspring to the next generation relative to others."),
            ],
        ),
        QuizAttempt(
            concept="Hardy-Weinberg Equilibrium", difficulty="hard", days_ago=22, correct=[0, 3],
            questions=[
                QuizQuestion(
                    question="In a population in HW equilibrium, 16% of individuals show the recessive phenotype. What is q?",
                    options=["0.4", "0.16", "0.84", "0.6"],
                    correct_answer="0.4",
                    explanation="q^2 = 0.16, so q = 0.4."),
                QuizQuestion(
                    question="Using the same population (16% recessive), what fraction are heterozygous carriers?",
                    options=["0.48", "0.24", "0.36", "0.60"],
                    correct_answer="0.48",
                    explanation="p = 0.6, q = 0.4, so 2pq = 2(0.6)(0.4) = 0.48."),
                QuizQuestion(
                    question="Cystic fibrosis affects about 1 in 2,500 births. Approximately how common are carriers?",
                    options=["1 in 25", "1 in 50", "1 in 100", "1 in 1,250"],
                    correct_answer="1 in 25",
                    explanation="q = 0.02, p = 0.98, 2pq is about 0.039, roughly 1 in 25."),
                QuizQuestion(
                    question="A small island population deviates from HW expectations with no selection detected. The most likely cause is:",
                    options=["Genetic drift", "Random mating", "A large effective population size", "No gene flow"],
                    correct_answer="Genetic drift",
                    explanation="Small populations violate the 'very large population' assumption, so drift changes allele frequencies."),
            ],
        ),
        QuizAttempt(
            concept="Population Ecology", difficulty="easy", days_ago=0, state="open", correct=[0, 1, 2],
            questions=[
                QuizQuestion(
                    question="In the logistic model, population growth rate (dN/dt) is highest when N equals:",
                    options=["K/2", "K", "0", "2K"],
                    correct_answer="K/2",
                    explanation="rN(1 - N/K) is maximized at N = K/2."),
                QuizQuestion(
                    question="Which trait is typical of an r-selected species?",
                    options=["Many small offspring with little parental care", "Long lifespan",
                             "Late reproduction", "Few large offspring"],
                    correct_answer="Many small offspring with little parental care",
                    explanation="r-selected species maximize reproductive rate in unstable environments."),
                QuizQuestion(
                    question="What does K represent in the logistic growth equation?",
                    options=["Carrying capacity", "Per capita growth rate", "Initial population size", "Mortality rate"],
                    correct_answer="Carrying capacity",
                    explanation="K is the maximum population size the environment can sustain."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="HW carrier frequency practice",
        topic="Hardy-Weinberg Equilibrium",
        mode="socratic",
        summary_bullets=[
            "Always start Hardy-Weinberg problems from the homozygous recessive frequency, q^2.",
            "Carrier frequency is 2pq, which is much larger than q^2 for rare alleles.",
            "Taking the square root of the dominant phenotype frequency is a common mistake.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I keep getting HW problems wrong. If 1 in 10,000 people has PKU, how many are carriers? "
                "I did sqrt(9999/10000) and got p = 0.99995 and that seems off.")),
            ChatMessage(role="assistant", content=(
                "Good instinct that it seems off. The 9,999 unaffected people include two genotypes. Which "
                "genotypes are they, and what HW terms describe them?")),
            ChatMessage(role="user", content=(
                "Oh, AA and Aa. So that's p^2 + 2pq, not just p^2. So I can't square-root it.")),
            ChatMessage(role="assistant", content=(
                "Exactly. The only phenotype class with a single genotype is the affected one, aa. So "
                "q^2 = 1/10,000 = 0.0001. What are q and p, and what is 2pq?")),
            ChatMessage(role="user", content="q = 0.01, p = 0.99, so 2pq = 2 x 0.99 x 0.01 = 0.0198. About 1 in 50?"),
            ChatMessage(role="assistant", content=(
                "Right: about 2%, or 1 in 50, are carriers, while only 1 in 10,000 is affected. That gap is "
                "why rare recessive alleles hide mostly in heterozygotes, and why selection against the "
                "affected phenotype removes them so slowly. Try the cystic fibrosis version (1 in 2,500) on "
                "your own next and check whether you get roughly 1 in 25.")),
        ],
    ),
)
