"""Computer Engineering seed pack: QST SI 480 — The Business of Technology Innovation."""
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
# QST SI 480 — The Business of Technology Innovation
# ---------------------------------------------------------------------------

SI480 = Course(
    code="QST SI 480",
    name="The Business of Technology Innovation",
    department="Strategy & Innovation",
    credits=4,
    nickname="Tech Business",
    color="#EA580C",
    concepts=[
        Concept(name="Finding Business Ideas", mastery=0.96,
                description="Where opportunities actually come from: a problem you have lived with, a "
                            "shift in cost or regulation, or a technology that just became affordable."),
        Concept(name="Evaluating an Opportunity", mastery=0.79,
                description="Telling a good idea from a bad one before building it — is the problem "
                            "painful, frequent, and held by someone with a budget to solve it?"),
        Concept(name="Business Model Design", mastery=0.76,
                description="How a business creates, delivers and captures value: the canvas blocks and "
                            "why the same technology can succeed under one model and fail under another."),
        Concept(name="Customer Discovery", mastery=0.66,
                description="Structured interviews that test a problem hypothesis without pitching, and "
                            "listening for what people already do rather than what they say they want."),
        Concept(name="Pricing and Go-to-Market", mastery=0.58,
                description="What to sell and how to sell it: pricing to the value delivered, and "
                            "choosing a sales motion that matches the price and the buyer."),
        Concept(name="The Role of Engineering in a Business", mastery=0.5,
                description="Why the engineering organisation is a cost centre on the income statement "
                            "and the source of the moat in the strategy, and how to argue in both terms."),
        Concept(name="Unit Economics", mastery=0.35,
                description="The profitability of a single customer: contribution margin, cost to "
                            "acquire, lifetime value, and the payback period that ties them together."),
        Concept(name="Business Financial Statements", mastery=0.2,
                description="Reading the balance sheet, income statement and cash flow statement, and "
                            "why a profitable company can still run out of money."),
        Concept(name="Venture Capital and Fundraising", mastery=0.13,
                description="How rounds are priced, what investors underwrite, and the difference "
                            "between a priced equity round and a convertible instrument."),
        Concept(name="Cap Tables and Equity", mastery=0.04,
                description="Who owns what after each round, how the option pool and dilution work, and "
                            "what a founder or an early engineer actually holds."),
    ],
    edges=[
        Edge(source="Finding Business Ideas", target="Evaluating an Opportunity",
             relationship="prerequisite", strength=0.85),
        Edge(source="Customer Discovery", target="Evaluating an Opportunity",
             relationship="prerequisite", strength=0.85),
        Edge(source="Evaluating an Opportunity", target="Business Model Design",
             relationship="prerequisite", strength=0.8),
        Edge(source="Business Model Design", target="Pricing and Go-to-Market",
             relationship="prerequisite", strength=0.8),
        Edge(source="The Role of Engineering in a Business", target="Business Model Design",
             relationship="related", strength=0.6),
        Edge(source="Pricing and Go-to-Market", target="Unit Economics",
             relationship="prerequisite", strength=0.85),
        Edge(source="Unit Economics", target="Business Financial Statements",
             relationship="builds_on", strength=0.7),
        Edge(source="Business Financial Statements", target="Venture Capital and Fundraising",
             relationship="prerequisite", strength=0.75),
        Edge(source="Venture Capital and Fundraising", target="Cap Tables and Equity",
             relationship="prerequisite", strength=0.9),
    ],
    mastery_events=[
        MasteryEvent(concept="Business Model Design", delta=0.1, reason="Canvas presentation went well"),
        MasteryEvent(concept="Customer Discovery", delta=0.08, reason="Ten discovery interviews done"),
        MasteryEvent(concept="Business Financial Statements", delta=-0.07,
                     reason="Confused net income with cash"),
    ],
    categories=[
        Category(name="Case Write-ups", weight=0.25, drop_lowest=1),
        Category(name="Team Venture Project", weight=0.4),
        Category(name="Exams", weight=0.35),
    ],
    assignments=[
        Assignment(title="Case Write-up 1: Finding and Screening Ideas", category="Case Write-ups",
                   type="homework", due_in_days=-61, points_possible=30, points_earned=28),
        Assignment(title="Customer Discovery: Ten Interviews and Findings", category="Team Venture Project",
                   type="project", due_in_days=-47, points_possible=40, points_earned=37),
        Assignment(title="Business Model Canvas Presentation", category="Team Venture Project",
                   type="project", due_in_days=-33, points_possible=50, points_earned=46),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-19, points_possible=100, points_earned=79, is_midterm=True),
        Assignment(title="Case Write-up 2: Reading a Startup's Financials", category="Case Write-ups",
                   type="homework", due_in_days=-5, points_possible=30, points_earned=20),
        Assignment(title="Pricing and Go-to-Market Memo", category="Team Venture Project",
                   type="homework", due_in_days=9, points_possible=30),
        Assignment(title="Final Venture Pitch", category="Team Venture Project", type="project",
                   due_in_days=23, points_possible=100),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=36, points_possible=100),
    ],
    notes=[
        Note(
            title="Customer discovery — the questions that actually worked",
            tags=["discovery", "interviews", "venture project"],
            concepts=["Customer Discovery", "Evaluating an Opportunity"],
            body=(
                "Ten interviews done for the venture project. The first three were nearly useless and "
                "the last four were good, so recording what changed.\n\n"
                "## What went wrong early\n"
                "I described our idea and asked whether they would use it. Everyone was polite and said "
                "yes. That told me nothing — people say yes to a friendly engineering student describing "
                "a free hypothetical. The lecture phrase for this is that you cannot learn about the "
                "problem by pitching the solution.\n\n"
                "## The questions that worked\n"
                "- \"Walk me through the last time this came up.\" Specific and in the past, so they "
                "recall rather than speculate.\n"
                "- \"What did you do about it?\" If the answer is 'nothing', the pain is not real pain.\n"
                "- \"What does it cost you when it happens?\" Hours, dollars or a missed deadline — this "
                "is where a budget shows up or fails to.\n"
                "- \"What have you already tried?\" Existing workarounds are the real competition, and "
                "they are usually a spreadsheet.\n"
                "- Then silence. Three of the most useful things I heard came after I stopped talking.\n\n"
                "## The screening test from lecture\n"
                "A good opportunity needs all three: the problem is PAINFUL, it is FREQUENT, and the "
                "person who has it has a BUDGET. Ours is painful and has a budget but happens maybe "
                "twice a year, which is why the willingness-to-pay answers were soft. Frequency is the "
                "one we talked ourselves out of checking.\n\n"
                "## What I would tell past me\n"
                "Interviews are not validation, they are disconfirmation attempts. If no interview could "
                "possibly have made us drop the idea, the interviews were theatre."
            ),
        ),
        Note(
            title="Three statements, and why profit is not cash",
            tags=["financials", "case2", "struggling"],
            concepts=["Business Financial Statements", "Unit Economics"],
            body=(
                "Case Write-up 2 was my worst grade of the semester. The whole thing turned on one "
                "distinction I did not have, so writing it down properly.\n\n"
                "## What each statement is for\n"
                "```\n"
                "balance sheet       a SNAPSHOT at one instant   what you own and owe\n"
                "income statement    a PERIOD                    revenue minus expenses -> profit\n"
                "cash flow statement a PERIOD                    cash actually in and out\n"
                "```\n"
                "The accounting equation holds on the balance sheet at every instant:\n"
                "```\n"
                "Assets = Liabilities + Shareholders' Equity\n"
                "```\n\n"
                "## The part I got wrong\n"
                "I read a positive net income and concluded the company was fine. It was running out of "
                "money. Revenue is recognised when it is EARNED, not when it is COLLECTED, so a company "
                "can book a sale, show profit, and be waiting ninety days for the customer to pay. "
                "Meanwhile it has already paid its suppliers and its staff. The gap sits in accounts "
                "receivable and inventory on the balance sheet, and only the cash flow statement shows "
                "the squeeze.\n\n"
                "The mirror image: depreciation is an expense on the income statement that moves no cash "
                "at all. That is why the cash flow statement starts from net income and adds it back.\n\n"
                "## Margins, which I also fumbled\n"
                "```\n"
                "gross margin      = (Revenue - COGS) / Revenue        can the product pay for itself\n"
                "contribution margin per unit = price - variable cost  what one more sale contributes\n"
                "net margin        = Net Income / Revenue              after everything\n"
                "```\n"
                "For the venture project: a high gross margin is what makes software fundable, because "
                "every additional customer carries almost no extra cost of goods. A hardware venture "
                "with a 20 percent gross margin needs a completely different plan for the same idea."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="si480-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for QST SI 480 The Business of Technology Innovation: an entrepreneurship "
                    "course for engineering students, built around cases and a semester venture project.",
            concept_notes=[
                ConceptNote(name="Finding Business Ideas", description="Weeks 1-2, with the first case."),
                ConceptNote(name="Business Model Design",
                            description="Weeks 5-6; the canvas presentation is graded here."),
                ConceptNote(name="Business Financial Statements",
                            description="Weeks 9-10, the hardest unit for engineering students."),
                ConceptNote(name="Venture Capital and Fundraising",
                            description="Weeks 12-13, leading into the final pitch."),
            ],
            extracted_text=(
                "QST SI 480 The Business of Technology Innovation — 4 units\n"
                "Boston University Questrom School of Business, Strategy and Innovation\n"
                "Section A1, HAR 322, Mondays 6:30-9:15 pm.\n"
                "Enrollment: open to ENG sophomores, juniors and seniors only.\n\n"
                "Course Description: Provides an introduction to entrepreneurship and business for the "
                "engineer. Topics include finding business ideas; recognizing good from bad; "
                "understanding the importance of business model; turning technology into a business, "
                "including what to sell and how to sell it; the role of engineering within a business; "
                "business financial statements; and startups and venture capital, including starting a "
                "company or joining a startup.\n\n"
                "A note on the audience: this course assumes you can build things and assumes you have "
                "never read a balance sheet. No prior business coursework is expected, and none of the "
                "finance material is as hard as the mathematics you already do. The difficulty is "
                "vocabulary and judgement, not technique.\n\n"
                "Grading\n"
                "  Case write-ups (lowest dropped)   25%\n"
                "  Team venture project              40%\n"
                "  Midterm and final exams           35%\n\n"
                "The venture project runs all semester in teams of four. You will pick a technology, "
                "interview at least ten potential customers, build and defend a business model, price "
                "it, and pitch it to a panel in the final session. Teams may not change after week 4.\n\n"
                "Schedule\n"
                "  1-2    Where ideas come from; screening good opportunities from bad ones\n"
                "  3-4    Customer discovery; interviewing without pitching\n"
                "  5-6    Business models; the canvas; why the model can matter more than the technology\n"
                "  7      What to sell and how to sell it: pricing and the sales motion\n"
                "  8      MIDTERM EXAM; the role of engineering within a business\n"
                "  9-10   Business financial statements: balance sheet, income statement, cash flow\n"
                "  11     Unit economics: contribution margin, cost to acquire, lifetime value\n"
                "  12-13  Startups and venture capital; rounds, dilution and cap tables\n"
                "  14     Final venture pitch to the panel; joining a startup versus starting one\n"
            ),
        ),
        Document(
            file_name="si480-financial-statements-primer.pdf",
            category="reading",
            summary="Primer handed out before the financial statements unit: the three statements, how "
                    "they connect, and the engineer's usual misreading of profit as cash.",
            concept_notes=[
                ConceptNote(name="Business Financial Statements",
                            description="The three statements and the links between them."),
                ConceptNote(name="Unit Economics",
                            description="Gross versus contribution margin, and why the difference bites."),
            ],
            extracted_text=(
                "SI 480 Primer: Reading a Company's Financial Statements\n\n"
                "Three statements, three questions. The BALANCE SHEET answers 'what does the company own "
                "and owe, right now?' It is a snapshot at a single instant, and it always balances: "
                "Assets = Liabilities + Shareholders' Equity. The INCOME STATEMENT answers 'did the "
                "company make a profit over this period?' It runs from revenue down through costs to net "
                "income. The CASH FLOW STATEMENT answers 'where did the money actually go over this "
                "period?' and separates operating, investing and financing activity.\n\n"
                "Profit is not cash, and this is the single most important idea in the unit. Under "
                "accrual accounting, revenue is recorded when it is EARNED, not when the customer pays. "
                "A company that ships in March and gets paid in June books March revenue and March "
                "profit while its bank balance falls. The difference accumulates in accounts receivable "
                "and in inventory. A growing company with real profits can fail purely on timing, which "
                "is why the cash flow statement exists as a separate document rather than a footnote.\n\n"
                "The reconciliation. The cash flow statement begins at net income and adjusts it back "
                "toward cash: it adds back non-cash expenses such as depreciation and amortisation, then "
                "corrects for changes in working capital. An increase in receivables is a use of cash; an "
                "increase in payables is a source of it.\n\n"
                "Margins. Gross margin is (Revenue minus Cost of Goods Sold) divided by Revenue, and it "
                "tells you whether the product can ever pay for the company around it. Contribution "
                "margin per unit is price minus variable cost, and it tells you what one additional sale "
                "is worth. Net margin is net income over revenue, after everything. Software ventures "
                "typically show high gross margins because an additional customer costs almost nothing "
                "to serve; hardware ventures rarely do, and the business plans that follow from the two "
                "cases look nothing alike.\n\n"
                "What this means for an engineer. Your engineering organisation appears as an expense on "
                "the income statement and as the company's defensibility in its strategy. Learning to "
                "make both arguments about the same work is most of what this unit is for.\n"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Business Financial Statements", front="The three financial statements, and what each answers",
                  back="Balance sheet: what is owned and owed at an instant. Income statement: profit "
                       "over a period. Cash flow statement: cash in and out over a period."),
        Flashcard(concept="Business Financial Statements", front="The accounting equation",
                  back="Assets = Liabilities + Shareholders' Equity. It holds on the balance sheet at "
                       "every instant."),
        Flashcard(concept="Business Financial Statements", front="How can a profitable company run out of cash?",
                  back="Revenue is booked when earned, not collected. Receivables and inventory tie up "
                       "cash while the income statement already shows the profit."),
        Flashcard(concept="Unit Economics", front="Gross margin",
                  back="(Revenue - COGS) / Revenue. It says whether the product can pay for the company "
                       "around it — the reason software and hardware ventures need different plans."),
        Flashcard(concept="Evaluating an Opportunity", front="Three screens for a good opportunity",
                  back="The problem is painful, it is frequent, and whoever has it holds a budget. "
                       "Failing any one of the three usually sinks the idea."),
        Flashcard(concept="Customer Discovery", front="Why not pitch during a discovery interview?",
                  back="People agree politely with hypotheticals. Ask what they did last time the "
                       "problem came up and what it cost them — past behaviour, not predicted behaviour."),
        Flashcard(concept="Venture Capital and Fundraising", front="Pre-money versus post-money valuation",
                  back="Pre-money is the company's value before the new investment; post-money is "
                       "pre-money plus the amount raised. Investor ownership = raise / post-money."),
        Flashcard(concept="Cap Tables and Equity", front="What is dilution?",
                  back="Issuing new shares means existing shareholders own a smaller percentage of a "
                       "company that is, if the round went well, worth more in total."),
        Flashcard(concept="Venture Capital and Fundraising", front="SAFE or convertible note versus a priced round",
                  back="It defers setting a valuation until a later priced round, converting then — "
                       "faster and cheaper to paper, at the cost of uncertain final ownership."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Cap Tables and Equity", "Venture Capital and Fundraising", "Business Financial Statements", "Unit Economics", "Customer Discovery"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Opportunities", concepts=["Finding Business Ideas", "Evaluating an Opportunity", "Customer Discovery"]),
        Unit(name="Building the business", concepts=["Business Model Design", "Pricing and Go-to-Market", "The Role of Engineering in a Business", "Unit Economics"]),
        Unit(name="Money", concepts=["Business Financial Statements", "Venture Capital and Fundraising", "Cap Tables and Equity"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="standard",
        overview=(
            "The Midterm covers weeks 1-7: where ideas come from, screening them, customer discovery, "
            "the business model canvas, and pricing and go-to-market. Financial statements and venture "
            "capital are NOT on it — those are the second half. The exam is short-answer and case-based "
            "rather than quantitative: you will be handed a one-paragraph venture and asked to screen "
            "it, model it and price it, with reasoning carrying the marks rather than the verdict."
        ),
        topics=[
            StudyGuideTopic(
                name="Screening an opportunity",
                importance="The opening question almost every year. Apply painful, frequent and "
                           "budget-holding to the case given, and say which screen it fails.",
                concepts=["Finding Business Ideas", "Evaluating an Opportunity"],
            ),
            StudyGuideTopic(
                name="Customer discovery method",
                importance="Expect to be asked to write interview questions, or to say why a given set "
                           "is bad. Leading questions and pitching are the errors being tested.",
                concepts=["Customer Discovery"],
            ),
            StudyGuideTopic(
                name="The business model canvas",
                importance="The heaviest block. Know all nine blocks, and be ready to argue that the "
                           "same technology succeeds under one model and fails under another.",
                concepts=["Business Model Design"],
            ),
            StudyGuideTopic(
                name="Pricing and the sales motion",
                importance="Price to the value delivered, not to cost plus a margin, and match the sales "
                           "motion to the price point — a cheap product cannot carry a field sales team.",
                concepts=["Pricing and Go-to-Market", "The Role of Engineering in a Business"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Business Model Design", difficulty="easy", days_ago=20,
            questions=[
                QuizQuestion(
                    question="In the Business Model Canvas, which block describes who you create value "
                             "for?",
                    options=["Customer Segments", "Key Activities", "Cost Structure", "Channels"],
                    correct_answer="Customer Segments",
                    explanation="Channels describe how you reach them and Key Activities what you do; "
                                "the segments block names the groups themselves.",
                ),
                QuizQuestion(
                    question="Beyond what the technology does, what question does a business model "
                             "answer?",
                    options=["How the business creates, delivers and captures value",
                             "Which programming language the product should use",
                             "How many engineers the company should hire",
                             "What the patent claims cover"],
                    correct_answer="How the business creates, delivers and captures value",
                    explanation="Capture is the part engineers most often leave out: a model that "
                                "creates value but cannot capture any of it is not a business.",
                ),
                QuizQuestion(
                    question="In this course, what does telling a good idea from a bad one mainly test?",
                    options=["Whether a real customer has a problem they will pay to solve",
                             "Whether the underlying technology is novel",
                             "Whether the founder is sufficiently passionate",
                             "Whether any competitor already exists"],
                    correct_answer="Whether a real customer has a problem they will pay to solve",
                    explanation="Novelty and passion are neither necessary nor sufficient, and "
                                "competitors are usually evidence that a market exists.",
                ),
                QuizQuestion(
                    question="How does a value proposition differ from the product?",
                    options=["The value proposition is the customer's gain; the product is how it is "
                             "delivered",
                             "They are two names for the same thing",
                             "The value proposition is the price charged",
                             "The product is the size of the addressable market"],
                    correct_answer="The value proposition is the customer's gain; the product is how it "
                                   "is delivered",
                    explanation="Stating the proposition in the customer's terms is what allows the same "
                                "value to be delivered by a different product later.",
                ),
            ],
            correct=[0, 1, 2, 3],
        ),
        QuizAttempt(
            concept="Business Financial Statements", difficulty="hard", days_ago=8,
            questions=[
                QuizQuestion(
                    question="Which statement shows a company's financial position at a single point in "
                             "time?",
                    options=["The balance sheet", "The income statement", "The cash flow statement",
                             "The statement of retained earnings"],
                    correct_answer="The balance sheet",
                    explanation="The other statements cover a period. The balance sheet is a snapshot, "
                                "which is why it balances at that instant.",
                ),
                QuizQuestion(
                    question="What is the fundamental accounting equation?",
                    options=["Assets = Liabilities + Shareholders' Equity",
                             "Assets = Liabilities - Shareholders' Equity",
                             "Revenue - Expenses = Assets",
                             "Cash = Assets + Liabilities"],
                    correct_answer="Assets = Liabilities + Shareholders' Equity",
                    explanation="Everything the company owns was funded either by someone it owes or by "
                                "its owners, so the two sides must agree.",
                ),
                QuizQuestion(
                    question="Why can a profitable company still run out of cash?",
                    options=["Revenue is recognised when earned rather than collected, so receivables "
                             "and inventory tie up cash",
                             "Net income is always negative in a company's first year",
                             "Depreciation is a large cash outflow",
                             "Raising equity financing reduces the cash balance"],
                    correct_answer="Revenue is recognised when earned rather than collected, so "
                                   "receivables and inventory tie up cash",
                    explanation="Accrual accounting books the sale before the money arrives, while "
                                "suppliers and payroll have already been paid. Depreciation is the "
                                "opposite case: an expense that moves no cash.",
                ),
                QuizQuestion(
                    question="How is gross margin calculated?",
                    options=["(Revenue - COGS) / Revenue", "Revenue - Operating Expenses",
                             "Net Income / Revenue", "Revenue / COGS"],
                    correct_answer="(Revenue - COGS) / Revenue",
                    explanation="It is the share of each revenue dollar left after the direct cost of "
                                "delivering the product. Net income over revenue is net margin instead.",
                ),
            ],
            correct=[0, 1],
        ),
        QuizAttempt(
            concept="Venture Capital and Fundraising", difficulty="medium", days_ago=3,
            questions=[
                QuizQuestion(
                    question="In a priced equity round, what does the pre-money valuation refer to?",
                    options=["The company's value before the new investment is added",
                             "The company's value once the round has closed",
                             "The total amount the investors are putting in",
                             "The founders' combined salary budget"],
                    correct_answer="The company's value before the new investment is added",
                    explanation="Post-money is pre-money plus the amount raised, and the distinction "
                                "decides exactly how much of the company the investors receive.",
                ),
                QuizQuestion(
                    question="A startup raises 2 million dollars on an 8 million dollar pre-money "
                             "valuation. What are the post-money valuation and the investors' stake?",
                    options=["10 million dollars and 20 percent", "10 million dollars and 25 percent",
                             "8 million dollars and 25 percent", "12 million dollars and 16.7 percent"],
                    correct_answer="10 million dollars and 20 percent",
                    explanation="Post-money is 8 + 2 = 10 million, and the investors' share is the raise "
                                "over post-money: 2/10, or 20 percent.",
                ),
                QuizQuestion(
                    question="What does dilution mean for existing shareholders?",
                    options=["They own a smaller percentage after new shares are issued",
                             "The company's valuation has fallen",
                             "They lose their liquidation preference",
                             "The employee option pool is cancelled"],
                    correct_answer="They own a smaller percentage after new shares are issued",
                    explanation="A smaller slice is not automatically worse: in a good round it is a "
                                "smaller percentage of a substantially more valuable company.",
                ),
                QuizQuestion(
                    question="How does a SAFE or convertible note differ from a priced round?",
                    options=["It defers setting a valuation until a later priced round",
                             "It gives the investor a board seat immediately",
                             "It is debt that must be repaid in cash on a fixed date",
                             "It can only be used once the company has revenue"],
                    correct_answer="It defers setting a valuation until a later priced round",
                    explanation="Postponing the valuation makes the instrument fast and cheap to paper, "
                                "at the cost of founders not knowing their final dilution yet.",
                ),
            ],
            correct=[0, 2],
        ),
    ],
    session=TutorSession(
        days_ago=2, ended=True,
        name="Why the profitable company in Case 2 was running out of money",
        topic="Business Financial Statements",
        mode="expository",
        summary_bullets=[
            "Separated accrual profit from cash, and located the gap in receivables and inventory.",
            "Traced the cash flow statement's walk from net income back to the change in cash.",
            "Reframed depreciation as the mirror case: an expense that moves no cash at all.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I got Case 2 badly wrong. Net income was positive and growing, so I said the company "
                "was healthy. The answer key says it was about to run out of money. How are both true?"
            )),
            ChatMessage(role="assistant", content=(
                "They are both true because profit and cash are measured by different clocks, and this "
                "is the central idea of the unit rather than a trick in the case. Under accrual "
                "accounting, revenue is recorded when it is EARNED — when you ship, when you deliver — "
                "not when the customer's payment lands. Net income is a statement about what you have "
                "earned. It is not a statement about what you have."
            )),
            ChatMessage(role="assistant", content=(
                "Follow the company in the case through one order. It buys components in January and "
                "pays for them. It pays engineers and assembly staff in February. It ships in March, and "
                "the income statement records the sale and a healthy profit in March. The customer's "
                "terms are net 90, so the money arrives in June. For three months the company has paid "
                "out everything and received nothing, while its income statement looks excellent."
            )),
            ChatMessage(role="user", content=(
                "So where is that gap visible? It has to show up somewhere, or the balance sheet "
                "wouldn't balance."
            )),
            ChatMessage(role="assistant", content=(
                "Exactly the right instinct. It sits in two asset accounts: ACCOUNTS RECEIVABLE, which "
                "is revenue earned but not collected, and INVENTORY, which is cash converted into goods "
                "not yet sold. Both are assets, so the balance sheet balances perfectly while the bank "
                "account drains. And notice what growth does here — the faster the company grows, the "
                "more orders it is funding in advance, so growth makes the squeeze worse, not better."
            )),
            ChatMessage(role="assistant", content=(
                "That is why the cash flow statement exists as its own document. It starts at net "
                "income and walks back to reality: add back non-cash expenses, then subtract the "
                "increase in receivables and inventory. In the case, that walk turns a positive net "
                "income into negative operating cash flow, and the number at the bottom is the one that "
                "tells you how many months are left."
            )),
            ChatMessage(role="user", content=(
                "You said add back non-cash expenses — is depreciation the main one? That's the opposite "
                "problem, right? An expense where no money actually moves."
            )),
            ChatMessage(role="assistant", content=(
                "It is the mirror image, and holding both cases together is how you know you have this. "
                "Depreciation spreads the cost of equipment bought years ago across the periods that "
                "use it, so it reduces profit this year without any cash leaving this year. Receivables "
                "are cash leaving without reducing profit; depreciation is profit falling without cash "
                "leaving. For the exam, read all three statements before judging a company — and if you "
                "can only read one, make it the cash flow statement."
            )),
        ],
    ),
)
