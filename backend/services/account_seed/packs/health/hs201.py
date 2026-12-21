"""Health Science seed pack: SAR HS 201 — Introduction to Nutrition."""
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
# SAR HS 201 — Introduction to Nutrition
# ---------------------------------------------------------------------------

HS201 = Course(
    code="SAR HS 201",
    name="Introduction to Nutrition",
    department="Health Sciences",
    nickname="Nutrition",
    color="#F59E0B",
    concepts=[
        Concept(name="Macronutrients", mastery=0.96,
                description="Carbohydrate, protein and fat as energy sources: 4, 4 and 9 kcal per gram "
                            "(alcohol 7), and the AMDR ranges of 45–65%, 10–35% and 20–35%."),
        Concept(name="Dietary Reference Intakes", mastery=0.83,
                description="EAR, RDA, AI and UL: the RDA covers 97–98% of healthy people, the UL is the "
                            "highest intake unlikely to cause harm."),
        Concept(name="Energy Balance and BMR", mastery=0.77,
                description="Total energy expenditure = BMR + thermic effect of food (~10%) + physical "
                            "activity; estimating needs with Mifflin-St Jeor."),
        Concept(name="Carbohydrate Digestion and Glycemic Index", mastery=0.7,
                description="Salivary and pancreatic amylase, brush-border disaccharidases, and how fiber "
                            "and food form change the glycemic response."),
        Concept(name="Protein Quality and Amino Acids", mastery=0.61,
                description="The nine essential amino acids, complementary proteins, and scoring protein "
                            "quality with PDCAAS and DIAAS."),
        Concept(name="Lipids and Lipoproteins", mastery=0.5,
                description="Saturated, mono- and polyunsaturated fats, omega-3 vs omega-6, and how "
                            "chylomicrons, LDL and HDL transport lipids."),
        Concept(name="Fat-Soluble Vitamins", mastery=0.34,
                description="Vitamins A, D, E and K: absorption with dietary fat, storage in liver and "
                            "adipose tissue, and toxicity risk."),
        Concept(name="Water-Soluble Vitamins", mastery=0.22,
                description="B vitamins as coenzymes in energy metabolism (thiamin, riboflavin, niacin, B6, "
                            "folate, B12) and vitamin C in collagen synthesis."),
        Concept(name="Minerals and Electrolytes", mastery=0.06,
                description="Major vs trace minerals; sodium, potassium and chloride balance; iron, calcium "
                            "and zinc absorption."),
        Concept(name="Nutrition Across the Lifespan", mastery=0.0,
                description="Changing needs in pregnancy (folate, iron), infancy, adolescence and older "
                            "adulthood (vitamin D, B12, protein)."),
    ],
    edges=[
        Edge(source="Macronutrients", target="Carbohydrate Digestion and Glycemic Index", relationship="prerequisite", strength=0.8),
        Edge(source="Macronutrients", target="Protein Quality and Amino Acids", relationship="prerequisite", strength=0.8),
        Edge(source="Macronutrients", target="Lipids and Lipoproteins", relationship="prerequisite", strength=0.8),
        Edge(source="Energy Balance and BMR", target="Macronutrients", relationship="builds_on", strength=0.7),
        Edge(source="Lipids and Lipoproteins", target="Fat-Soluble Vitamins", relationship="prerequisite", strength=0.65),
        Edge(source="Dietary Reference Intakes", target="Water-Soluble Vitamins", relationship="related", strength=0.5),
        Edge(source="Water-Soluble Vitamins", target="Minerals and Electrolytes", relationship="related", strength=0.45),
        Edge(source="Dietary Reference Intakes", target="Nutrition Across the Lifespan", relationship="prerequisite", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Macronutrients", delta=0.12, reason="Perfect score on label-reading problem set"),
        MasteryEvent(concept="Energy Balance and BMR", delta=0.1, reason="Mifflin-St Jeor practice in diet project"),
        MasteryEvent(concept="Water-Soluble Vitamins", delta=-0.06, reason="Confused thiamin and riboflavin deficiencies"),
        MasteryEvent(concept="Lipids and Lipoproteins", delta=0.08, reason="Flashcard review of lipoproteins"),
    ],
    categories=[
        Category(name="Problem Sets", weight=0.25),
        Category(name="Diet Analysis Project", weight=0.3),
        Category(name="Exams", weight=0.45),
    ],
    assignments=[
        Assignment(title="Problem Set 1: Reading Nutrition Facts Labels", category="Problem Sets", type="homework",
                   due_in_days=-53, points_possible=20, points_earned=20),
        Assignment(title="Problem Set 2: Calculating Energy Needs", category="Problem Sets", type="homework",
                   due_in_days=-39, points_possible=20, points_earned=18),
        Assignment(title="3-Day Diet Record (Cronometer)", category="Diet Analysis Project", type="project",
                   due_in_days=-25, points_possible=50, points_earned=48),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-13, points_possible=100, points_earned=91, is_midterm=True),
        Assignment(title="Problem Set 3: Vitamin Functions and Deficiencies", category="Problem Sets", type="homework",
                   due_in_days=9, points_possible=20),
        Assignment(title="Diet Analysis Final Report", category="Diet Analysis Project", type="project",
                   due_in_days=27, points_possible=100),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=45, points_possible=100),
    ],
    notes=[
        Note(
            title="Energy needs — Mifflin-St Jeor worked example",
            tags=["energy", "problem set 2"],
            concepts=["Energy Balance and BMR", "Macronutrients"],
            body=(
                "## Mifflin-St Jeor (REE, kcal/day)\n"
                "- Men: `10 x wt(kg) + 6.25 x ht(cm) - 5 x age + 5`\n"
                "- Women: `10 x wt(kg) + 6.25 x ht(cm) - 5 x age - 161`\n\n"
                "**Me (practice):** 20 y/o woman, 60 kg, 165 cm\n"
                "10(60) + 6.25(165) - 5(20) - 161 = 600 + 1031.25 - 100 - 161 = **1370 kcal**\n\n"
                "Multiply by an activity factor: lightly active ~1.375 -> **~1885 kcal/day**.\n\n"
                "## TEE components\n"
                "- BMR/REE: 60–75% (biggest chunk)\n"
                "- Physical activity: 15–30% (most variable)\n"
                "- Thermic effect of food: ~10% (protein has the highest TEF)\n\n"
                "## Quick macro check\n"
                "A snack with 10 g protein, 30 g carb, 8 g fat = 40 + 120 + 72 = **232 kcal**. "
                "Fat share = 72/232 = 31% — inside the 20–35% AMDR.\n\n"
                "Remember: kcal/g is **4 / 4 / 9**, alcohol **7**."
            ),
        ),
        Note(
            title="Vitamins — I keep mixing these up",
            tags=["vitamins", "review"],
            concepts=["Water-Soluble Vitamins", "Fat-Soluble Vitamins"],
            body=(
                "## Water-soluble: deficiency diseases\n"
                "| Vitamin | Role | Deficiency |\n|---|---|---|\n"
                "| B1 thiamin | carb metabolism (pyruvate -> acetyl-CoA) | beriberi, Wernicke-Korsakoff |\n"
                "| B2 riboflavin | FAD/FMN | ariboflavinosis — cracked lips (cheilosis) |\n"
                "| B3 niacin | NAD/NADP | pellagra: dermatitis, diarrhea, dementia (death) |\n"
                "| Folate | DNA synthesis | megaloblastic anemia, neural tube defects |\n"
                "| B12 | needs intrinsic factor | megaloblastic anemia + nerve damage |\n"
                "| C | collagen synthesis | scurvy (bleeding gums) |\n\n"
                "Mnemonic attempt: **B1 = Beriberi, B3 = the 3 Ds**.\n\n"
                "## Fat-soluble (A, D, E, K)\n"
                "- Absorbed with fat in micelles -> chylomicrons\n"
                "- Stored, so toxicity is possible (A and D especially)\n"
                "- A: vision (night blindness); D: calcium absorption (rickets / osteomalacia); "
                "E: antioxidant; K: clotting factors (newborns get a shot)\n\n"
                "TODO: re-do the PS3 practice questions on folate vs B12 — the masking thing."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="hs201-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for SAR HS 201 Introduction to Nutrition: macronutrients, micronutrients, energy "
                    "balance and lifespan nutrition, with a semester-long diet analysis project.",
            concept_notes=[
                ConceptNote(name="Macronutrients", description="Weeks 2–5, foundation for the whole course."),
                ConceptNote(name="Energy Balance and BMR", description="Week 6; used in the diet project."),
                ConceptNote(name="Fat-Soluble Vitamins", description="Weeks 9–10 micronutrient unit."),
                ConceptNote(name="Nutrition Across the Lifespan", description="Final unit, weeks 13–14."),
            ],
            extracted_text=(
                "SAR HS 201 Introduction to Nutrition\n"
                "Sargent College of Health & Rehabilitation Sciences\n\n"
                "Course Description: An introduction to the science of human nutrition. Topics include the "
                "digestion, absorption and metabolism of carbohydrates, proteins and lipids; the functions "
                "and food sources of vitamins and minerals; energy balance and weight regulation; and "
                "nutrition needs from pregnancy through older adulthood. Students apply the Dietary "
                "Reference Intakes and the Dietary Guidelines for Americans to evaluate their own diets.\n\n"
                "Required Text: Whitney & Rolfes, Understanding Nutrition. Cronometer (free) for diet records.\n\n"
                "Grading\n"
                "  Problem sets (3)  25%\n"
                "  Diet analysis project (3-day record + final report)  30%\n"
                "  Midterm exam  20%\n"
                "  Final exam (cumulative)  25%\n\n"
                "Diet Analysis Project: Record everything you eat and drink for three days (two weekdays, "
                "one weekend day). Enter the record into Cronometer and compare your intake against your "
                "RDA/AI values and the AMDR. The final report interprets the gaps and proposes realistic "
                "food-based changes.\n\n"
                "Schedule\n"
                "  Wk 1  Nutrition science, DRIs, food labels\n"
                "  Wk 2-3  Carbohydrates and fiber; digestion\n"
                "  Wk 4  Lipids\n"
                "  Wk 5  Protein\n"
                "  Wk 6  Energy balance; MIDTERM end of week 7\n"
                "  Wk 9-10  Vitamins\n"
                "  Wk 11-12  Water and minerals\n"
                "  Wk 13-14  Lifespan nutrition"
            ),
        ),
        Document(
            file_name="hs201-lecture-lipids.pdf",
            category="lecture_notes",
            summary="Lecture notes on lipid structure, essential fatty acids, and lipoprotein transport from "
                    "chylomicrons through LDL and HDL, with dietary recommendations for heart health.",
            concept_notes=[
                ConceptNote(name="Lipids and Lipoproteins", description="Chylomicron, VLDL, LDL, HDL pathway."),
                ConceptNote(name="Essential fatty acids", description="Linoleic (omega-6) and alpha-linolenic (omega-3)."),
                ConceptNote(name="Fat-Soluble Vitamins", description="Absorbed in micelles alongside dietary fat."),
            ],
            extracted_text=(
                "Lecture 8 — Lipids: Structure, Digestion and Transport\n\n"
                "1. Classes of lipids\n"
                "   Triglycerides (~95% of dietary fat): glycerol backbone + 3 fatty acids\n"
                "   Phospholipids (lecithin) — emulsifiers, cell membranes\n"
                "   Sterols (cholesterol) — made by the liver; precursor to bile, vitamin D, steroid hormones\n\n"
                "2. Fatty acids\n"
                "   Saturated: no double bonds, solid at room temp (butter, coconut oil)\n"
                "   Monounsaturated: one double bond (olive oil, avocado)\n"
                "   Polyunsaturated: two or more; omega-3 (ALA, EPA, DHA) and omega-6 (linoleic)\n"
                "   Essential fatty acids: linoleic and alpha-linolenic — must come from the diet\n"
                "   Trans fats: partial hydrogenation; raise LDL and lower HDL\n\n"
                "3. Digestion\n"
                "   Bile emulsifies fat in the small intestine; pancreatic lipase yields monoglycerides + "
                "free fatty acids; these form micelles, are absorbed, re-esterified, and packaged into "
                "chylomicrons that enter the lymph. Vitamins A, D, E and K travel the same route.\n\n"
                "4. Lipoproteins\n"
                "   Chylomicrons: dietary fat from intestine\n"
                "   VLDL: triglycerides made in the liver\n"
                "   LDL: delivers cholesterol to cells — high levels linked to atherosclerosis\n"
                "   HDL: reverse cholesterol transport back to liver — protective\n\n"
                "Recommendation: saturated fat < 10% of kcal; replace with unsaturated fats"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Macronutrients", front="kcal per gram: carbohydrate, protein, fat, alcohol", back="4, 4, 9, 7"),
        Flashcard(concept="Dietary Reference Intakes", front="RDA vs EAR", back="EAR meets the needs of 50% of healthy people; RDA meets 97–98% (EAR + 2 SD)."),
        Flashcard(concept="Dietary Reference Intakes", front="AMDR for fat", back="20–35% of total kcal."),
        Flashcard(concept="Energy Balance and BMR", front="Mifflin-St Jeor for women", back="10 x weight(kg) + 6.25 x height(cm) - 5 x age - 161"),
        Flashcard(concept="Lipids and Lipoproteins", front="What does HDL do?", back="Reverse cholesterol transport — carries cholesterol from tissues back to the liver."),
        Flashcard(concept="Water-Soluble Vitamins", front="Niacin deficiency", back="Pellagra: the 3 Ds — dermatitis, diarrhea, dementia (fourth D: death)."),
        Flashcard(concept="Fat-Soluble Vitamins", front="Why are vitamins A and D a toxicity risk?", back="They are fat-soluble and stored in liver and adipose tissue, so excess accumulates."),
        Flashcard(concept="Protein Quality and Amino Acids", front="Complementary proteins", back="Two incomplete plant proteins whose limiting amino acids offset each other — e.g. rice (low lysine) + beans (low methionine)."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Water-Soluble Vitamins", "Fat-Soluble Vitamins", "Lipids and Lipoproteins", "Protein Quality and Amino Acids", "Energy Balance and BMR"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Nutrition basics", concepts=["Macronutrients", "Dietary Reference Intakes", "Energy Balance and BMR"]),
        Unit(name="The macronutrients in depth", concepts=["Carbohydrate Digestion and Glycemic Index", "Protein Quality and Amino Acids", "Lipids and Lipoproteins"]),
        Unit(name="Micronutrients and the lifespan", concepts=["Fat-Soluble Vitamins", "Water-Soluble Vitamins", "Minerals and Electrolytes", "Nutrition Across the Lifespan"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        overview="The midterm covers weeks 1–6: DRIs and labels, the three macronutrients from digestion "
                 "to function, and energy balance. Calculations are a large share — bring a calculator.",
        topics=[
            StudyGuideTopic(name="Macronutrient math", importance="Label and AMDR calculations appear on every past exam.",
                            concepts=["Macronutrients", "Dietary Reference Intakes"]),
            StudyGuideTopic(name="Digestion pathways", importance="Know the enzyme and site for each macronutrient.",
                            concepts=["Carbohydrate Digestion and Glycemic Index", "Lipids and Lipoproteins"]),
            StudyGuideTopic(name="Protein quality", importance="Short answer on complementary proteins.",
                            concepts=["Protein Quality and Amino Acids"]),
            StudyGuideTopic(name="Energy balance", importance="One Mifflin-St Jeor problem with an activity factor.",
                            concepts=["Energy Balance and BMR"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Macronutrients", difficulty="medium", days_ago=48, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(question="A granola bar has 4 g protein, 25 g carbohydrate and 7 g fat. Its energy content is about:",
                             options=["179 kcal", "144 kcal", "207 kcal", "36 kcal"],
                             correct_answer="179 kcal",
                             explanation="4x4 + 25x4 + 7x9 = 16 + 100 + 63 = 179 kcal."),
                QuizQuestion(question="The AMDR for carbohydrate is:",
                             options=["45–65% of kcal", "10–35% of kcal", "20–35% of kcal", "5–10% of kcal"],
                             correct_answer="45–65% of kcal",
                             explanation="Protein is 10–35%, fat 20–35%."),
                QuizQuestion(question="Which macronutrient provides the most energy per gram?",
                             options=["Fat", "Protein", "Carbohydrate", "Fiber"],
                             correct_answer="Fat",
                             explanation="Fat provides 9 kcal/g."),
                QuizQuestion(question="Lactose is broken down by lactase into:",
                             options=["Glucose and galactose", "Glucose and fructose", "Two glucose molecules", "Galactose and fructose"],
                             correct_answer="Glucose and galactose",
                             explanation="Sucrose gives glucose + fructose; maltose gives two glucose."),
            ],
        ),
        QuizAttempt(
            concept="Water-Soluble Vitamins", difficulty="medium", days_ago=4, state="abandoned", correct=[0, 3],
            questions=[
                QuizQuestion(question="Pellagra results from a deficiency of:",
                             options=["Niacin", "Thiamin", "Riboflavin", "Vitamin C"],
                             correct_answer="Niacin",
                             explanation="Pellagra presents as dermatitis, diarrhea and dementia."),
                QuizQuestion(question="Why can high folate intake mask a vitamin B12 deficiency?",
                             options=["It corrects the anemia while nerve damage progresses", "It blocks intrinsic factor",
                                      "It increases B12 excretion", "It causes pernicious anemia"],
                             correct_answer="It corrects the anemia while nerve damage progresses",
                             explanation="Folate fixes the megaloblastic anemia but not the neurological damage of B12 deficiency."),
                QuizQuestion(question="Wernicke-Korsakoff syndrome in chronic alcohol use is linked to which vitamin?",
                             options=["Thiamin", "Niacin", "Folate", "Vitamin B6"],
                             correct_answer="Thiamin",
                             explanation="Alcohol impairs thiamin absorption and use."),
                QuizQuestion(question="Vitamin C is required for the synthesis of:",
                             options=["Collagen", "Rhodopsin", "Clotting factors", "Hemoglobin"],
                             correct_answer="Collagen",
                             explanation="Scurvy symptoms come from weak collagen."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Folate vs B12",
        topic="Water-Soluble Vitamins",
        mode="expository",
        summary_bullets=[
            "Both folate and B12 deficiency cause megaloblastic anemia",
            "Only B12 deficiency causes neurological damage",
            "Folate supplements can hide B12 deficiency by fixing the blood picture",
        ],
        messages=[
            ChatMessage(role="user", content="I keep missing questions about folate and B12. Why do they both cause the same anemia?"),
            ChatMessage(role="assistant", content="Because they work in the same pathway. B12 is needed to convert methyl-folate into the active form of folate that the cell uses to make DNA. If either one is missing, rapidly dividing cells like red blood cell precursors can't finish DNA synthesis, so they keep growing without dividing. That gives you large, immature cells: megaloblastic anemia."),
            ChatMessage(role="user", content="Okay, so what's the difference between them then?"),
            ChatMessage(role="assistant", content="B12 has a second job that folate doesn't: it's needed to maintain the myelin sheath around nerves. So B12 deficiency adds numbness, tingling, balance problems and eventually irreversible nerve damage. Folate deficiency does not."),
            ChatMessage(role="user", content="And that's why taking a lot of folate is a problem?"),
            ChatMessage(role="assistant", content="Exactly. Large doses of folic acid can push enough DNA synthesis through to correct the anemia, so blood tests look normal, while the nerve damage from B12 deficiency keeps progressing undetected. It's why the UL for folic acid exists and why older adults, who absorb B12 poorly because of low stomach acid and intrinsic factor, get screened for B12 directly."),
        ],
    ),
)
