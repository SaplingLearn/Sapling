"""Business Administration seed pack: QST MK 323 — Marketing Management."""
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
# QST MK 323 — Marketing Management
# ---------------------------------------------------------------------------

MK323 = Course(
    code="QST MK 323",
    name="Marketing Management",
    department="Marketing",
    nickname="MK 323 Marketing",
    color="#EC4899",
    concepts=[
        Concept(name="The Marketing Mix", mastery=0.96,
                description="The 4Ps — product, price, place and promotion — as the levers a manager sets to deliver a positioning."),
        Concept(name="Segmentation, Targeting and Positioning", mastery=0.8,
                description="Dividing a market by demographic, psychographic or behavioral variables, choosing target segments, and owning a position in their minds."),
        Concept(name="Product Life Cycle", mastery=0.77,
                description="Introduction, growth, maturity and decline stages, and how marketing strategy shifts across them."),
        Concept(name="Consumer Decision Process", mastery=0.72,
                description="Need recognition, information search, evaluation of alternatives, purchase, and post-purchase behavior."),
        Concept(name="Brand Equity", mastery=0.63,
                description="The value a brand name adds beyond the product itself; Keller's customer-based brand equity pyramid."),
        Concept(name="Pricing Strategy", mastery=0.55,
                description="Cost-plus, value-based and competitive pricing; skimming vs penetration; tiered and psychological pricing."),
        Concept(name="Customer Lifetime Value", mastery=0.41,
                description="The present value of the margin a customer generates over the relationship: CLV = m x r / (1 + i - r)."),
        Concept(name="Market Research Methods", mastery=0.27,
                description="Qualitative (interviews, focus groups) vs quantitative (surveys, conjoint analysis) research, and sampling bias."),
        Concept(name="Digital Marketing Funnel", mastery=0.08,
                description="Awareness, consideration, conversion and loyalty stages measured with CTR, conversion rate and customer acquisition cost."),
        Concept(name="Channel Strategy", mastery=0.0,
                description="Direct vs indirect distribution, intermediaries, omnichannel retail, and channel conflict."),
    ],
    edges=[
        Edge(source="Market Research Methods", target="Segmentation, Targeting and Positioning", relationship="prerequisite", strength=0.7),
        Edge(source="Segmentation, Targeting and Positioning", target="The Marketing Mix", relationship="prerequisite", strength=0.85),
        Edge(source="Consumer Decision Process", target="Segmentation, Targeting and Positioning", relationship="related", strength=0.55),
        Edge(source="Pricing Strategy", target="The Marketing Mix", relationship="part_of", strength=0.8),
        Edge(source="Channel Strategy", target="The Marketing Mix", relationship="part_of", strength=0.8),
        Edge(source="Brand Equity", target="Pricing Strategy", relationship="related", strength=0.6),
        Edge(source="Product Life Cycle", target="Pricing Strategy", relationship="related", strength=0.5),
        Edge(source="Customer Lifetime Value", target="Digital Marketing Funnel", relationship="related", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Segmentation, Targeting and Positioning", delta=0.12, reason="Oatly positioning map in Case 1"),
        MasteryEvent(concept="Customer Lifetime Value", delta=-0.05, reason="Forgot the discount rate in CLV practice"),
        MasteryEvent(concept="Pricing Strategy", delta=0.08, reason="Netflix tiered pricing case discussion"),
        MasteryEvent(concept="Market Research Methods", delta=0.04, reason="Drafted survey for marketing plan"),
    ],
    categories=[
        Category(name="Case Analyses", weight=0.3),
        Category(name="Marketing Plan Project", weight=0.3),
        Category(name="Exams", weight=0.4),
    ],
    assignments=[
        Assignment(title="Case 1: Positioning Oatly in the U.S. Dairy Aisle", category="Case Analyses", type="homework",
                   due_in_days=-42, points_possible=25, points_earned=23),
        Assignment(title="Case 2: Netflix and Tiered Subscription Pricing", category="Case Analyses", type="homework",
                   due_in_days=-28, points_possible=25, points_earned=21),
        Assignment(title="Marketing Plan Milestone 1: Situation Analysis", category="Marketing Plan Project", type="project",
                   due_in_days=-20, points_possible=40, points_earned=36),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-5, points_possible=100, points_earned=88, is_midterm=True),
        Assignment(title="Case 3: Customer Lifetime Value at a Meal-Kit Startup", category="Case Analyses", type="homework",
                   due_in_days=9, points_possible=25),
        Assignment(title="Marketing Plan Milestone 2: STP and Positioning Map", category="Marketing Plan Project", type="project",
                   due_in_days=22, points_possible=40),
        Assignment(title="Final Marketing Plan Presentation", category="Marketing Plan Project", type="project",
                   due_in_days=42, points_possible=100),
    ],
    notes=[
        Note(
            title="STP → positioning statement",
            tags=["stp", "positioning", "midterm"],
            concepts=["Segmentation, Targeting and Positioning", "The Marketing Mix", "Consumer Decision Process"],
            body=_t("""
                ## Segmentation bases
                - **Demographic:** age, income, household size
                - **Geographic:** region, urban vs rural
                - **Psychographic:** values, lifestyle, personality
                - **Behavioral:** usage rate, occasion, benefits sought, loyalty

                Good segments are **measurable, substantial, accessible, differentiable, actionable**.

                ## Targeting
                Undifferentiated (mass) -> differentiated (several segments) -> concentrated (one niche) -> micromarketing.

                ## Positioning statement template
                > For **[target]** who **[need]**, **[brand]** is the **[frame of reference]** that **[point of difference]** because **[reason to believe]**.

                **Oatly (Case 1):** For eco-conscious urban coffee drinkers who want a creamy plant-based option, Oatly is the oat milk that foams like dairy because it was developed with baristas.

                Positioning drives the 4Ps: premium price, coffee-shop distribution first (place), quirky packaging and ads (promotion). Prof said the exam essay is graded on whether the mix is *consistent* with the positioning.
            """),
        ),
        Note(
            title="CLV formula + worked example",
            tags=["clv", "metrics"],
            concepts=["Customer Lifetime Value", "Pricing Strategy"],
            body=_t("""
                ## Simple CLV (infinite horizon, constant margin and retention)

                **CLV = m x r / (1 + i - r)**
                - m = annual margin per customer
                - r = retention rate (probability they stay another year)
                - i = discount rate

                Some versions add the first-year margin up front: CLV = m x (1 + i) / (1 + i - r). Check which one the problem uses!

                ### Example
                Meal-kit customer: m = $120/yr, r = 0.6, i = 0.1
                CLV = 120 x 0.6 / (1.1 - 0.6) = 72 / 0.5 = **$144**

                If acquisition cost (CAC) is $150, each customer **loses** money. Options: raise retention, raise margin, or cut CAC.

                ### Sensitivity
                Raising r from 0.6 to 0.7: 120 x 0.7 / 0.4 = $210. Retention matters a lot!

                I keep forgetting the discount rate and just doing m / (1 - r). Practice problems 3-5 in the packet before Case 3.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="mk323-syllabus.pdf",
            category="syllabus",
            summary="MK 323 syllabus: core marketing management course on customer analysis, STP, the marketing mix, branding, pricing and marketing metrics, assessed through case analyses, a team marketing plan and a midterm.",
            concept_notes=[
                ConceptNote(name="Grading", description="Case analyses 30%, team marketing plan 30%, midterm exam 40%."),
                ConceptNote(name="Marketing plan", description="Teams build a full marketing plan for a real local business across two milestones and a final presentation."),
                ConceptNote(name="Case prep", description="Each case analysis is a 3-page memo with exhibits, submitted before class."),
                ConceptNote(name="Participation", description="Case discussions rely on cold calls; preparation is expected."),
            ],
            extracted_text=_t("""
                QST MK 323: Marketing Management
                Questrom School of Business, Boston University

                Course Description
                Marketing is the process of creating, communicating and delivering value to customers in a way that also captures value for the firm. This course develops the analytical tools managers use to understand customers, select target markets, and design an integrated marketing program.

                Learning Outcomes
                Students will be able to:
                - Conduct a situation analysis (5Cs: company, customers, competitors, collaborators, context).
                - Segment a market, select targets, and write a positioning statement.
                - Design a consistent marketing mix (product, price, place, promotion).
                - Evaluate marketing decisions using metrics such as customer lifetime value and break-even.

                Readings
                Kotler and Keller, Marketing Management, plus Harvard Business School cases available in the course pack.

                Evaluation
                Case Analyses 30%
                Team Marketing Plan 30% (Milestone 1: 10%, Milestone 2: 10%, Final Presentation: 10%)
                Midterm Exam 40%

                Course Outline
                Module 1: Marketing strategy and the 5Cs
                Module 2: Consumer behavior and market research
                Module 3: Segmentation, targeting and positioning
                Module 4: Product and brand management; the product life cycle
                Module 5: Pricing strategy
                Module 6: Distribution channels and integrated marketing communications
                Module 7: Customer lifetime value and digital marketing metrics

                Professionalism
                Laptops closed during case discussion unless the case requires analysis.
            """),
        ),
        Document(
            file_name="mk323-module5-pricing-slides.pdf",
            category="lecture_notes",
            summary="Module 5 slides on pricing strategy: the three Cs of pricing, value-based versus cost-plus pricing, skimming and penetration strategies, and tiered pricing illustrated with streaming services.",
            concept_notes=[
                ConceptNote(name="Three Cs of pricing", description="Costs set the floor, customer value sets the ceiling, competitors shape where you land between them."),
                ConceptNote(name="Price skimming", description="Launch at a high price to capture early adopters' willingness to pay, then lower it over time."),
                ConceptNote(name="Penetration pricing", description="Launch at a low price to build share quickly, useful with network effects or economies of scale."),
                ConceptNote(name="Tiered pricing", description="Several versions at different prices so customers self-select by willingness to pay."),
            ],
            extracted_text=_t("""
                Module 5: Pricing Strategy

                Why pricing matters
                Price is the only element of the marketing mix that produces revenue; all others produce costs. A 1% price improvement typically has a larger effect on operating profit than a 1% increase in volume.

                The Three Cs of Pricing
                Costs: the price floor. Below it, each sale loses money.
                Customers: perceived value sets the price ceiling.
                Competitors: alternatives determine where between floor and ceiling you can price.

                Approaches
                Cost-plus pricing: unit cost x (1 + markup). Simple but ignores what customers will pay.
                Value-based pricing: start from the customer's economic value and price to capture part of it.
                Competition-based pricing: price relative to the closest alternatives.

                New Product Strategies
                Skimming: high initial price for early adopters (e.g. new gaming consoles). Works when demand is inelastic and the product is hard to copy.
                Penetration: low initial price to grow share fast. Works when demand is price-sensitive or network effects matter.

                Tiered Pricing Example: Streaming Services
                Ad-supported tier, standard tier, premium tier. The ad-supported plan brings in price-sensitive customers; the premium tier captures heavy users. Each tier's features must be different enough that customers sort themselves correctly without cannibalizing the higher tiers.

                Psychological Pricing
                Charm prices ($9.99), anchoring with a high reference price, and decoy options.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="The Marketing Mix", front="What are the 4Ps?", back="Product, price, place (distribution), promotion."),
        Flashcard(concept="Market Research Methods", front="What are the 5Cs of a situation analysis?", back="Company, customers, competitors, collaborators, context."),
        Flashcard(concept="Segmentation, Targeting and Positioning", front="Positioning statement template?", back="For [target] who [need], [brand] is the [frame of reference] that [point of difference] because [reason to believe]."),
        Flashcard(concept="Customer Lifetime Value", front="CLV formula (infinite horizon)?", back="CLV = m x r / (1 + i - r), with margin m, retention r and discount rate i."),
        Flashcard(concept="Pricing Strategy", front="Price skimming vs penetration?", back="Skimming launches high to capture early adopters; penetration launches low to win share fast."),
        Flashcard(concept="Product Life Cycle", front="Stages of the product life cycle?", back="Introduction, growth, maturity, decline."),
        Flashcard(concept="Consumer Decision Process", front="Five stages of the consumer decision process?", back="Need recognition, information search, evaluation of alternatives, purchase decision, post-purchase behavior."),
        Flashcard(concept="Market Research Methods", front="What does conjoint analysis measure?", back="How much customers value each product attribute, by having them choose between bundles of attributes."),
    ],
    card_sets=[
        CardSet(name="Positioning milestone prep", concepts=["Market Research Methods", "Customer Lifetime Value", "Pricing Strategy", "Consumer Decision Process", "Product Life Cycle"],
                exam="Marketing Plan Milestone 2: STP and Positioning Map", days_ago=2),
    ],
    units=[
        Unit(name="Strategy foundations", concepts=["The Marketing Mix", "Segmentation, Targeting and Positioning", "Market Research Methods"]),
        Unit(name="Customers and brands", concepts=["Consumer Decision Process", "Customer Lifetime Value", "Brand Equity"]),
        Unit(name="Product, price and place", concepts=["Product Life Cycle", "Pricing Strategy", "Channel Strategy", "Digital Marketing Funnel"]),
    ],
    study_guide=StudyGuide(
        goal="practice", depth="cram",
        overview="The midterm covers Modules 1-4: the 5Cs, consumer behavior, market research, STP, and product/brand management. Format: short-answer definitions plus a mini-case where you segment a market, write a positioning statement and propose a consistent 4P mix.",
        topics=[
            StudyGuideTopic(name="STP and positioning",
                            importance="The mini-case is worth 40% and is built around a positioning statement.",
                            concepts=["Segmentation, Targeting and Positioning", "The Marketing Mix"]),
            StudyGuideTopic(name="Customers and research",
                            importance="Short answers on the decision process and when to use qualitative vs quantitative research.",
                            concepts=["Consumer Decision Process", "Market Research Methods"]),
            StudyGuideTopic(name="Products and brands",
                            importance="Expect a question applying the product life cycle and Keller's brand equity pyramid.",
                            concepts=["Product Life Cycle", "Brand Equity"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Segmentation, Targeting and Positioning", difficulty="medium", days_ago=36,
            questions=[
                QuizQuestion(
                    question="Segmenting customers by how often they use a product is an example of which basis?",
                    options=["Behavioral", "Demographic", "Psychographic", "Geographic"], correct_answer="Behavioral",
                    explanation="Usage rate, occasions and benefits sought are behavioral variables."),
                QuizQuestion(
                    question="A firm that focuses all its resources on one small, well-defined segment is using:",
                    options=["Concentrated targeting", "Undifferentiated targeting", "Differentiated targeting", "Mass marketing"],
                    correct_answer="Concentrated targeting",
                    explanation="Also called niche marketing."),
                QuizQuestion(
                    question="Which element of a positioning statement explains why customers should believe the claim?",
                    options=["Reason to believe", "Frame of reference", "Target segment", "Point of difference"], correct_answer="Reason to believe",
                    explanation="The reason to believe provides proof for the point of difference."),
                QuizQuestion(
                    question="Which is NOT a criterion for an effective segment?",
                    options=["Identical to competitors' segments", "Measurable", "Substantial", "Actionable"],
                    correct_answer="Identical to competitors' segments",
                    explanation="Segments should be measurable, substantial, accessible, differentiable and actionable."),
            ],
            correct=[0, 1, 2, 3],
        ),
        QuizAttempt(
            concept="Customer Lifetime Value", difficulty="hard", days_ago=7,
            questions=[
                QuizQuestion(
                    question="With margin $100/year, retention 0.8 and discount rate 0.1, what is CLV = m x r / (1 + i - r)?",
                    options=["$266.67", "$500.00", "$80.00", "$400.00"], correct_answer="$266.67",
                    explanation="100 x 0.8 / (1.1 - 0.8) = 80 / 0.3 = 266.67."),
                QuizQuestion(
                    question="Holding everything else constant, increasing the retention rate will:",
                    options=["Increase CLV", "Decrease CLV", "Have no effect on CLV", "Increase CLV only if the discount rate is zero"],
                    correct_answer="Increase CLV",
                    explanation="Higher r raises the numerator and shrinks the denominator."),
                QuizQuestion(
                    question="A customer's CLV is $144 and the cost to acquire them is $150. What should the firm conclude?",
                    options=["Each new customer destroys value at current economics", "The firm should double its acquisition spending",
                             "CLV is irrelevant to acquisition decisions", "The firm is profitable on each customer"],
                    correct_answer="Each new customer destroys value at current economics",
                    explanation="CAC above CLV means acquisition loses money unless retention or margin improves."),
            ],
            correct=[1, 2],
        ),
    ],
    session=TutorSession(
        days_ago=3, ended=True,
        name="Netflix tiers and price discrimination",
        topic="Pricing Strategy",
        mode="socratic",
        summary_bullets=[
            "Identified tiered pricing as a way to let customers self-select by willingness to pay.",
            "Discussed fencing: features must differ enough to avoid cannibalization.",
            "Connected the ad tier to penetration of price-sensitive segments.",
        ],
        messages=[
            ChatMessage(role="user", content="For Case 2, why does Netflix have three tiers instead of just one fair price for everyone?"),
            ChatMessage(role="assistant", content="Think about two customers: a student who watches occasionally and a family that streams in 4K on three TVs. If Netflix had to pick one price, what goes wrong with each customer at a high price, and at a low price?"),
            ChatMessage(role="user", content="At a high price the student cancels. At a low price the family would have paid more, so Netflix leaves money on the table."),
            ChatMessage(role="assistant", content="Exactly. Tiers let each customer pick the version that matches their willingness to pay. But Netflix can't ask people how much they'd pay. What stops the family from just buying the cheapest plan?"),
            ChatMessage(role="user", content="The cheap plan doesn't have 4K and limits screens, so it wouldn't work for them."),
            ChatMessage(role="assistant", content="That's called a fence: a feature difference that heavy users actually care about. If the fences are too weak, high-value customers trade down and the cheaper tier cannibalizes revenue. For your memo, evaluate whether the ad-supported tier is a good penetration move for price-sensitive segments, and whether its fences protect the standard plan."),
        ],
    ),
)
