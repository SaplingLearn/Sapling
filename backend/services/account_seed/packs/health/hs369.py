"""Health Science seed pack: SAR HS 369 — Gross Human Anatomy."""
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
# SAR HS 369 — Gross Human Anatomy
# ---------------------------------------------------------------------------

HS369 = Course(
    code="SAR HS 369",
    name="Gross Human Anatomy",
    department="Health Sciences",
    nickname="Gross Anatomy",
    color="#DC2626",
    concepts=[
        Concept(name="Anatomical Terminology and Planes", mastery=0.96,
                description="Anatomical position, sagittal/coronal/transverse planes, and directional terms "
                            "(proximal/distal, superficial/deep, medial/lateral)."),
        Concept(name="Rotator Cuff Muscles", mastery=0.79,
                description="Supraspinatus, infraspinatus, teres minor and subscapularis (SITS): attachments, "
                            "actions and innervation (suprascapular, axillary, subscapular nerves)."),
        Concept(name="Vertebral Column", mastery=0.68,
                description="Cervical, thoracic, lumbar, sacral and coccygeal regions; typical vertebra parts; "
                            "intervertebral discs and the ligaments that stabilise the column."),
        Concept(name="Forearm Compartments", mastery=0.52,
                description="Anterior flexor-pronator compartment (median and ulnar nerves) vs posterior "
                            "extensor-supinator compartment (radial nerve), and the cubital fossa contents."),
        Concept(name="Coronary Circulation", mastery=0.47,
                description="Right and left coronary arteries, LAD and circumflex branches, the territories "
                            "they supply, and venous drainage via the coronary sinus."),
        Concept(name="Brachial Plexus", mastery=0.38,
                description="Roots C5–T1, trunks, divisions, cords and the five terminal branches; classic "
                            "lesions such as Erb's palsy and wrist drop."),
        Concept(name="Mediastinum", mastery=0.25,
                description="Superior vs inferior (anterior, middle, posterior) mediastinum and their "
                            "contents: heart, great vessels, trachea, esophagus, phrenic and vagus nerves."),
        Concept(name="Lumbosacral Plexus", mastery=0.12,
                description="Roots L1–S4 forming the femoral, obturator and sciatic nerves (tibial and common "
                            "fibular divisions) that supply the lower limb."),
        Concept(name="Femoral Triangle", mastery=0.05,
                description="Borders (inguinal ligament, sartorius, adductor longus) and contents NAVEL — "
                            "femoral nerve, artery, vein, empty space, lymphatics."),
        Concept(name="Cranial Nerves", mastery=0.0,
                description="The twelve cranial nerves, their foramina, and their sensory, motor and "
                            "parasympathetic functions."),
    ],
    edges=[
        Edge(source="Anatomical Terminology and Planes", target="Vertebral Column", relationship="prerequisite", strength=0.6),
        Edge(source="Vertebral Column", target="Brachial Plexus", relationship="prerequisite", strength=0.65),
        Edge(source="Brachial Plexus", target="Rotator Cuff Muscles", relationship="related", strength=0.6),
        Edge(source="Brachial Plexus", target="Forearm Compartments", relationship="prerequisite", strength=0.8),
        Edge(source="Coronary Circulation", target="Mediastinum", relationship="part_of", strength=0.75),
        Edge(source="Lumbosacral Plexus", target="Femoral Triangle", relationship="prerequisite", strength=0.75),
        Edge(source="Brachial Plexus", target="Lumbosacral Plexus", relationship="related", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Rotator Cuff Muscles", delta=0.14, reason="Identified all four SITS on lab practical"),
        MasteryEvent(concept="Brachial Plexus", delta=-0.07, reason="Quiz 2: missed lesion questions"),
        MasteryEvent(concept="Brachial Plexus", delta=0.11, reason="Drew the plexus from memory in tutor session"),
        MasteryEvent(concept="Mediastinum", delta=0.08, reason="Flashcard review before midterm"),
    ],
    categories=[
        Category(name="Lab Practicals", weight=0.4),
        Category(name="Exams", weight=0.45),
        Category(name="Quizzes", weight=0.15, drop_lowest=1),
    ],
    assignments=[
        Assignment(title="Quiz 1: Back and Vertebral Column", category="Quizzes", type="quiz",
                   due_in_days=-57, points_possible=20, points_earned=18),
        Assignment(title="Lab Practical 1: Upper Limb", category="Lab Practicals", type="exam",
                   due_in_days=-36, points_possible=50, points_earned=41),
        Assignment(title="Quiz 2: Brachial Plexus Lesions", category="Quizzes", type="quiz",
                   due_in_days=-31, points_possible=20, points_earned=13),
        Assignment(title="Midterm Exam: Back, Upper Limb and Thorax", category="Exams", type="exam",
                   due_in_days=-15, points_possible=100, points_earned=80, is_midterm=True),
        Assignment(title="Lab Practical 2: Thorax and Lower Limb", category="Lab Practicals", type="exam",
                   due_in_days=9, points_possible=50),
        Assignment(title="Quiz 3: Lower Limb Innervation", category="Quizzes", type="quiz",
                   due_in_days=17, points_possible=20),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=39, points_possible=100),
    ],
    notes=[
        Note(
            title="Brachial plexus — Randy Travis Drinks Cold Beer",
            tags=["upper limb", "nerves", "practical"],
            concepts=["Brachial Plexus", "Forearm Compartments", "Rotator Cuff Muscles"],
            body=(
                "**Roots -> Trunks -> Divisions -> Cords -> Branches** (Randy Travis Drinks Cold Beer)\n\n"
                "- Roots: C5, C6, C7, C8, T1\n"
                "- Trunks: superior (C5–6), middle (C7), inferior (C8–T1)\n"
                "- Cords named by relation to the **axillary artery**: lateral, posterior, medial\n\n"
                "## Terminal branches (MARMU)\n"
                "- **Musculocutaneous** (lateral cord): biceps, brachialis, coracobrachialis\n"
                "- **Axillary** (posterior): deltoid, teres minor — at risk with surgical neck fracture\n"
                "- **Radial** (posterior): all posterior arm + forearm extensors — mid-shaft humerus fracture -> **wrist drop**\n"
                "- **Median** (lateral + medial): most forearm flexors, thenar muscles — carpal tunnel\n"
                "- **Ulnar** (medial): FCU, medial half FDP, most intrinsic hand muscles — 'claw hand'\n\n"
                "## Lesions I got wrong on Quiz 2\n"
                "- **Erb's palsy** = upper trunk C5–6 -> 'waiter's tip' (arm adducted, medially rotated, forearm pronated)\n"
                "- **Klumpke's** = lower trunk C8–T1 -> claw hand\n\n"
                "Rotator cuff tie-in: suprascapular nerve (from upper trunk) supplies supraspinatus + infraspinatus."
            ),
        ),
        Note(
            title="Coronary arteries — who supplies what",
            tags=["thorax", "heart"],
            concepts=["Coronary Circulation", "Mediastinum"],
            body=(
                "Both coronaries arise from the aortic sinuses just above the aortic valve and fill during "
                "**diastole**.\n\n"
                "**Right coronary artery (RCA)**\n"
                "- Runs in the right coronary sulcus\n"
                "- Supplies right atrium, most of right ventricle, **SA node (~60%)** and **AV node (~80%)**\n"
                "- Gives the posterior interventricular (descending) artery in right-dominant hearts (~70%)\n\n"
                "**Left coronary artery (LCA)** — short trunk, splits into:\n"
                "- **LAD** (anterior interventricular): anterior 2/3 of septum, anterior LV wall, apex. "
                "'Widow maker' when occluded proximally.\n"
                "- **Circumflex**: left atrium, lateral and posterior LV\n\n"
                "Venous return: great, middle and small cardiac veins -> **coronary sinus** -> right atrium.\n\n"
                "Heart sits in the **middle mediastinum** inside the pericardium. Still need to review "
                "posterior mediastinum contents (esophagus, descending aorta, azygos, thoracic duct)."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="hs369-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for SAR HS 369 Gross Human Anatomy: regional anatomy with cadaver prosection lab, "
                    "two lab practicals, quizzes, a midterm and a cumulative final.",
            concept_notes=[
                ConceptNote(name="Vertebral Column", description="Unit 1 with the back musculature."),
                ConceptNote(name="Brachial Plexus", description="Unit 2 upper limb; heavily tested on Practical 1."),
                ConceptNote(name="Mediastinum", description="Unit 3 thorax before the midterm."),
                ConceptNote(name="Lumbosacral Plexus", description="Unit 4 lower limb after the midterm."),
                ConceptNote(name="Cranial Nerves", description="Final unit, head and neck."),
            ],
            extracted_text=(
                "SAR HS 369 Gross Human Anatomy — Lecture and Laboratory\n\n"
                "Course Description: A regional study of the gross structure of the human body with emphasis "
                "on the musculoskeletal, nervous and cardiovascular systems as they relate to movement and "
                "clinical practice in the health professions. Laboratory sessions use prosected human "
                "cadavers, bones and models. Respectful conduct in the anatomy laboratory is required at all "
                "times; photography in the lab is prohibited.\n\n"
                "Prerequisites: an introductory human anatomy and physiology course.\n\n"
                "Evaluation\n"
                "  Lab practicals (2)  40% — timed stations, identify tagged structures\n"
                "  Midterm exam  20%\n"
                "  Final exam (cumulative)  25%\n"
                "  Quizzes (3, lowest dropped)  15%\n\n"
                "Units\n"
                "  1  Introduction, terminology, back and vertebral column\n"
                "  2  Upper limb: shoulder, axilla, brachial plexus, arm, forearm, hand\n"
                "  3  Thorax: thoracic wall, lungs, mediastinum, heart and coronary circulation\n"
                "  MIDTERM EXAM covers Units 1-3\n"
                "  4  Lower limb: gluteal region, femoral triangle, lumbosacral plexus, leg and foot\n"
                "  5  Head and neck: cranial nerves, triangles of the neck\n\n"
                "Lab expectations: come having read the dissector chapter. For every muscle, know its "
                "proximal attachment, distal attachment, action and innervation. Practical stations allow "
                "60 seconds each; spelling counts when it changes meaning (e.g. ulnar vs ulna)."
            ),
        ),
        Document(
            file_name="hs369-lab05-forearm.pdf",
            category="lecture_notes",
            summary="Lab handout for the forearm: boundaries and contents of the cubital fossa, the flexor and "
                    "extensor compartments in layers, and their innervation from the brachial plexus.",
            concept_notes=[
                ConceptNote(name="Forearm Compartments", description="Superficial, intermediate and deep flexor layers."),
                ConceptNote(name="Cubital fossa", description="Contents lateral to medial: tendon, artery, nerve (TAN)."),
                ConceptNote(name="Brachial Plexus", description="Median, ulnar and radial nerve courses through the forearm."),
            ],
            extracted_text=(
                "Lab 5 — The Cubital Fossa and Forearm\n\n"
                "Cubital fossa boundaries: superior — line between the humeral epicondyles; lateral — "
                "brachioradialis; medial — pronator teres. Floor: brachialis and supinator. Roof: bicipital "
                "aponeurosis. Contents, lateral to medial: biceps Tendon, brachial Artery, median Nerve "
                "(TAN). The median cubital vein lies superficial to the roof — common venipuncture site.\n\n"
                "Anterior (flexor-pronator) compartment\n"
                "  Superficial layer, from the common flexor origin on the medial epicondyle: pronator teres, "
                "flexor carpi radialis, palmaris longus (absent in ~15%), flexor carpi ulnaris\n"
                "  Intermediate: flexor digitorum superficialis\n"
                "  Deep: flexor digitorum profundus, flexor pollicis longus, pronator quadratus\n"
                "  Innervation: median nerve, EXCEPT flexor carpi ulnaris and the medial half of FDP (ulnar nerve)\n\n"
                "Posterior (extensor-supinator) compartment\n"
                "  From the common extensor origin on the lateral epicondyle: extensor carpi radialis brevis, "
                "extensor digitorum, extensor digiti minimi, extensor carpi ulnaris; plus brachioradialis and "
                "extensor carpi radialis longus from the supracondylar ridge\n"
                "  Innervation: radial nerve and its deep branch (posterior interosseous nerve)\n\n"
                "Clinical: lateral epicondylitis ('tennis elbow') involves the ECRB origin. Identify each "
                "tagged tendon at the wrist for the practical."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Rotator Cuff Muscles", front="Rotator cuff muscles (SITS)", back="Supraspinatus, infraspinatus, teres minor, subscapularis."),
        Flashcard(concept="Rotator Cuff Muscles", front="Which rotator cuff muscle initiates abduction?", back="Supraspinatus (first ~15°); deltoid takes over."),
        Flashcard(concept="Brachial Plexus", front="Wrist drop — which nerve?", back="Radial nerve, often from a mid-shaft humerus fracture in the radial groove."),
        Flashcard(concept="Brachial Plexus", front="Erb's palsy", back="Upper trunk (C5–C6) injury: arm adducted, medially rotated, forearm pronated — 'waiter's tip'."),
        Flashcard(concept="Forearm Compartments", front="Contents of the cubital fossa (lateral to medial)", back="Biceps tendon, brachial artery, median nerve (TAN)."),
        Flashcard(concept="Coronary Circulation", front="LAD supplies…", back="Anterior two-thirds of the interventricular septum, anterior wall of the left ventricle and the apex."),
        Flashcard(concept="Femoral Triangle", front="Femoral triangle contents (lateral to medial)", back="NAVEL: femoral Nerve, Artery, Vein, Empty space (femoral canal), Lymphatics."),
        Flashcard(concept="Mediastinum", front="Posterior mediastinum contents", back="Esophagus, descending thoracic aorta, azygos and hemiazygos veins, thoracic duct, vagus nerves."),
        Flashcard(concept="Vertebral Column", front="Number of vertebrae by region", back="7 cervical, 12 thoracic, 5 lumbar, 5 fused sacral, ~4 coccygeal."),
    ],
    card_sets=[
        CardSet(name="Lab Practical 2: Thorax and Lower Limb review", concepts=["Femoral Triangle", "Mediastinum", "Brachial Plexus", "Coronary Circulation", "Forearm Compartments"],
                exam="Lab Practical 2: Thorax and Lower Limb", days_ago=2),
    ],
    units=[
        Unit(name="Back and upper limb", concepts=["Anatomical Terminology and Planes", "Vertebral Column", "Rotator Cuff Muscles", "Brachial Plexus", "Forearm Compartments"]),
        Unit(name="The thorax", concepts=["Coronary Circulation", "Mediastinum"]),
        Unit(name="Lower limb, head and neck", concepts=["Lumbosacral Plexus", "Femoral Triangle", "Cranial Nerves"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        overview="The midterm covers Units 1–3: back, upper limb and thorax. Expect a mix of "
                 "attachment/action/innervation questions and short clinical vignettes asking you to "
                 "localise a nerve lesion or coronary occlusion.",
        topics=[
            StudyGuideTopic(name="Shoulder and rotator cuff", importance="Reliable points; keep reviewing.",
                            concepts=["Rotator Cuff Muscles", "Anatomical Terminology and Planes"]),
            StudyGuideTopic(name="Brachial plexus and its lesions", importance="Highest-yield and your weakest unit — draw it daily.",
                            concepts=["Brachial Plexus", "Forearm Compartments"]),
            StudyGuideTopic(name="Thorax", importance="Coronary territories and mediastinal contents are a full page of the exam.",
                            concepts=["Coronary Circulation", "Mediastinum"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Brachial Plexus", difficulty="hard", days_ago=42, correct=[0, 3],
            questions=[
                QuizQuestion(question="A patient cannot extend the wrist after a mid-shaft humerus fracture. Which nerve is injured?",
                             options=["Radial", "Median", "Ulnar", "Musculocutaneous"],
                             correct_answer="Radial",
                             explanation="The radial nerve runs in the radial groove of the humeral shaft."),
                QuizQuestion(question="Erb's palsy results from injury to the:",
                             options=["Upper trunk", "Lower trunk", "Posterior cord", "Medial cord"],
                             correct_answer="Upper trunk",
                             explanation="C5–C6 roots / upper trunk, often from a birth injury."),
                QuizQuestion(question="The cords of the brachial plexus are named for their relation to the:",
                             options=["Axillary artery", "Clavicle", "Humerus", "Axillary vein"],
                             correct_answer="Axillary artery",
                             explanation="Lateral, posterior and medial to the second part of the axillary artery."),
                QuizQuestion(question="Which nerve supplies the deltoid and teres minor?",
                             options=["Axillary", "Suprascapular", "Radial", "Thoracodorsal"],
                             correct_answer="Axillary",
                             explanation="The axillary nerve wraps around the surgical neck of the humerus."),
            ],
        ),
        QuizAttempt(
            concept="Rotator Cuff Muscles", difficulty="medium", days_ago=30, correct=[0, 1, 2],
            questions=[
                QuizQuestion(question="Which rotator cuff muscle is a medial rotator of the humerus?",
                             options=["Subscapularis", "Infraspinatus", "Teres minor", "Supraspinatus"],
                             correct_answer="Subscapularis",
                             explanation="The other three abduct or laterally rotate."),
                QuizQuestion(question="The supraspinatus tendon passes beneath the:",
                             options=["Acromion", "Coracoid process", "Glenoid labrum", "Greater tubercle"],
                             correct_answer="Acromion",
                             explanation="Its subacromial course explains impingement."),
                QuizQuestion(question="Infraspinatus is innervated by the:",
                             options=["Suprascapular nerve", "Axillary nerve", "Upper subscapular nerve", "Dorsal scapular nerve"],
                             correct_answer="Suprascapular nerve",
                             explanation="The suprascapular nerve supplies both supraspinatus and infraspinatus."),
            ],
        ),
        QuizAttempt(
            concept="Mediastinum", difficulty="medium", days_ago=9, correct=[1, 2],
            questions=[
                QuizQuestion(question="The boundary between the superior and inferior mediastinum is the plane through the:",
                             options=["Sternal angle and T4–T5 disc", "Xiphoid process and T10", "Jugular notch and T2", "Diaphragm"],
                             correct_answer="Sternal angle and T4–T5 disc",
                             explanation="The transverse thoracic plane at the sternal angle of Louis."),
                QuizQuestion(question="The heart lies in which subdivision?",
                             options=["Anterior mediastinum", "Middle mediastinum", "Posterior mediastinum", "Superior mediastinum"],
                             correct_answer="Middle mediastinum",
                             explanation="The middle mediastinum holds the pericardium and heart."),
                QuizQuestion(question="Which structure is in the posterior mediastinum?",
                             options=["Thymus", "Ascending aorta", "Esophagus", "Pulmonary trunk"],
                             correct_answer="Esophagus",
                             explanation="Esophagus, descending aorta, azygos vein and thoracic duct are posterior."),
                QuizQuestion(question="The phrenic nerves pass anterior to the lung root and supply the:",
                             options=["Diaphragm", "Intercostal muscles", "Heart rate", "Esophagus"],
                             correct_answer="Diaphragm",
                             explanation="C3, 4, 5 keeps the diaphragm alive; the vagus passes posterior to the root."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="Localising upper limb nerve lesions",
        topic="Brachial Plexus",
        mode="socratic",
        summary_bullets=[
            "Worked from clinical sign back to nerve to plexus level",
            "Distinguished wrist drop (radial) from claw hand (ulnar)",
            "Linked Erb's palsy posture to the muscles that lose innervation",
        ],
        messages=[
            ChatMessage(role="user", content="I memorised the plexus diagram but I freeze on the lesion questions. How do I approach them?"),
            ChatMessage(role="assistant", content="Work backwards: sign -> muscle that's weak -> nerve -> where on the plexus. Try one. A newborn after a difficult delivery holds the arm adducted, medially rotated, forearm pronated. Which movements are missing?"),
            ChatMessage(role="user", content="Abduction, lateral rotation and supination?"),
            ChatMessage(role="assistant", content="Yes. Which muscles do those — and what root levels do they share?"),
            ChatMessage(role="user", content="Deltoid and supraspinatus abduct, infraspinatus laterally rotates, biceps supinates... they're all C5 and C6."),
            ChatMessage(role="assistant", content="That's the whole trick. All C5–C6 means the upper trunk, which is Erb's palsy. The unopposed muscles pull the arm into the 'waiter's tip' posture. Use the same steps for a hand that can't extend at the wrist: the extensors fail, they're all radial nerve, so look for a mid-shaft humerus fracture. Next time try it on claw hand and see if you land on the ulnar nerve."),
        ],
    ),
)
