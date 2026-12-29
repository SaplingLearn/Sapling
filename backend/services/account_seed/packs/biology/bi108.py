"""Biology major seed pack: CAS BI 108 — Biology 2 (cell/molecular, genetics)."""
from __future__ import annotations

from services.account_seed.packs.biology_quiz_v2 import QUIZ_V2 as QUIZ_V2_BI108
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
# CAS BI 108 — Biology 2 (cell/molecular, genetics)
# ---------------------------------------------------------------------------

BI108 = Course(
    code="CAS BI 108",
    name="Biology 2",
    department="Biology",
    nickname="Bio 2 (Mol/Gen)",
    color="#4A7FC1",
    concepts=[
        Concept(name="Mendelian Inheritance", mastery=0.96,
                description="Segregation and independent assortment; monohybrid 3:1, dihybrid 9:3:3:1 "
                            "ratios and the testcross."),
        Concept(name="Transcription", mastery=0.83,
                description="RNA polymerase, promoters and the TATA box, 5' cap, poly-A tail and "
                            "splicing of introns in eukaryotes."),
        Concept(name="DNA Replication", mastery=0.79,
                description="Semiconservative replication (Meselson-Stahl), helicase, primase, DNA "
                            "polymerase III, leading strand and Okazaki fragments."),
        Concept(name="Translation", mastery=0.71,
                description="Ribosome A, P and E sites, tRNA anticodons, the AUG start codon and the "
                            "three stop codons."),
        Concept(name="Meiosis", mastery=0.62,
                description="Two divisions producing haploid gametes; synapsis, crossing over in "
                            "prophase I, and independent orientation in metaphase I."),
        Concept(name="Gene Regulation in Prokaryotes", mastery=0.49,
                description="The lac operon: repressor, operator, allolactose induction, and "
                            "CAP-cAMP positive control under low glucose."),
        Concept(name="Cellular Respiration", mastery=0.41,
                description="Glycolysis, pyruvate oxidation, the citric acid cycle and oxidative "
                            "phosphorylation yielding about 30-32 ATP per glucose."),
        Concept(name="Linkage and Recombination", mastery=0.27,
                description="Genes on the same chromosome; recombination frequency, map units "
                            "(centimorgans), and three-point testcross mapping."),
        Concept(name="Photosynthesis", mastery=0.16,
                description="Light reactions at photosystems II and I, the Calvin cycle, and "
                            "RuBisCO carbon fixation."),
        Concept(name="Eukaryotic Gene Regulation", mastery=0.03,
                description="Chromatin remodeling, histone acetylation, enhancers and transcription "
                            "factors, and alternative splicing."),
    ],
    edges=[
        Edge(source="DNA Replication", target="Transcription", relationship="related", strength=0.5),
        Edge(source="Transcription", target="Translation", relationship="prerequisite", strength=0.9),
        Edge(source="Transcription", target="Gene Regulation in Prokaryotes", relationship="prerequisite", strength=0.8),
        Edge(source="Gene Regulation in Prokaryotes", target="Eukaryotic Gene Regulation", relationship="builds_on", strength=0.7),
        Edge(source="Meiosis", target="Mendelian Inheritance", relationship="prerequisite", strength=0.85),
        Edge(source="Mendelian Inheritance", target="Linkage and Recombination", relationship="prerequisite", strength=0.85),
        Edge(source="Meiosis", target="Linkage and Recombination", relationship="prerequisite", strength=0.75),
        Edge(source="Cellular Respiration", target="Photosynthesis", relationship="related", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Mendelian Inheritance", delta=0.1, reason="Dihybrid cross practice set"),
        MasteryEvent(concept="Linkage and Recombination", delta=-0.1, reason="Missed gene-order question on quiz"),
        MasteryEvent(concept="Linkage and Recombination", delta=0.07, reason="Tutor walkthrough of a three-point cross"),
        MasteryEvent(concept="Transcription", delta=0.12, reason="Midterm short answer on mRNA processing"),
    ],
    categories=[
        Category(name="Exams", weight=0.60),
        Category(name="Lab Reports", weight=0.20),
        Category(name="Quizzes and Problem Sets", weight=0.20, drop_lowest=1),
    ],
    assignments=[
        Assignment(title="Weekly Quiz 1: Meiosis", category="Quizzes and Problem Sets", type="quiz",
                   due_in_days=-59, points_possible=10, points_earned=9),
        Assignment(title="Lab Report 1: Bacterial Transformation with pGLO", category="Lab Reports",
                   type="project", due_in_days=-45, points_possible=40, points_earned=35),
        Assignment(title="Weekly Quiz 2: DNA Replication", category="Quizzes and Problem Sets", type="quiz",
                   due_in_days=-41, points_possible=10, points_earned=8),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-21, points_possible=100, points_earned=78, is_midterm=True),
        Assignment(title="Problem Set: Three-Point Testcross Mapping", category="Quizzes and Problem Sets",
                   type="homework", due_in_days=-8, points_possible=25, points_earned=17),
        Assignment(title="Lab Report 2: Restriction Digest and Gel Electrophoresis", category="Lab Reports",
                   type="project", due_in_days=9, points_possible=40),
        Assignment(title="Weekly Quiz 3: The lac Operon", category="Quizzes and Problem Sets", type="quiz",
                   due_in_days=19, points_possible=10),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=42, points_possible=150),
    ],
    notes=[
        Note(
            title="Linkage mapping - how to not panic",
            tags=["genetics", "problem set"],
            concepts=["Linkage and Recombination", "Meiosis", "Mendelian Inheritance"],
            body=(
                "## Three-point testcross recipe\n\n"
                "1. **Parentals** = the two MOST frequent classes.\n"
                "2. **Double crossovers (DCO)** = the two LEAST frequent classes.\n"
                "3. Compare parentals to DCOs: the gene that is *swapped* is the **middle** gene.\n"
                "4. RF between two genes = (single COs in that interval + DCOs) / total.\n"
                "5. 1% recombination = **1 map unit (cM)**.\n\n"
                "### Why it works\n"
                "Crossing over happens between non-sister chromatids in prophase I. The farther apart two "
                "genes are, the more likely a crossover falls between them. RF maxes out at **50%**, which "
                "looks identical to independent assortment, so far-apart genes on one chromosome can look "
                "unlinked.\n\n"
                "### Coefficient of coincidence\n"
                "CoC = observed DCO / expected DCO; interference = 1 - CoC.\n\n"
                "Still confused about when to add DCOs back into each interval. Go to TA office hours "
                "Thursday."
            ),
        ),
        Note(
            title="lac operon cheat sheet",
            tags=["gene regulation", "prokaryotes"],
            concepts=["Gene Regulation in Prokaryotes", "Transcription"],
            body=(
                "## lac operon (E. coli)\n\n"
                "Genes: **lacZ** (beta-galactosidase), **lacY** (permease), **lacA** (transacetylase).\n\n"
                "| Glucose | Lactose | Repressor | CAP-cAMP | Transcription |\n"
                "|---|---|---|---|---|\n"
                "| high | absent | on operator | not bound | off |\n"
                "| high | present | released | not bound | low |\n"
                "| low | present | released | bound | **high** |\n"
                "| low | absent | on operator | bound | off |\n\n"
                "- **Negative control:** LacI repressor binds the operator. Allolactose (an isomer of "
                "lactose) binds the repressor and changes its shape so it falls off.\n"
                "- **Positive control:** low glucose -> high cAMP -> cAMP binds CAP -> CAP helps RNA "
                "polymerase bind the promoter.\n\n"
                "Mutants to remember: lacI- (constitutive), O^c (constitutive, cis-acting only), "
                "lacI^s (super-repressor, can't bind inducer)."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="bi108-syllabus.pdf",
            category="syllabus",
            summary=(
                "BI 108 Biology 2 syllabus covering cell energetics, molecular biology and genetics, "
                "with weekly quizzes, two lab reports and a cumulative final."
            ),
            concept_notes=[
                ConceptNote(name="Cellular Respiration", description="Opening unit on cell energetics, weeks 1-2."),
                ConceptNote(name="Meiosis", description="Start of the genetics unit; weekly quiz 1."),
                ConceptNote(name="DNA Replication", description="Molecular biology unit before the midterm."),
                ConceptNote(name="Gene Regulation in Prokaryotes", description="Post-midterm regulation unit, quiz 3."),
            ],
            extracted_text=(
                "BI 108 BIOLOGY 2 - Spring/Fall Offering\n"
                "Prerequisite: BI 107 or equivalent; CH 101 recommended concurrently.\n\n"
                "COURSE OVERVIEW\n"
                "Biology 2 examines life at the cellular and molecular level. Topics include cellular "
                "respiration and photosynthesis, the cell cycle and meiosis, Mendelian and chromosomal "
                "genetics, DNA replication, transcription and translation, and the regulation of gene "
                "expression in prokaryotes and eukaryotes.\n\n"
                "ASSESSMENT\n"
                "Midterm exam ......................... 25%\n"
                "Cumulative final exam ................ 35%\n"
                "Lab reports (2) ...................... 20%\n"
                "Weekly quizzes and problem sets ...... 20% (lowest dropped)\n\n"
                "LAB SCHEDULE\n"
                "Weeks 2-4: Bacterial transformation with the pGLO plasmid (GFP under the araBAD "
                "promoter; selection on LB/amp plates with and without arabinose).\n"
                "Weeks 9-11: Restriction digest of lambda DNA with EcoRI and HindIII, agarose gel "
                "electrophoresis, and fragment size estimation from a standard curve.\n\n"
                "EXPECTATIONS\n"
                "Quizzes open on Friday and close Monday at 11:59 pm. Bring a calculator and colored "
                "pencils to every discussion section; we draw a lot of chromosomes. Regrade requests "
                "must be submitted in writing within one week of an exam being returned."
            ),
        ),
        Document(
            file_name="bi108-lecture14-transcription.pdf",
            category="lecture_notes",
            summary=(
                "Lecture 14 notes on eukaryotic transcription and RNA processing: promoters, RNA "
                "polymerase II, capping, polyadenylation and splicing."
            ),
            concept_notes=[
                ConceptNote(name="Transcription", description="Initiation, elongation and termination by RNA polymerase II."),
                ConceptNote(name="Translation", description="Processed mRNA exported to the cytoplasm for translation."),
                ConceptNote(name="Eukaryotic Gene Regulation", description="Alternative splicing previewed as a regulatory step."),
            ],
            extracted_text=(
                "LECTURE 14 - TRANSCRIPTION AND RNA PROCESSING\n\n"
                "1. Transcription makes RNA from a DNA template. RNA polymerase reads the template strand "
                "3' to 5' and synthesizes RNA 5' to 3'. No primer is required.\n\n"
                "2. Eukaryotic initiation: general transcription factors (TFIID binds the TATA box about "
                "25 bp upstream of the start site) assemble the transcription initiation complex and "
                "recruit RNA polymerase II.\n\n"
                "3. Elongation proceeds at roughly 40 nucleotides per second. Termination of protein-"
                "coding genes follows the AAUAAA polyadenylation signal; the transcript is cleaved "
                "10-35 nt downstream.\n\n"
                "4. Pre-mRNA processing (all in the nucleus):\n"
                "   - 5' cap: modified guanine (7-methylguanosine) added in a 5'-to-5' linkage; protects "
                "from degradation and helps ribosome binding.\n"
                "   - Poly-A tail: 50-250 adenines added by poly-A polymerase.\n"
                "   - Splicing: the spliceosome (snRNPs) removes introns and joins exons. One gene can "
                "yield several proteins through alternative splicing (e.g. ~38,000 possible Dscam "
                "isoforms in Drosophila).\n\n"
                "Exam tip: know which processing steps are absent in bacteria (all three) and why "
                "bacterial transcription and translation can be coupled."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="DNA Replication", front="What did the Meselson-Stahl experiment show?",
                  back="DNA replication is semiconservative: after one round in 14N, all DNA was hybrid 15N/14N density."),
        Flashcard(concept="DNA Replication", front="Leading vs lagging strand",
                  back="Leading is synthesized continuously toward the fork; lagging is made in Okazaki fragments "
                       "away from it and joined by DNA ligase."),
        Flashcard(concept="Translation", front="Three stop codons",
                  back="UAA, UAG, UGA."),
        Flashcard(concept="Gene Regulation in Prokaryotes", front="What binds the lac repressor to induce the operon?",
                  back="Allolactose, an isomer of lactose, which changes the repressor's shape so it leaves the operator."),
        Flashcard(concept="Linkage and Recombination", front="How many map units does 12% recombination correspond to?",
                  back="12 map units (12 cM)."),
        Flashcard(concept="Mendelian Inheritance", front="Dihybrid cross phenotypic ratio",
                  back="9:3:3:1 for two unlinked genes, each with complete dominance."),
        Flashcard(concept="Cellular Respiration", front="Net ATP from glycolysis",
                  back="2 ATP (4 made, 2 invested) plus 2 NADH per glucose."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Linkage and Recombination", "Cellular Respiration", "Gene Regulation in Prokaryotes", "Translation", "DNA Replication"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Inheritance", concepts=["Mendelian Inheritance", "Meiosis", "Linkage and Recombination"]),
        Unit(name="The central dogma", concepts=["DNA Replication", "Transcription", "Translation", "Gene Regulation in Prokaryotes", "Eukaryotic Gene Regulation"]),
        Unit(name="Cell energetics", concepts=["Cellular Respiration", "Photosynthesis"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        exam_concepts=["Cellular Respiration", "Photosynthesis", "Meiosis", "Mendelian Inheritance", "Linkage and Recombination", "DNA Replication", "Transcription", "Translation"],
        overview=(
            "The midterm covers energetics through translation: respiration and photosynthesis, meiosis, "
            "Mendelian genetics and the central dogma. Linkage mapping is the heaviest calculation "
            "section, so drill three-point crosses before anything else."
        ),
        topics=[
            StudyGuideTopic(
                name="Chromosomal genetics",
                importance="Pedigree and mapping problems carry the most points on the exam.",
                concepts=["Meiosis I vs meiosis II", "Independent assortment vs linkage",
                          "Recombination frequency and map units", "Finding the middle gene from DCO classes"],
            ),
            StudyGuideTopic(
                name="The central dogma",
                importance="Expect a long-answer question tracing a gene from DNA to protein.",
                concepts=["Semiconservative replication and fork enzymes", "Eukaryotic RNA processing",
                          "Codon reading and the genetic code", "Ribosome A, P and E sites"],
            ),
            StudyGuideTopic(
                name="Cell energetics",
                importance="Multiple-choice questions frequently compare respiration and photosynthesis.",
                concepts=["Where each stage of respiration happens", "Chemiosmosis and ATP synthase",
                          "Light reactions vs Calvin cycle"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Transcription", difficulty="medium", days_ago=33, correct=[0, 1, 3],
            questions=[
                QuizQuestion(
                    question="Which enzyme transcribes protein-coding genes in eukaryotes?",
                    options=["RNA polymerase II", "RNA polymerase I", "DNA polymerase III", "Primase"],
                    correct_answer="RNA polymerase II",
                    explanation="Pol II transcribes mRNA; Pol I makes most rRNA and Pol III makes tRNA."),
                QuizQuestion(
                    question="Which of these modifications is NOT made to eukaryotic pre-mRNA?",
                    options=["Addition of a 3' poly-T tail", "5' cap", "Splicing out introns", "3' poly-A tail"],
                    correct_answer="Addition of a 3' poly-T tail",
                    explanation="RNA has uracil, not thymine; the tail is poly-A."),
                QuizQuestion(
                    question="In which direction is RNA synthesized?",
                    options=["5' to 3'", "3' to 5'", "Both directions", "It depends on the strand"],
                    correct_answer="5' to 3'",
                    explanation="All nucleic acid polymerases add nucleotides to the 3' OH, so synthesis runs 5' to 3'."),
                QuizQuestion(
                    question="Alternative splicing allows one gene to:",
                    options=["Encode multiple protein isoforms", "Skip transcription",
                             "Be replicated twice", "Avoid the 5' cap"],
                    correct_answer="Encode multiple protein isoforms",
                    explanation="Different exon combinations yield different mature mRNAs from one gene."),
            ],
        ),
        QuizAttempt(
            concept="Linkage and Recombination", difficulty="hard", days_ago=14, state="abandoned", correct=[2],
            questions=[
                QuizQuestion(
                    question="In a three-point testcross, the two least frequent phenotypic classes are:",
                    options=["Double crossovers", "Parentals", "Single crossovers", "Non-recombinants"],
                    correct_answer="Double crossovers",
                    explanation="Two simultaneous crossovers are the least likely event."),
                QuizQuestion(
                    question="Parentals are ABC and abc; double crossovers are AbC and aBc. Which gene is in the middle?",
                    options=["B", "A", "C", "Cannot be determined"],
                    correct_answer="B",
                    explanation="Only B is swapped relative to the parentals, so B lies between A and C."),
                QuizQuestion(
                    question="Two genes show 50% recombination. This means they:",
                    options=["Assort independently as far as the cross can tell",
                             "Are tightly linked", "Are 100 map units apart exactly", "Are on the Y chromosome"],
                    correct_answer="Assort independently as far as the cross can tell",
                    explanation="50% RF is the maximum and is indistinguishable from unlinked genes."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Three-point cross walkthrough",
        topic="Linkage and Recombination",
        mode="socratic",
        summary_bullets=[
            "Identify parentals (most frequent) and double crossovers (least frequent) first.",
            "The allele that differs between parentals and DCOs marks the middle gene.",
            "Each interval's RF counts its single crossovers plus the double crossovers.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "For problem 4 on the mapping set I have 8 classes from a testcross with 1000 offspring. "
                "I don't know where to start.")),
            ChatMessage(role="assistant", content=(
                "Start by sorting the eight classes by count. Which two are the largest and which two are "
                "the smallest? Those pairs tell you the parental and double-crossover genotypes.")),
            ChatMessage(role="user", content=(
                "Largest are v+ cv pr (380) and v cv+ pr+ (365). Smallest are v cv pr (8) and v+ cv+ pr+ (12).")),
            ChatMessage(role="assistant", content=(
                "Good. Now line a parental up against a DCO: v+ cv pr vs v+ cv+ pr+. Change one gene at a "
                "time in the parental. Which single swap turns the parental into a DCO class?")),
            ChatMessage(role="user", content=(
                "Hmm, if I only swap v I get v cv pr, which is a DCO. So v is in the middle?")),
            ChatMessage(role="assistant", content=(
                "Yes, the order is cv - v - pr. For each distance, add the single crossovers in that interval "
                "to the 20 double crossovers, divide by 1000, and multiply by 100 to get map units. Try the "
                "cv-v interval and tell me what you get.")),
        ],
    ),
    # Quiz v2 frames (docs/design/quiz-v2-takeover.md §5e): six sessions, all 26
    # question types and the learner state that makes four concepts due.
    quiz_v2=QUIZ_V2_BI108,
)
