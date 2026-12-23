"""Biology major seed pack: CAS BI 203 — Cell Biology."""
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
# CAS BI 203 — Cell Biology
# ---------------------------------------------------------------------------

BI203 = Course(
    code="CAS BI 203",
    name="Cell Biology",
    department="Biology",
    nickname="Cell Bio",
    color="#8E6CC9",
    concepts=[
        Concept(name="Membrane Structure", mastery=0.96,
                description="The fluid mosaic model: phospholipid bilayer, cholesterol, integral and "
                            "peripheral proteins, and membrane asymmetry."),
        Concept(name="Membrane Transport", mastery=0.76,
                description="Channels, carriers and pumps; the Na+/K+ ATPase (3 Na+ out, 2 K+ in) and "
                            "secondary active transport like the Na+/glucose symporter."),
        Concept(name="Cytoskeleton", mastery=0.61,
                description="Actin filaments, microtubules and intermediate filaments; dynamic instability "
                            "and the motor proteins kinesin, dynein and myosin."),
        Concept(name="Endomembrane System", mastery=0.55,
                description="Co-translational import into the ER via signal sequence and SRP, glycosylation, "
                            "and sorting signals like KDEL and mannose-6-phosphate."),
        Concept(name="Mitochondria and Oxidative Phosphorylation", mastery=0.5,
                description="Electron transport chain complexes, the proton-motive force and ATP synthase "
                            "as a rotary motor."),
        Concept(name="Cell Signaling (GPCRs)", mastery=0.36,
                description="G-protein-coupled receptors, Gs/Gi/Gq, adenylyl cyclase, cAMP and PKA, and "
                            "signal termination."),
        Concept(name="Vesicle Trafficking", mastery=0.29,
                description="COPII, COPI and clathrin coats, Rab GTPases, and SNARE-mediated fusion."),
        Concept(name="Receptor Tyrosine Kinases", mastery=0.18,
                description="Ligand-induced dimerization, autophosphorylation, SH2-domain adaptors (Grb2) "
                            "and the Ras-MAPK cascade."),
        Concept(name="Cell Cycle Regulation", mastery=0.07,
                description="Cyclins and CDKs, the G1/S, G2/M and spindle assembly checkpoints, and p53."),
        Concept(name="Apoptosis", mastery=0.0,
                description="Programmed cell death via caspases; intrinsic (cytochrome c) and extrinsic "
                            "(death receptor) pathways."),
    ],
    edges=[
        Edge(source="Membrane Structure", target="Membrane Transport", relationship="prerequisite", strength=0.9),
        Edge(source="Membrane Transport", target="Mitochondria and Oxidative Phosphorylation", relationship="related", strength=0.55),
        Edge(source="Endomembrane System", target="Vesicle Trafficking", relationship="prerequisite", strength=0.85),
        Edge(source="Cytoskeleton", target="Vesicle Trafficking", relationship="related", strength=0.5),
        Edge(source="Cell Signaling (GPCRs)", target="Receptor Tyrosine Kinases", relationship="related", strength=0.65),
        Edge(source="Receptor Tyrosine Kinases", target="Cell Cycle Regulation", relationship="builds_on", strength=0.6),
        Edge(source="Cell Cycle Regulation", target="Apoptosis", relationship="related", strength=0.6),
        Edge(source="Membrane Structure", target="Cell Signaling (GPCRs)", relationship="prerequisite", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Membrane Transport", delta=0.11, reason="Problem Set 1 on pumps and transporters"),
        MasteryEvent(concept="Endomembrane System", delta=0.08, reason="Palade pulse-chase journal club"),
        MasteryEvent(concept="Receptor Tyrosine Kinases", delta=-0.07, reason="Missed Ras activation question on quiz"),
        MasteryEvent(concept="Cell Signaling (GPCRs)", delta=0.09, reason="Tutor session on the Gs-cAMP pathway"),
    ],
    categories=[
        Category(name="Exams", weight=0.65),
        Category(name="Problem Sets", weight=0.20),
        Category(name="Journal Club", weight=0.15),
    ],
    assignments=[
        Assignment(title="Problem Set 1: Membranes and Transport", category="Problem Sets", type="homework",
                   due_in_days=-43, points_possible=30, points_earned=27),
        Assignment(title="Journal Club 1: Palade's Pulse-Chase Experiment", category="Journal Club",
                   type="reading", due_in_days=-30, points_possible=20, points_earned=18),
        Assignment(title="Problem Set 2: Protein Sorting", category="Problem Sets", type="homework",
                   due_in_days=-22, points_possible=30, points_earned=22),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-6, points_possible=100, points_earned=74, is_midterm=True),
        Assignment(title="Journal Club 2: Rodbell and Gilman on G Proteins", category="Journal Club",
                   type="reading", due_in_days=9, points_possible=20),
        Assignment(title="Problem Set 3: Signal Transduction", category="Problem Sets", type="homework",
                   due_in_days=20, points_possible=30),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=56, points_possible=150),
    ],
    notes=[
        Note(
            title="Protein sorting - where does it go?",
            tags=["endomembrane", "midterm"],
            concepts=["Endomembrane System", "Vesicle Trafficking"],
            body=(
                "## Default path: ER -> Golgi -> plasma membrane (secretion)\n\n"
                "1. **Signal sequence** (N-terminal, hydrophobic) emerges from the ribosome.\n"
                "2. **SRP** binds it, pauses translation, docks at the SRP receptor on the ER.\n"
                "3. Ribosome hands off to the **Sec61 translocon**; signal peptidase cleaves the signal.\n"
                "4. N-linked glycosylation on Asn in the ER lumen.\n\n"
                "### Sorting signals to memorize\n"
                "- **KDEL** (C-terminal) -> retrieved back to ER by COPI vesicles\n"
                "- **Mannose-6-phosphate** -> lysosome (added in cis Golgi; recognized by M6P receptor "
                "in trans Golgi). I-cell disease = no M6P tag, enzymes get secreted.\n"
                "- **NLS** (Lys/Arg-rich) -> nucleus through nuclear pores, no vesicles\n"
                "- Mitochondrial targeting = amphipathic N-terminal helix, TOM/TIM complexes\n\n"
                "### Coats (still mixing these up)\n"
                "COPII: ER -> Golgi. COPI: Golgi -> ER (retrograde). Clathrin: plasma membrane and trans "
                "Golgi (endocytosis, lysosomal sorting)."
            ),
        ),
        Note(
            title="Journal club: Palade pulse-chase",
            tags=["experiments", "journal club"],
            concepts=["Endomembrane System", "Vesicle Trafficking"],
            body=(
                "## Jamieson & Palade (1967), guinea pig pancreatic acinar cells\n\n"
                "**Question:** what route do secreted proteins take through the cell?\n\n"
                "**Method:** a short *pulse* of radioactive 3H-leucine, then a *chase* with unlabeled "
                "leucine. Fix cells at time points and do EM autoradiography to see where the silver "
                "grains sit.\n\n"
                "**Results (approx):**\n"
                "- 3 min: label over the rough ER\n"
                "- 20 min: Golgi\n"
                "- 120 min: zymogen (secretory) granules near the apical membrane\n\n"
                "**Why it matters:** first direct evidence for the secretory pathway as an ordered route. "
                "Palade shared the 1974 Nobel Prize.\n\n"
                "My discussion question: why use a short pulse? -> so you follow one cohort of proteins "
                "moving together; a long label would light up every compartment at once."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="bi203-syllabus.pdf",
            category="syllabus",
            summary=(
                "BI 203 Cell Biology syllabus: membranes, organelles and protein sorting before the midterm; "
                "signaling, the cell cycle and cell death after, plus journal club expectations."
            ),
            concept_notes=[
                ConceptNote(name="Membrane Structure", description="First unit, weeks 1-2."),
                ConceptNote(name="Endomembrane System", description="Core midterm topic; problem set 2."),
                ConceptNote(name="Cell Signaling (GPCRs)", description="Post-midterm signaling unit and journal club 2."),
                ConceptNote(name="Apoptosis", description="Closing lectures on cell death."),
            ],
            extracted_text=(
                "BI 203 CELL BIOLOGY\n"
                "Prerequisites: BI 108 and CH 101 (CH 102 recommended)\n"
                "Text: Alberts et al., Molecular Biology of the Cell, 7th ed.\n\n"
                "OVERVIEW\n"
                "This course examines how eukaryotic cells are organized and how they work. Part I: "
                "membranes, transport and bioenergetics. Part II: intracellular compartments, protein "
                "sorting and vesicular traffic. Part III: the cytoskeleton. Part IV: cell signaling, the "
                "cell cycle and programmed cell death. Throughout, we emphasize the classic experiments "
                "that established what we know.\n\n"
                "GRADING\n"
                "Midterm exam 25% | Final exam 40% | Problem sets (3) 20% | Journal club 15%\n\n"
                "JOURNAL CLUB\n"
                "Twice this semester you will read a landmark paper and submit a two-page analysis of its "
                "question, approach, key figure and limitations, then discuss it in section. Paper 1: "
                "Jamieson and Palade (1967), intracellular transport of secretory proteins. Paper 2: "
                "selections from Rodbell and Gilman on the discovery of G proteins.\n\n"
                "POLICIES\n"
                "Problem sets are due at the start of Friday discussion. You may discuss problems with "
                "classmates, but the written answers must be your own. Exams are closed book; the final "
                "is cumulative with emphasis on Parts III and IV."
            ),
        ),
        Document(
            file_name="bi203-lecture07-membrane-transport.pdf",
            category="lecture_notes",
            summary=(
                "Lecture 7 notes on membrane transport: passive vs active transport, ion channels, "
                "the Na+/K+ pump and secondary active transport in the intestinal epithelium."
            ),
            concept_notes=[
                ConceptNote(name="Membrane Transport", description="Classes of transport proteins and the energy behind each."),
                ConceptNote(name="Membrane Structure", description="Why the bilayer is impermeable to ions."),
                ConceptNote(name="Mitochondria and Oxidative Phosphorylation", description="ATP that powers pumps comes from oxidative phosphorylation."),
            ],
            extracted_text=(
                "LECTURE 7 - MEMBRANE TRANSPORT\n\n"
                "Lipid bilayers are permeable to small nonpolar molecules (O2, CO2) and slightly to water, "
                "but essentially impermeable to ions and large polar molecules such as glucose. Cells "
                "therefore rely on two classes of membrane transport proteins:\n"
                "- Channels: form aqueous pores; ions move down their electrochemical gradient; very fast "
                "(up to 10^8 ions/s). Gated by voltage, ligand or mechanical stress.\n"
                "- Transporters (carriers): bind solute and undergo a conformational change; slower; can "
                "be passive (GLUT1 facilitated diffusion) or active.\n\n"
                "Primary active transport: the Na+/K+ ATPase hydrolyzes one ATP to pump 3 Na+ out and "
                "2 K+ in. It is electrogenic and uses about a third of a typical animal cell's ATP. "
                "Ouabain inhibits it by binding the extracellular K+ site.\n\n"
                "Secondary active transport: the Na+-glucose symporter (SGLT1) in the apical membrane of "
                "intestinal epithelial cells uses the Na+ gradient to move glucose INTO the cell against "
                "its gradient. Glucose exits basolaterally through GLUT2 by facilitated diffusion. Tight "
                "junctions keep the apical and basolateral transporters in their separate domains.\n\n"
                "Q for section: what happens to glucose uptake if the Na+/K+ pump is blocked?"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Membrane Transport", front="Stoichiometry of the Na+/K+ ATPase", back="3 Na+ pumped out and 2 K+ pumped in per ATP hydrolyzed."),
        Flashcard(concept="Endomembrane System", front="What does SRP do?",
                  back="Binds the ER signal sequence on a nascent chain, pauses translation and targets the ribosome to the ER."),
        Flashcard(concept="Vesicle Trafficking", front="Sorting signal that sends enzymes to the lysosome", back="Mannose-6-phosphate, added in the cis Golgi."),
        Flashcard(concept="Vesicle Trafficking", front="COPII vs COPI vesicles", back="COPII: ER to Golgi (anterograde). COPI: Golgi to ER and between Golgi cisternae (retrograde)."),
        Flashcard(concept="Cell Signaling (GPCRs)", front="How is a Gs signal turned off?",
                  back="G-alpha-s hydrolyzes its GTP to GDP; phosphodiesterase degrades cAMP; the receptor is desensitized by GRK and arrestin."),
        Flashcard(concept="Receptor Tyrosine Kinases", front="What adaptor links an activated RTK to Ras?",
                  back="Grb2 (binds phosphotyrosine via its SH2 domain) recruits Sos, a Ras GEF."),
        Flashcard(concept="Cytoskeleton", front="Which motor walks toward the plus end of microtubules?", back="Kinesin (dynein walks toward the minus end)."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Receptor Tyrosine Kinases", "Vesicle Trafficking", "Cell Signaling (GPCRs)", "Endomembrane System", "Cytoskeleton"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Membranes", concepts=["Membrane Structure", "Membrane Transport"]),
        Unit(name="Organelles and trafficking", concepts=["Endomembrane System", "Vesicle Trafficking", "Mitochondria and Oxidative Phosphorylation", "Cytoskeleton"]),
        Unit(name="Signaling and the cell cycle", concepts=["Cell Signaling (GPCRs)", "Receptor Tyrosine Kinases", "Cell Cycle Regulation", "Apoptosis"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        exam_concepts=["Membrane Structure", "Membrane Transport", "Mitochondria and Oxidative Phosphorylation", "Endomembrane System", "Vesicle Trafficking"],
        overview=(
            "The midterm covers Parts I and II: membranes, transport, bioenergetics and the endomembrane "
            "system. Expect experiment-interpretation questions in the style of the Palade paper, so know "
            "what each classic experiment measured and what result would have disproved its conclusion."
        ),
        topics=[
            StudyGuideTopic(
                name="Membranes and transport",
                importance="Transport questions appear in both multiple-choice and data-analysis form.",
                concepts=["Fluid mosaic model and membrane asymmetry", "Channels vs transporters",
                          "Na+/K+ ATPase stoichiometry", "Secondary active transport in gut epithelium"],
            ),
            StudyGuideTopic(
                name="Protein sorting",
                importance="The professor called signal sequences the single most-tested idea before the midterm.",
                concepts=["SRP-dependent co-translational import", "KDEL retrieval and mannose-6-phosphate",
                          "Nuclear localization signals", "Pulse-chase interpretation"],
            ),
            StudyGuideTopic(
                name="Bioenergetics",
                importance="One long-answer question will ask you to explain chemiosmotic coupling.",
                concepts=["Proton-motive force", "ATP synthase as a rotary motor",
                          "Effects of uncouplers like DNP"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Membrane Transport", difficulty="medium", days_ago=44, correct=[0, 1, 2],
            questions=[
                QuizQuestion(
                    question="Per ATP hydrolyzed, the Na+/K+ ATPase moves:",
                    options=["3 Na+ out and 2 K+ in", "2 Na+ out and 3 K+ in", "1 Na+ out and 1 K+ in", "3 Na+ in and 2 K+ out"],
                    correct_answer="3 Na+ out and 2 K+ in",
                    explanation="The pump is electrogenic because it moves more positive charge out than in."),
                QuizQuestion(
                    question="SGLT1 moves glucose into intestinal cells against its gradient. Its energy source is:",
                    options=["The Na+ gradient", "Direct ATP hydrolysis", "The K+ gradient", "Light"],
                    correct_answer="The Na+ gradient",
                    explanation="It is a secondary active symporter coupled to Na+ moving down its gradient."),
                QuizQuestion(
                    question="Which molecule crosses a pure lipid bilayer most readily?",
                    options=["O2", "Na+", "Glucose", "ATP"],
                    correct_answer="O2",
                    explanation="Small nonpolar molecules diffuse freely through the hydrophobic core."),
                QuizQuestion(
                    question="Ion channels differ from transporters in that channels:",
                    options=["Cannot move solutes against their gradient", "Are always open",
                             "Require ATP", "Bind solute and change conformation"],
                    correct_answer="Cannot move solutes against their gradient",
                    explanation="Channels only allow passive flow down the electrochemical gradient."),
            ],
        ),
        QuizAttempt(
            concept="Endomembrane System", difficulty="medium", days_ago=24, correct=[0, 2],
            questions=[
                QuizQuestion(
                    question="A soluble ER protein whose KDEL sequence is deleted will most likely be:",
                    options=["Secreted from the cell", "Sent to the lysosome", "Retained in the ER", "Imported into the nucleus"],
                    correct_answer="Secreted from the cell",
                    explanation="Without KDEL it is not retrieved and follows the default secretory route."),
                QuizQuestion(
                    question="In I-cell disease, lysosomal enzymes are secreted because they lack:",
                    options=["Mannose-6-phosphate", "A signal sequence", "A KDEL sequence", "A nuclear localization signal"],
                    correct_answer="Mannose-6-phosphate",
                    explanation="The phosphotransferase that adds M6P in the cis Golgi is defective."),
                QuizQuestion(
                    question="In the Palade pulse-chase experiment, label first appeared over the:",
                    options=["Rough ER", "Golgi apparatus", "Secretory granules", "Nucleus"],
                    correct_answer="Rough ER",
                    explanation="Proteins are synthesized into the rough ER before moving to the Golgi and granules."),
            ],
        ),
        QuizAttempt(
            concept="Receptor Tyrosine Kinases", difficulty="hard", days_ago=3, correct=[0],
            questions=[
                QuizQuestion(
                    question="Ligand binding activates most receptor tyrosine kinases by causing:",
                    options=["Dimerization and cross-autophosphorylation", "GDP-GTP exchange on a G protein",
                             "Opening of an ion channel", "Cleavage by gamma-secretase"],
                    correct_answer="Dimerization and cross-autophosphorylation",
                    explanation="Two receptor kinases phosphorylate each other's cytoplasmic tyrosines."),
                QuizQuestion(
                    question="SH2 domains recognize:",
                    options=["Phosphorylated tyrosines", "GTP-bound Ras", "cAMP", "Phosphatidylinositol"],
                    correct_answer="Phosphorylated tyrosines",
                    explanation="SH2 domains bind phosphotyrosine in a specific sequence context."),
                QuizQuestion(
                    question="Sos activates Ras by:",
                    options=["Promoting release of GDP so GTP can bind", "Hydrolyzing GTP on Ras",
                             "Phosphorylating Ras", "Adding a lipid anchor to Ras"],
                    correct_answer="Promoting release of GDP so GTP can bind",
                    explanation="Sos is a guanine nucleotide exchange factor (GEF)."),
                QuizQuestion(
                    question="An oncogenic Ras mutation that blocks GTP hydrolysis results in:",
                    options=["Constitutive MAPK signaling", "No MAPK signaling",
                             "Increased receptor dimerization", "Loss of SH2 binding"],
                    correct_answer="Constitutive MAPK signaling",
                    explanation="Ras stays GTP-bound and keeps activating Raf, MEK and ERK."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="GPCR and cAMP signaling",
        topic="Cell Signaling (GPCRs)",
        mode="expository",
        summary_bullets=[
            "An activated GPCR acts as a GEF, making G-alpha swap GDP for GTP.",
            "G-alpha-s-GTP activates adenylyl cyclase; cAMP then activates PKA.",
            "Signals end through G-alpha GTPase activity, phosphodiesterase and receptor desensitization.",
            "Cholera toxin locks G-alpha-s in its GTP-bound state.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "Can you walk me through the epinephrine to cAMP pathway? The slides jump around and I "
                "don't know what order things happen in.")),
            ChatMessage(role="assistant", content=(
                "Sure. 1) Epinephrine binds the beta-adrenergic receptor, a GPCR with seven transmembrane "
                "helices. 2) The activated receptor acts as a GEF for the heterotrimeric G protein: the G-alpha-s "
                "subunit releases GDP and binds GTP. 3) GTP-bound G-alpha-s separates from Gβγ and activates "
                "adenylyl cyclase. 4) Adenylyl cyclase converts ATP to cAMP. 5) cAMP binds the regulatory "
                "subunits of PKA, releasing the active catalytic subunits, which phosphorylate targets such "
                "as glycogen phosphorylase kinase in liver.")),
            ChatMessage(role="user", content="Got it. So how does it stop? Does the epinephrine just leave?"),
            ChatMessage(role="assistant", content=(
                "Ligand leaving helps, but the cell has built-in timers. G-alpha-s hydrolyzes its own GTP to GDP "
                "within seconds and re-associates with Gβγ; phosphodiesterase breaks cAMP down to AMP; and "
                "GRK phosphorylates the receptor so arrestin binds and blocks further G-protein activation. "
                "Quick check: cholera toxin chemically modifies G-alpha-s so it cannot hydrolyze GTP. What would "
                "that do to cAMP levels in intestinal cells?")),
            ChatMessage(role="user", content=(
                "cAMP would stay high all the time, since G-alpha-s never turns off. Is that why you get the "
                "diarrhea, from the chloride channel?")),
            ChatMessage(role="assistant", content=(
                "Exactly. Persistently high cAMP keeps PKA phosphorylating the CFTR chloride channel, so Cl- "
                "and then water pour into the gut lumen. That is a nice bridge to journal club 2: Gilman's "
                "work on Gs is part of how we know which subunit the toxin targets.")),
        ],
    ),
)
