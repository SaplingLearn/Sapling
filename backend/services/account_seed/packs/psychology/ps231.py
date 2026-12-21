"""Psychology major seed pack: CAS PS 231 — Physiological Psychology."""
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
# CAS PS 231 — Physiological Psychology
# ---------------------------------------------------------------------------

PS231 = Course(
    code="CAS PS 231",
    name="Physiological Psychology",
    department="Psychological and Brain Sciences",
    nickname="Physio Psych",
    color="#2FA38B",
    concepts=[
        Concept(name="Neuron Structure", mastery=0.96,
                description="Dendrites, soma, axon hillock, myelinated axon and terminals; glial cells "
                            "including oligodendrocytes, Schwann cells and astrocytes."),
        Concept(name="Neuroanatomy: Brain Regions", mastery=0.8,
                description="Lobes of the cortex, the limbic system, thalamus, hypothalamus, basal "
                            "ganglia, cerebellum and brainstem."),
        Concept(name="Resting Membrane Potential", mastery=0.77,
                description="About -70 mV, maintained by K+ leak channels and the Na+/K+ pump; the "
                            "balance of diffusion and electrostatic pressure."),
        Concept(name="Action Potential", mastery=0.69,
                description="Threshold near -55 mV, voltage-gated Na+ then K+ channels, refractory "
                            "periods, and saltatory conduction at nodes of Ranvier."),
        Concept(name="Synaptic Transmission", mastery=0.57,
                description="Ca2+-triggered vesicle release, ionotropic vs metabotropic receptors, EPSPs, "
                            "IPSPs and spatial and temporal summation."),
        Concept(name="Neurotransmitter Systems", mastery=0.41,
                description="Dopamine, serotonin, norepinephrine, acetylcholine, GABA and glutamate: "
                            "their source nuclei, pathways and drug targets."),
        Concept(name="Visual System", mastery=0.3,
                description="Rods and cones, retinal ganglion cells, the optic chiasm, LGN and V1, and "
                            "the dorsal and ventral streams."),
        Concept(name="Hypothalamus and Motivated Behavior", mastery=0.14,
                description="Hunger and satiety signals (ghrelin, leptin), the arcuate nucleus, and "
                            "lateral vs ventromedial hypothalamus lesion studies."),
        Concept(name="Sleep and Circadian Rhythms", mastery=0.05,
                description="The suprachiasmatic nucleus as master clock, melatonin, and the neural "
                            "control of REM and non-REM sleep."),
        Concept(name="Synaptic Plasticity and LTP", mastery=0.0,
                description="Long-term potentiation in the hippocampus, NMDA receptors as coincidence "
                            "detectors, and AMPA receptor insertion."),
    ],
    edges=[
        Edge(source="Neuron Structure", target="Resting Membrane Potential", relationship="prerequisite", strength=0.8),
        Edge(source="Resting Membrane Potential", target="Action Potential", relationship="prerequisite", strength=0.9),
        Edge(source="Action Potential", target="Synaptic Transmission", relationship="prerequisite", strength=0.85),
        Edge(source="Synaptic Transmission", target="Neurotransmitter Systems", relationship="prerequisite", strength=0.85),
        Edge(source="Synaptic Transmission", target="Synaptic Plasticity and LTP", relationship="builds_on", strength=0.8),
        Edge(source="Neuroanatomy: Brain Regions", target="Hypothalamus and Motivated Behavior", relationship="prerequisite", strength=0.7),
        Edge(source="Neuroanatomy: Brain Regions", target="Visual System", relationship="related", strength=0.6),
        Edge(source="Hypothalamus and Motivated Behavior", target="Sleep and Circadian Rhythms", relationship="related", strength=0.55),
    ],
    mastery_events=[
        MasteryEvent(concept="Resting Membrane Potential", delta=0.1, reason="Quiz 2 on membrane potentials"),
        MasteryEvent(concept="Neurotransmitter Systems", delta=-0.08, reason="Mixed up dopamine pathways on quiz"),
        MasteryEvent(concept="Neurotransmitter Systems", delta=0.06, reason="Tutor session on DA and 5-HT pathways"),
        MasteryEvent(concept="Neuroanatomy: Brain Regions", delta=0.12, reason="Phineas Gage case write-up"),
    ],
    categories=[
        Category(name="Exams", weight=0.70),
        Category(name="Quizzes", weight=0.15, drop_lowest=1),
        Category(name="Case Write-ups", weight=0.15),
    ],
    assignments=[
        Assignment(title="Quiz 1: Neurons and Glia", category="Quizzes", type="quiz",
                   due_in_days=-62, points_possible=15, points_earned=14),
        Assignment(title="Quiz 2: Membrane and Action Potentials", category="Quizzes", type="quiz",
                   due_in_days=-48, points_possible=15, points_earned=12),
        Assignment(title="Case Write-up: Phineas Gage and the Frontal Lobes", category="Case Write-ups",
                   type="homework", due_in_days=-38, points_possible=25, points_earned=22),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-27, points_possible=100, points_earned=81, is_midterm=True),
        Assignment(title="Quiz 3: Neurotransmitter Systems", category="Quizzes", type="quiz",
                   due_in_days=-13, points_possible=15, points_earned=10),
        Assignment(title="Case Write-up: Patient H.M. and Memory", category="Case Write-ups",
                   type="homework", due_in_days=9, points_possible=25),
        Assignment(title="Quiz 4: Visual Pathways", category="Quizzes", type="quiz",
                   due_in_days=21, points_possible=15),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=40, points_possible=150),
    ],
    notes=[
        Note(
            title="Action potential step by step",
            tags=["neurophysiology", "midterm"],
            concepts=["Action Potential", "Resting Membrane Potential"],
            body=(
                "## Resting: about -70 mV\n"
                "- Lots of K+ inside, Na+ outside (Na+/K+ pump: 3 Na+ out, 2 K+ in)\n"
                "- Membrane at rest is mostly permeable to K+ -> close to K+'s equilibrium potential\n\n"
                "## The spike\n"
                "1. EPSPs summate at the **axon hillock** and reach threshold (~-55 mV)\n"
                "2. **Voltage-gated Na+ channels** open -> Na+ rushes in -> depolarization to ~+40 mV\n"
                "3. Na+ channels **inactivate**; voltage-gated K+ channels open -> K+ flows out -> "
                "repolarization\n"
                "4. K+ channels close slowly -> **hyperpolarization** (undershoot)\n"
                "5. Pump + leak channels restore resting state\n\n"
                "## Refractory periods\n"
                "- Absolute: Na+ channels inactivated, NO stimulus can fire another AP\n"
                "- Relative: needs a stronger-than-normal stimulus (during hyperpolarization)\n"
                "- This is why APs travel one way down the axon\n\n"
                "## All-or-none\n"
                "Intensity is coded by **firing rate**, not AP size.\n\n"
                "Myelin -> saltatory conduction, jumping node to node (nodes of Ranvier). MS = "
                "demyelination in the CNS."
            ),
        ),
        Note(
            title="Neurotransmitter cheat sheet",
            tags=["neurotransmitters", "drugs", "quiz 3"],
            concepts=["Neurotransmitter Systems", "Synaptic Transmission"],
            body=(
                "| NT | Main source | Notes |\n"
                "|---|---|---|\n"
                "| Dopamine | substantia nigra, VTA | nigrostriatal = movement (Parkinson's); mesolimbic = reward |\n"
                "| Serotonin | raphe nuclei | mood, sleep; SSRIs block SERT reuptake |\n"
                "| Norepinephrine | locus coeruleus | arousal, attention |\n"
                "| Acetylcholine | nucleus basalis, NMJ | memory (Alzheimer's), muscle contraction |\n"
                "| GABA | interneurons everywhere | main inhibitory; GABA-A = Cl- channel; benzos boost it |\n"
                "| Glutamate | everywhere | main excitatory; AMPA + NMDA receptors |\n\n"
                "## Agonist vs antagonist\n"
                "- Agonist mimics/enhances (e.g. L-DOPA raises dopamine synthesis)\n"
                "- Antagonist blocks (e.g. haloperidol blocks D2 receptors; curare blocks nicotinic ACh "
                "receptors)\n\n"
                "Missed on quiz: I said the mesolimbic pathway runs from substantia nigra. WRONG: "
                "mesolimbic starts in the **VTA** and goes to the nucleus accumbens."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ps231-syllabus.pdf",
            category="syllabus",
            summary=(
                "PS 231 Physiological Psychology syllabus: cellular neuroscience before the midterm, then "
                "sensory systems, motivation, sleep and memory, with quizzes and two clinical case write-ups."
            ),
            concept_notes=[
                ConceptNote(name="Neuron Structure", description="Opening unit on cells of the nervous system."),
                ConceptNote(name="Action Potential", description="Core of the midterm."),
                ConceptNote(name="Visual System", description="First sensory system after the midterm, quiz 4."),
                ConceptNote(name="Synaptic Plasticity and LTP", description="Final unit, linked to the H.M. case write-up."),
            ],
            extracted_text=(
                "PS 231 PHYSIOLOGICAL PSYCHOLOGY\n"
                "Prerequisite: PS 101 (BI 107 or BI 108 recommended)\n"
                "Text: Carlson & Birkett, Physiology of Behavior, 13th ed.\n\n"
                "COURSE DESCRIPTION\n"
                "How does the nervous system produce behavior? We start at the level of single neurons "
                "-- membrane potentials, action potentials and synaptic transmission -- and the drugs "
                "that act on them. We then move to systems: neuroanatomy, vision, motivated behaviors "
                "such as eating, sleep and biological rhythms, and the neural basis of learning and "
                "memory.\n\n"
                "GRADING\n"
                "Midterm 30% | Final (cumulative) 40% | Quizzes 15% (lowest dropped) | Case "
                "write-ups 15%\n\n"
                "CASE WRITE-UPS\n"
                "Two 3-page papers analyzing a classic clinical case using course material. Case 1: "
                "Phineas Gage (1848), the railroad foreman whose left frontal lobe was pierced by a "
                "tamping iron. Case 2: Henry Molaison (H.M.), whose bilateral medial temporal lobe "
                "resection in 1953 left him with profound anterograde amnesia. Each write-up must "
                "identify the damaged structures, the resulting deficits, and what the case taught us "
                "about brain function.\n\n"
                "OFFICE HOURS\n"
                "Thursdays 3-5 pm in the Psychological and Brain Sciences building. Brain models are "
                "available in the department lounge for review before exams."
            ),
        ),
        Document(
            file_name="ps231-lecture-synaptic-transmission.pdf",
            category="lecture_notes",
            summary=(
                "Lecture notes on chemical synaptic transmission: vesicle release, receptor types, "
                "postsynaptic potentials, summation and termination by reuptake or enzymes."
            ),
            concept_notes=[
                ConceptNote(name="Synaptic Transmission", description="Sequence of events from AP arrival to postsynaptic response."),
                ConceptNote(name="Neurotransmitter Systems", description="Termination mechanisms differ by transmitter."),
                ConceptNote(name="Action Potential", description="AP arrival opens voltage-gated Ca2+ channels."),
            ],
            extracted_text=(
                "LECTURE 6 - SYNAPTIC TRANSMISSION\n\n"
                "1. An action potential reaches the terminal button and opens voltage-gated Ca2+ "
                "channels. Ca2+ influx triggers synaptic vesicles to fuse with the presynaptic membrane "
                "(SNARE proteins) and release neurotransmitter into the synaptic cleft by exocytosis.\n\n"
                "2. Neurotransmitter binds postsynaptic receptors.\n"
                "   Ionotropic receptors are ligand-gated ion channels: fast, short-lasting (e.g. "
                "nicotinic ACh, AMPA, GABA-A).\n"
                "   Metabotropic receptors act through G proteins and second messengers: slower, "
                "longer-lasting (e.g. muscarinic ACh, D2, most 5-HT receptors).\n\n"
                "3. Postsynaptic potentials. Na+ influx -> depolarizing EPSP. Cl- influx or K+ efflux "
                "-> hyperpolarizing IPSP. PSPs are graded and decay with distance.\n\n"
                "4. Integration. Spatial summation combines PSPs from different synapses; temporal "
                "summation combines PSPs arriving in rapid succession at one synapse. If the net "
                "depolarization at the axon hillock reaches threshold, the neuron fires.\n\n"
                "5. Termination. Reuptake by transporters (dopamine via DAT, serotonin via SERT) or "
                "enzymatic deactivation (acetylcholinesterase breaks ACh into choline and acetate).\n\n"
                "Drug examples: cocaine blocks DAT; fluoxetine (Prozac) blocks SERT; nerve agents "
                "inhibit acetylcholinesterase."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Resting Membrane Potential", front="Approximate resting membrane potential of a neuron", back="About -70 mV."),
        Flashcard(concept="Synaptic Transmission", front="What triggers neurotransmitter release?", back="Ca2+ entry through voltage-gated calcium channels at the terminal."),
        Flashcard(concept="Synaptic Transmission", front="Ionotropic vs metabotropic receptors", back="Ionotropic: ligand-gated ion channel, fast. Metabotropic: G-protein coupled, slower and longer-lasting."),
        Flashcard(concept="Neurotransmitter Systems", front="Which pathway degenerates in Parkinson's disease?", back="The nigrostriatal dopamine pathway (substantia nigra to striatum)."),
        Flashcard(concept="Visual System", front="Where do optic nerve fibers cross?", back="At the optic chiasm; fibers from the nasal half of each retina cross to the opposite side."),
        Flashcard(concept="Synaptic Plasticity and LTP", front="What did H.M. lose after his surgery?", back="The ability to form new declarative memories (anterograde amnesia); procedural learning like mirror tracing was spared."),
        Flashcard(concept="Sleep and Circadian Rhythms", front="Master circadian clock", back="The suprachiasmatic nucleus (SCN) of the hypothalamus."),
        Flashcard(concept="Synaptic Plasticity and LTP", front="Why is the NMDA receptor a coincidence detector?", back="It needs glutamate binding AND postsynaptic depolarization to expel its Mg2+ block."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Synaptic Plasticity and LTP", "Sleep and Circadian Rhythms", "Visual System", "Neurotransmitter Systems", "Synaptic Transmission"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Electrical signaling", concepts=["Neuron Structure", "Resting Membrane Potential", "Action Potential"]),
        Unit(name="Chemical signaling", concepts=["Synaptic Transmission", "Neurotransmitter Systems", "Synaptic Plasticity and LTP"]),
        Unit(name="Brain and behavior", concepts=["Neuroanatomy: Brain Regions", "Visual System", "Hypothalamus and Motivated Behavior", "Sleep and Circadian Rhythms"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        exam_concepts=["Neuron Structure", "Resting Membrane Potential", "Action Potential", "Synaptic Transmission", "Neurotransmitter Systems", "Neuroanatomy: Brain Regions"],
        overview=(
            "The midterm covers cellular neuroscience and neuroanatomy: neurons and glia, membrane and "
            "action potentials, synaptic transmission, neurotransmitters and drugs, and major brain "
            "structures. Expect diagrams to label and sequence-of-events questions."
        ),
        topics=[
            StudyGuideTopic(
                name="Electrical signaling",
                importance="Sequence questions on the action potential are worth the most points on the exam.",
                concepts=["Ionic basis of the resting potential", "Voltage-gated Na+ and K+ channel timing",
                          "Absolute vs relative refractory period", "Saltatory conduction"],
            ),
            StudyGuideTopic(
                name="Chemical signaling",
                importance="Drug mechanism questions require knowing exactly where each step can be blocked.",
                concepts=["Ca2+-dependent vesicle release", "Ionotropic vs metabotropic receptors",
                          "EPSPs, IPSPs and summation", "Reuptake vs enzymatic deactivation"],
            ),
            StudyGuideTopic(
                name="Neuroanatomy",
                importance="A blank brain diagram to label appears on every exam in this course.",
                concepts=["Cortical lobes and their functions", "Limbic system structures",
                          "Basal ganglia and cerebellum in movement", "Planes of section"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Action Potential", difficulty="medium", days_ago=36, correct=[0, 1, 3],
            questions=[
                QuizQuestion(
                    question="The rising phase of the action potential is caused by:",
                    options=["Na+ entering through voltage-gated channels", "K+ leaving through leak channels",
                             "Cl- entering the cell", "The Na+/K+ pump speeding up"],
                    correct_answer="Na+ entering through voltage-gated channels",
                    explanation="Opening of voltage-gated Na+ channels drives rapid depolarization."),
                QuizQuestion(
                    question="During the absolute refractory period, a second action potential:",
                    options=["Cannot be generated", "Requires a stronger stimulus", "Is larger than normal", "Travels backward"],
                    correct_answer="Cannot be generated",
                    explanation="Voltage-gated Na+ channels are inactivated and cannot reopen yet."),
                QuizQuestion(
                    question="Saltatory conduction refers to the action potential:",
                    options=["Jumping between nodes of Ranvier", "Spreading into dendrites",
                             "Summing at the axon hillock", "Being converted to a chemical signal"],
                    correct_answer="Jumping between nodes of Ranvier",
                    explanation="Myelin insulates the internodes, so the AP regenerates only at the nodes."),
                QuizQuestion(
                    question="A stronger stimulus is encoded by:",
                    options=["A higher firing rate", "A larger action potential", "A longer action potential", "A slower action potential"],
                    correct_answer="A higher firing rate",
                    explanation="Action potentials are all-or-none, so intensity is coded by frequency."),
            ],
        ),
        QuizAttempt(
            concept="Neurotransmitter Systems", difficulty="hard", days_ago=17, correct=[1, 3],
            questions=[
                QuizQuestion(
                    question="The mesolimbic dopamine pathway projects from the:",
                    options=["Ventral tegmental area to the nucleus accumbens",
                             "Substantia nigra to the striatum", "Raphe nuclei to the cortex",
                             "Locus coeruleus to the hippocampus"],
                    correct_answer="Ventral tegmental area to the nucleus accumbens",
                    explanation="Substantia nigra to striatum is the nigrostriatal (motor) pathway."),
                QuizQuestion(
                    question="Fluoxetine (Prozac) increases synaptic serotonin by:",
                    options=["Blocking serotonin reuptake", "Stimulating serotonin synthesis",
                             "Inhibiting MAO", "Blocking 5-HT receptors"],
                    correct_answer="Blocking serotonin reuptake",
                    explanation="It is a selective serotonin reuptake inhibitor acting on SERT."),
                QuizQuestion(
                    question="Most norepinephrine-releasing neurons in the brain originate in the:",
                    options=["Locus coeruleus", "Raphe nuclei", "Nucleus basalis", "Ventral tegmental area"],
                    correct_answer="Locus coeruleus",
                    explanation="The locus coeruleus in the pons supplies norepinephrine to most of the forebrain."),
                QuizQuestion(
                    question="Benzodiazepines reduce anxiety mainly by:",
                    options=["Enhancing GABA-A receptor activity", "Blocking glutamate receptors",
                             "Increasing dopamine release", "Inhibiting acetylcholinesterase"],
                    correct_answer="Enhancing GABA-A receptor activity",
                    explanation="They bind a modulatory site and increase Cl- channel opening when GABA binds."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Dopamine and serotonin pathways",
        topic="Neurotransmitter Systems",
        mode="expository",
        summary_bullets=[
            "Mesolimbic dopamine runs from the VTA to the nucleus accumbens (reward).",
            "Nigrostriatal dopamine runs from the substantia nigra to the striatum (movement).",
            "Serotonin comes from the raphe nuclei; SSRIs block SERT reuptake.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I got the dopamine pathway question wrong on quiz 3. How do I keep mesolimbic, "
                "mesocortical and nigrostriatal straight?")),
            ChatMessage(role="assistant", content=(
                "The names tell you the route. 'Meso' means the midbrain, specifically the ventral "
                "tegmental area (VTA). Mesolimbic: VTA to limbic targets like the nucleus accumbens, "
                "central to reward and reinforcement. Mesocortical: VTA to the prefrontal cortex, "
                "involved in working memory and planning. Nigrostriatal: substantia nigra to the "
                "striatum (caudate and putamen), part of the basal ganglia motor loop. That last one is "
                "the pathway that degenerates in Parkinson's disease.")),
            ChatMessage(role="user", content=(
                "Ok that helps. So why does L-DOPA help Parkinson's but not just giving dopamine?")),
            ChatMessage(role="assistant", content=(
                "Dopamine itself cannot cross the blood-brain barrier, but its precursor L-DOPA can. "
                "Surviving nigrostriatal neurons convert L-DOPA to dopamine using DOPA decarboxylase, "
                "boosting release in the striatum. It is often paired with carbidopa, which blocks that "
                "conversion outside the brain so more L-DOPA reaches its target.")),
            ChatMessage(role="user", content="And serotonin is the raphe nuclei, and Prozac blocks reuptake?"),
            ChatMessage(role="assistant", content=(
                "Yes. Raphe nuclei in the brainstem project widely to the forebrain. Fluoxetine blocks "
                "the serotonin transporter (SERT), so serotonin stays in the cleft longer. For the final, "
                "practice predicting a drug's effect from where it acts: synthesis, release, receptor, or "
                "reuptake.")),
        ],
    ),
)
