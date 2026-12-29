"""Business Administration seed pack: QST SM 131 — Business, Markets, and Society."""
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
# QST SM 131 — Business, Markets, and Society
# ---------------------------------------------------------------------------

SM131 = Course(
    code="QST SM 131",
    name="Business, Markets, and Society",
    department="Strategy and Innovation",
    nickname="SM 131 Biz & Society",
    color="#0EA5E9",
    concepts=[
        Concept(name="Stakeholder Theory", mastery=0.96,
                description="Freeman's view that firms create value for customers, employees, suppliers, communities and financiers, not only shareholders."),
        Concept(name="Supply and Demand", mastery=0.83,
                description="How market price and quantity are set where supply meets demand, and how shifts in either curve move the equilibrium."),
        Concept(name="Corporate Social Responsibility", mastery=0.76,
                description="Carroll's pyramid of economic, legal, ethical and philanthropic responsibilities, and the debate with Friedman's shareholder view."),
        Concept(name="Market Structures", mastery=0.61,
                description="Perfect competition, monopolistic competition, oligopoly and monopoly, and how each affects pricing power and profits."),
        Concept(name="Externalities", mastery=0.52,
                description="Costs or benefits that fall on third parties outside a transaction, such as pollution, and remedies like Pigouvian taxes and cap-and-trade."),
        Concept(name="Business Ethics Frameworks", mastery=0.47,
                description="Utilitarian, rights-based, justice and virtue approaches to judging a business decision."),
        Concept(name="Price Elasticity of Demand", mastery=0.34,
                description="%change in quantity demanded / %change in price; elastic (|E| > 1) vs inelastic goods and the effect on total revenue."),
        Concept(name="Corporate Governance", mastery=0.2,
                description="How boards, executives and shareholders share control: agency problems, board independence, and executive pay."),
        Concept(name="Globalization and Trade", mastery=0.06,
                description="Comparative advantage, tariffs, global supply chains, and the costs and benefits of offshoring."),
        Concept(name="ESG Reporting", mastery=0.0,
                description="Environmental, social and governance disclosure: frameworks like SASB and GRI, materiality, and greenwashing risk."),
    ],
    edges=[
        Edge(source="Supply and Demand", target="Price Elasticity of Demand", relationship="prerequisite", strength=0.85),
        Edge(source="Supply and Demand", target="Market Structures", relationship="prerequisite", strength=0.75),
        Edge(source="Stakeholder Theory", target="Corporate Social Responsibility", relationship="builds_on", strength=0.8),
        Edge(source="Externalities", target="Corporate Social Responsibility", relationship="related", strength=0.6),
        Edge(source="Business Ethics Frameworks", target="Corporate Social Responsibility", relationship="related", strength=0.65),
        Edge(source="Stakeholder Theory", target="Corporate Governance", relationship="related", strength=0.6),
        Edge(source="Corporate Social Responsibility", target="ESG Reporting", relationship="builds_on", strength=0.7),
        Edge(source="Market Structures", target="Globalization and Trade", relationship="related", strength=0.4),
    ],
    mastery_events=[
        MasteryEvent(concept="Stakeholder Theory", delta=0.1, reason="Strong Patagonia case write-up"),
        MasteryEvent(concept="Price Elasticity of Demand", delta=-0.07, reason="Mixed up elastic and inelastic in Case 2"),
        MasteryEvent(concept="Externalities", delta=0.08, reason="Carbon pricing case discussion"),
        MasteryEvent(concept="Corporate Governance", delta=0.05, reason="Read Boeing board chapter for Case 4"),
    ],
    categories=[
        Category(name="Case Write-ups", weight=0.3),
        Category(name="Team Project", weight=0.25),
        Category(name="Exams", weight=0.45),
    ],
    assignments=[
        Assignment(title="Case 1: Patagonia and the Stakeholder Model", category="Case Write-ups", type="homework",
                   due_in_days=-30, points_possible=20, points_earned=18),
        Assignment(title="Case 2: Uber Surge Pricing and Elasticity", category="Case Write-ups", type="homework",
                   due_in_days=-16, points_possible=20, points_earned=15),
        Assignment(title="Case 3: Carbon Pricing and the Externality Problem", category="Case Write-ups", type="homework",
                   due_in_days=-3, points_possible=20, points_earned=17),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="Team Project Proposal: Industry Analysis", category="Team Project", type="project",
                   due_in_days=17, points_possible=25),
        Assignment(title="Case 4: Boeing 737 MAX and Board Oversight", category="Case Write-ups", type="homework",
                   due_in_days=34, points_possible=20),
        Assignment(title="Team Project Final Presentation", category="Team Project", type="project",
                   due_in_days=54, points_possible=75),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=62, points_possible=100),
    ],
    notes=[
        Note(
            title="Friedman vs Freeman — the core debate",
            tags=["csr", "stakeholders", "midterm"],
            concepts=["Stakeholder Theory", "Corporate Social Responsibility", "Business Ethics Frameworks"],
            body=_t("""
                ## Friedman (1970, NYT Magazine)
                "The social responsibility of business is to increase its profits."
                - Managers are **agents** of shareholders; spending company money on social causes is spending someone else's money.
                - Social goals belong to government and individuals.
                - Caveat people forget: *"while conforming to the basic rules of the society, both those embodied in law and those embodied in ethical custom."*

                ## Freeman (stakeholder theory, 1984)
                - A stakeholder = any group that can affect or is affected by the firm.
                - Managing for stakeholders is how you create long-run value, not a charity add-on.

                ## Carroll's CSR pyramid (bottom -> top)
                1. Economic (be profitable)
                2. Legal (obey the law)
                3. Ethical (do what is right beyond the law)
                4. Philanthropic (be a good corporate citizen)

                **Patagonia** is the class example of all four. Prof's midterm tip: don't just say "stakeholders matter" — name *which* stakeholder, *what* trade-off, and which framework justifies it.
            """),
        ),
        Note(
            title="Elasticity — finally getting it",
            tags=["economics", "elasticity"],
            concepts=["Price Elasticity of Demand", "Supply and Demand"],
            body=_t("""
                **Formula:** E = (% change in Qd) / (% change in P)

                Use the midpoint method so the answer is the same in both directions:
                %dQ = (Q2 - Q1) / ((Q1 + Q2)/2)

                | |E| | Name | Raise price -> total revenue |
                |---|---|---|
                | > 1 | elastic | falls |
                | < 1 | inelastic | rises |
                | = 1 | unit elastic | unchanged |

                **Example from Case 2:** surge pricing raises Uber's fare from $20 to $30 and rides drop from 100 to 80.
                %dP = 10/25 = 40%, %dQ = -20/90 = -22%. |E| = 0.56 -> **inelastic**, so revenue goes up ($2,000 -> $2,400).

                I wrote "elastic" on the case because demand *did* drop. Wrong idea: elasticity is about how much it drops **relative** to the price change.

                What makes demand inelastic: few substitutes, necessity, small share of budget, short time horizon (late at night, raining, no subway = inelastic ride demand).
            """),
        ),
    ],
    documents=[
        Document(
            file_name="sm131-syllabus.pdf",
            category="syllabus",
            summary="SM 131 syllabus: introduces how businesses operate within markets and society, covering markets and pricing, stakeholders and CSR, ethics, governance and globalization, graded on case write-ups, a team project and two exams.",
            concept_notes=[
                ConceptNote(name="Grading", description="Case write-ups 30%, team industry project 25%, midterm and final 45%."),
                ConceptNote(name="Case write-ups", description="Two-page memos answering the case questions, due before the class discussion."),
                ConceptNote(name="Team project", description="Teams of five analyze one industry's economics and its social impact, with a proposal and a final presentation."),
            ],
            extracted_text=_t("""
                QST SM 131: Business, Markets, and Society
                Questrom School of Business, Boston University

                Course Overview
                Business does not operate in a vacuum. This course introduces the economic, social and political environment in which firms compete. We study how markets set prices, when markets fail, how firms balance the interests of shareholders and other stakeholders, and how companies are governed and held accountable.

                Learning Goals
                1. Apply basic microeconomic tools (supply, demand, elasticity) to business decisions.
                2. Analyze a company's responsibilities to its stakeholders using ethical frameworks.
                3. Evaluate corporate governance structures and their failures.
                4. Assess the opportunities and risks of operating in a global economy.

                Assessment
                Case Write-ups (30%): four short memos, due at the start of the case discussion.
                Team Industry Project (25%): proposal (week 9) and final presentation (week 14).
                Midterm Exam (20%) and Final Exam (25%).

                Weekly Topics
                Weeks 1-2: What is a business? Value creation and stakeholders
                Weeks 3-4: Markets, supply and demand, elasticity
                Weeks 5-6: Market structures and market failure; externalities
                Week 7: Midterm exam
                Weeks 8-9: Ethics frameworks and corporate social responsibility
                Weeks 10-11: Corporate governance; case: Boeing 737 MAX
                Weeks 12-13: Globalization, trade, and ESG reporting
                Week 14: Team presentations

                Participation
                Come prepared to discuss the assigned case. Cold calls are part of the course.
            """),
        ),
        Document(
            file_name="sm131-week6-externalities-slides.pdf",
            category="lecture_notes",
            summary="Week 6 lecture slides on market failure: negative and positive externalities, the gap between private and social cost, and policy responses such as Pigouvian taxes, cap-and-trade and the Coase theorem.",
            concept_notes=[
                ConceptNote(name="Negative externality", description="A cost imposed on third parties, so the market produces more than the socially optimal quantity."),
                ConceptNote(name="Pigouvian tax", description="A tax equal to the external cost per unit, which makes producers internalize it."),
                ConceptNote(name="Cap-and-trade", description="Government caps total emissions and lets firms trade permits, so cuts happen where they are cheapest."),
                ConceptNote(name="Coase theorem", description="With clear property rights and low transaction costs, private bargaining can reach the efficient outcome."),
            ],
            extracted_text=_t("""
                Week 6: When Markets Fail - Externalities

                Definition
                An externality is a cost or benefit of an economic activity that falls on someone who is not part of the transaction.
                Negative: a factory's emissions raise asthma rates in the surrounding neighborhood.
                Positive: a homeowner's vaccination reduces disease risk for neighbors.

                Private vs. Social Cost
                Marginal Social Cost = Marginal Private Cost + Marginal External Cost.
                When firms only pay the private cost, the supply curve sits too low and the market produces more than the socially efficient quantity. The difference is a deadweight loss to society.

                Policy Responses
                1. Pigouvian tax: set a per-unit tax equal to the marginal external cost. Example: a carbon tax of $50 per ton of CO2.
                2. Cap-and-trade: set a total emissions cap and issue tradable permits. Firms that can cut emissions cheaply sell permits to firms that cannot. Example: the EU Emissions Trading System, RGGI in the northeastern U.S.
                3. Regulation: direct limits or technology standards.
                4. Coase theorem: if property rights are clear and bargaining is cheap, the affected parties can negotiate an efficient outcome without government.

                Discussion Question for Case 3
                Why might a firm voluntarily support a carbon price that raises its own costs? Consider reputation, regulatory certainty, and competitors with dirtier operations.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Price Elasticity of Demand", front="Price elasticity of demand formula?", back="% change in quantity demanded / % change in price. |E| > 1 is elastic, |E| < 1 is inelastic."),
        Flashcard(concept="Price Elasticity of Demand", front="If demand is inelastic and a firm raises its price, what happens to total revenue?", back="It rises, because quantity falls proportionally less than price rises."),
        Flashcard(concept="Externalities", front="What is a negative externality?", back="A cost of an activity borne by third parties outside the transaction (e.g. pollution)."),
        Flashcard(concept="Externalities", front="What is a Pigouvian tax?", back="A per-unit tax equal to the marginal external cost, forcing producers to internalize it."),
        Flashcard(concept="Corporate Social Responsibility", front="Carroll's CSR pyramid, bottom to top?", back="Economic, legal, ethical, philanthropic."),
        Flashcard(concept="Corporate Social Responsibility", front="Friedman's view of corporate social responsibility?", back="A business's social responsibility is to increase its profits within the rules of the game (law and ethical custom)."),
        Flashcard(concept="Corporate Governance", front="What is an agency problem?", back="Conflict when managers (agents) act in their own interest rather than the shareholders' (principals)."),
        Flashcard(concept="Market Structures", front="Which market structure has a few large firms whose decisions depend on each other?", back="Oligopoly (e.g. U.S. airlines, wireless carriers)."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam review", concepts=["Price Elasticity of Demand", "Externalities", "Market Structures", "Corporate Social Responsibility"],
                exam="Midterm Exam", days_ago=2),
        CardSet(name="Weak spots", concepts=["Corporate Governance", "Price Elasticity of Demand"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Markets", concepts=["Supply and Demand", "Price Elasticity of Demand", "Market Structures", "Externalities", "Globalization and Trade"]),
        Unit(name="Business and society", concepts=["Stakeholder Theory", "Corporate Social Responsibility", "Business Ethics Frameworks"]),
        Unit(name="Governance and reporting", concepts=["Corporate Governance", "ESG Reporting"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        overview="The midterm covers weeks 1-6: value creation and stakeholders, supply and demand, elasticity, market structures and externalities. Format: 25 multiple choice questions plus one short case analysis applying a stakeholder or ethics framework.",
        topics=[
            StudyGuideTopic(name="Markets and pricing",
                            importance="About half the multiple choice; expect at least one elasticity calculation with the midpoint method.",
                            concepts=["Supply and Demand", "Price Elasticity of Demand", "Market Structures"]),
            StudyGuideTopic(name="Stakeholders and CSR",
                            importance="The short case analysis is graded on naming specific stakeholders and trade-offs.",
                            concepts=["Stakeholder Theory", "Corporate Social Responsibility"]),
            StudyGuideTopic(name="Market failure",
                            importance="Know the difference between a Pigouvian tax and cap-and-trade, with an example of each.",
                            concepts=["Externalities"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Price Elasticity of Demand", difficulty="medium", days_ago=33,
            questions=[
                QuizQuestion(
                    question="A coffee shop raises its latte price by 10% and sells 25% fewer lattes. Demand is:",
                    options=["Elastic", "Inelastic", "Unit elastic", "Perfectly inelastic"], correct_answer="Elastic",
                    explanation="|E| = 25% / 10% = 2.5 > 1."),
                QuizQuestion(
                    question="Which good is most likely to have inelastic demand?",
                    options=["Insulin", "A specific brand of potato chips", "Movie tickets", "Restaurant meals"], correct_answer="Insulin",
                    explanation="Necessities with few substitutes have inelastic demand."),
                QuizQuestion(
                    question="If demand for a product is elastic, a price increase will:",
                    options=["Decrease total revenue", "Increase total revenue", "Leave total revenue unchanged", "Shift the demand curve right"],
                    correct_answer="Decrease total revenue",
                    explanation="Quantity falls by a larger percentage than price rises."),
                QuizQuestion(
                    question="Using the midpoint method, price rises from $4 to $6 and quantity falls from 120 to 80. What is |E|?",
                    options=["1.0", "0.5", "2.0", "1.5"], correct_answer="1.0",
                    explanation="%dQ = 40/100 = 40%, %dP = 2/5 = 40%, so |E| = 1."),
            ],
            correct=[0, 1],
        ),
        QuizAttempt(
            concept="Stakeholder Theory", difficulty="easy", days_ago=0, state="open",
            questions=[
                QuizQuestion(
                    question="According to Freeman, a stakeholder is:",
                    options=["Any group that can affect or is affected by the firm's objectives", "Only those who own shares",
                             "Only employees and customers", "Government regulators"],
                    correct_answer="Any group that can affect or is affected by the firm's objectives",
                    explanation="Freeman's definition is deliberately broad."),
                QuizQuestion(
                    question="Which statement best reflects Milton Friedman's 1970 essay?",
                    options=["The social responsibility of business is to increase its profits within the rules of the game",
                             "Firms should donate a fixed share of profits to charity",
                             "Managers owe equal duties to all stakeholders",
                             "Corporations should replace governments in solving social problems"],
                    correct_answer="The social responsibility of business is to increase its profits within the rules of the game",
                    explanation="Friedman argued social spending by managers is a tax on shareholders."),
                QuizQuestion(
                    question="In Carroll's pyramid, which responsibility sits at the base?",
                    options=["Economic", "Legal", "Ethical", "Philanthropic"], correct_answer="Economic",
                    explanation="A firm must be profitable before it can meet the other responsibilities."),
            ],
            correct=[0, 1, 2],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Is surge pricing elastic?",
        topic="Price Elasticity of Demand",
        mode="socratic",
        summary_bullets=[
            "Recomputed the Case 2 elasticity with the midpoint method (|E| about 0.56).",
            "Separated 'demand fell' from 'demand is elastic'.",
            "Linked inelastic demand to higher revenue under surge pricing.",
        ],
        messages=[
            ChatMessage(role="user", content="I lost points on the Uber case for saying demand is elastic. Rides went down when surge pricing kicked in, so isn't that elastic?"),
            ChatMessage(role="assistant", content="Almost every demand curve slopes down, so quantity falling is expected. Elasticity asks how big that fall is compared to the price change. In the case, what were the price and quantity before and after surge?"),
            ChatMessage(role="user", content="Price went from $20 to $30 and rides went from 100 to 80."),
            ChatMessage(role="assistant", content="Use the midpoint method. What percent did the price change, and what percent did quantity change? Divide each change by the average of the two values."),
            ChatMessage(role="user", content="Price: 10 / 25 = 40%. Quantity: 20 / 90 = about 22%. So 22 / 40 = 0.56?"),
            ChatMessage(role="assistant", content="Right, |E| is about 0.56, which is less than 1, so demand is inelastic. Check total revenue: $20 x 100 = $2,000 before and $30 x 80 = $2,400 after. When demand is inelastic, raising the price raises revenue. Why might riders late on a rainy night be so unresponsive to price?"),
            ChatMessage(role="user", content="Because there aren't good substitutes then, like the T stopped running and it's raining."),
            ChatMessage(role="assistant", content="Exactly: few substitutes and an urgent need. Put that reasoning in your rewrite and you'll have both the number and the economics behind it."),
        ],
    ),
)
