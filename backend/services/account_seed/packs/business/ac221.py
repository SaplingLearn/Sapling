"""Business Administration seed pack: QST AC 221 — Financial Accounting."""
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
# QST AC 221 — Financial Accounting
# ---------------------------------------------------------------------------

AC221 = Course(
    code="QST AC 221",
    name="Financial Accounting",
    department="Accounting",
    nickname="AC 221 Fin Acct",
    color="#EF4444",
    concepts=[
        Concept(name="The Accounting Equation", mastery=0.96,
                description="Assets = Liabilities + Stockholders' Equity; every transaction keeps both sides in balance."),
        Concept(name="Income Statement", mastery=0.79,
                description="Revenues minus expenses for a period, from gross profit to operating income to net income."),
        Concept(name="Debits and Credits", mastery=0.68,
                description="Debits increase assets, expenses and dividends; credits increase liabilities, equity and revenues."),
        Concept(name="Journal Entries and T-Accounts", mastery=0.62,
                description="Recording each transaction as equal debits and credits, posting to T-accounts, and preparing a trial balance."),
        Concept(name="Balance Sheet", mastery=0.56,
                description="A point-in-time statement of assets, liabilities and equity, split into current and non-current items."),
        Concept(name="Accrual vs Cash Basis", mastery=0.49,
                description="Revenue recognition when earned and expense matching under accrual accounting, versus recording only when cash moves."),
        Concept(name="Adjusting Entries", mastery=0.31,
                description="End-of-period entries for accrued revenues and expenses, deferred (unearned) revenue, prepaid expenses and depreciation."),
        Concept(name="Inventory Costing", mastery=0.24,
                description="FIFO, LIFO and weighted-average methods and how each affects cost of goods sold and ending inventory."),
        Concept(name="Depreciation", mastery=0.13,
                description="Allocating an asset's cost over its useful life: straight-line (cost - salvage) / life and double-declining balance."),
        Concept(name="Statement of Cash Flows", mastery=0.02,
                description="Cash from operating, investing and financing activities; the indirect method starting from net income."),
    ],
    edges=[
        Edge(source="The Accounting Equation", target="Debits and Credits", relationship="prerequisite", strength=0.9),
        Edge(source="Debits and Credits", target="Journal Entries and T-Accounts", relationship="prerequisite", strength=0.9),
        Edge(source="Journal Entries and T-Accounts", target="Adjusting Entries", relationship="builds_on", strength=0.8),
        Edge(source="Accrual vs Cash Basis", target="Adjusting Entries", relationship="prerequisite", strength=0.85),
        Edge(source="Depreciation", target="Adjusting Entries", relationship="part_of", strength=0.6),
        Edge(source="Inventory Costing", target="Income Statement", relationship="related", strength=0.65),
        Edge(source="Income Statement", target="Statement of Cash Flows", relationship="prerequisite", strength=0.75),
        Edge(source="Balance Sheet", target="Statement of Cash Flows", relationship="prerequisite", strength=0.75),
        Edge(source="The Accounting Equation", target="Balance Sheet", relationship="related", strength=0.7),
    ],
    mastery_events=[
        MasteryEvent(concept="Adjusting Entries", delta=-0.09, reason="Missed unearned revenue adjustment on HW 3"),
        MasteryEvent(concept="Debits and Credits", delta=0.1, reason="Connect practice set on normal balances"),
        MasteryEvent(concept="Accrual vs Cash Basis", delta=0.06, reason="Tutor session on revenue recognition"),
        MasteryEvent(concept="Inventory Costing", delta=0.05, reason="Worked FIFO example from lecture"),
    ],
    categories=[
        Category(name="Homework", weight=0.25, drop_lowest=1),
        Category(name="Quizzes", weight=0.15),
        Category(name="Exams", weight=0.6),
    ],
    assignments=[
        Assignment(title="HW 1: The Accounting Equation", category="Homework", type="homework",
                   due_in_days=-52, points_possible=30, points_earned=29),
        Assignment(title="HW 2: Recording Transactions", category="Homework", type="homework",
                   due_in_days=-42, points_possible=30, points_earned=24),
        Assignment(title="Quiz 1: Journal Entries", category="Quizzes", type="quiz",
                   due_in_days=-37, points_possible=20, points_earned=14),
        Assignment(title="HW 3: Adjusting Entries and the Trial Balance", category="Homework", type="homework",
                   due_in_days=-26, points_possible=30, points_earned=20),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-12, points_possible=100, points_earned=72, is_midterm=True),
        Assignment(title="HW 5: Inventory and Cost of Goods Sold", category="Homework", type="homework",
                   due_in_days=9, points_possible=30),
        Assignment(title="Quiz 3: Depreciation Methods", category="Quizzes", type="quiz",
                   due_in_days=23, points_possible=20),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=44, points_possible=100),
    ],
    notes=[
        Note(
            title="Debits and credits — DEALER",
            tags=["debits-credits", "journal-entries"],
            concepts=["Debits and Credits", "Journal Entries and T-Accounts", "The Accounting Equation"],
            body=_t("""
                ## DEALER mnemonic
                - **D**ividends, **E**xpenses, **A**ssets -> increase with a **debit** (left side)
                - **L**iabilities, **E**quity, **R**evenues -> increase with a **credit** (right side)

                Debit just means LEFT. It is not "good" or "bad."

                ## Example entries
                1. Issued stock for $10,000 cash
                   - Dr Cash 10,000 / Cr Common Stock 10,000
                2. Bought supplies on account, $800
                   - Dr Supplies 800 / Cr Accounts Payable 800
                3. Provided services, client will pay next month, $2,500
                   - Dr Accounts Receivable 2,500 / Cr Service Revenue 2,500
                4. Paid rent for this month, $1,200
                   - Dr Rent Expense 1,200 / Cr Cash 1,200

                ## Checks
                - Every entry: total debits = total credits.
                - After posting, trial balance debits = credits (but that does NOT prove every entry is right, e.g. the wrong account with the right amount).

                Quiz 1 mistake: I credited Cash when the customer PAID me. Cash goes UP so it's a debit.
            """),
        ),
        Note(
            title="Adjusting entries — four types",
            tags=["adjusting-entries", "accrual", "midterm"],
            concepts=["Adjusting Entries", "Accrual vs Cash Basis", "Depreciation"],
            body=_t("""
                Adjusting entries happen at period end so revenue is recorded when **earned** and expenses when **incurred** (accrual basis). They never touch Cash.

                | Type | Before adjusting | Adjusting entry |
                |---|---|---|
                | Prepaid expense | Paid cash in advance (asset) | Dr Expense / Cr Prepaid asset |
                | Unearned revenue | Received cash in advance (liability) | Dr Unearned Revenue / Cr Revenue |
                | Accrued expense | Incurred, not yet paid | Dr Expense / Cr Payable |
                | Accrued revenue | Earned, not yet billed | Dr Receivable / Cr Revenue |

                **Depreciation** is a prepaid-style adjustment: Dr Depreciation Expense / Cr Accumulated Depreciation (contra-asset).

                ### HW 3 problem I got wrong
                Customer paid $6,000 on Oct 1 for 6 months of service. By Dec 31, 3 months are earned.
                Dr Unearned Revenue 3,000 / Cr Service Revenue 3,000.
                I recorded all $6,000 as revenue in October. That's cash basis thinking.

                Need to redo the textbook's practice set on accrued wages before the midterm.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="ac221-syllabus.pdf",
            category="syllabus",
            summary="AC 221 syllabus: introductory financial accounting covering the accounting cycle, financial statements, accruals, inventory, long-lived assets and cash flows, graded on homework, quizzes and exams.",
            concept_notes=[
                ConceptNote(name="Grading", description="Homework 25% (lowest dropped), quizzes 15%, exams 60%."),
                ConceptNote(name="Homework platform", description="Homework is completed online in McGraw Hill Connect; three attempts per problem."),
                ConceptNote(name="Calculator policy", description="Only basic non-programmable calculators are allowed on exams."),
            ],
            extracted_text=_t("""
                QST AC 221: Financial Accounting
                Questrom School of Business, Boston University

                Course Description
                Financial accounting is the language of business. This course teaches students how companies record economic events and communicate their financial position and performance to investors, lenders and other external users through the financial statements.

                Course Objectives
                - Analyze transactions using the accounting equation and record them in journal entries.
                - Complete the accounting cycle, including adjusting and closing entries.
                - Prepare and interpret the income statement, balance sheet, statement of stockholders' equity and statement of cash flows.
                - Apply GAAP rules for receivables, inventory, and long-lived assets.

                Required Materials
                Spiceland, Thomas and Herrmann, Financial Accounting, with McGraw Hill Connect access.

                Grading
                Connect Homework 25% (lowest score dropped)
                In-class Quizzes 15%
                Midterm Exam 25%
                Final Exam (cumulative) 35%

                Schedule
                Weeks 1-2: The accounting equation and financial statements (Ch. 1)
                Weeks 3-4: The accounting cycle: debits, credits, journal entries (Ch. 2)
                Weeks 5-6: Accrual accounting and adjusting entries (Ch. 3)
                Week 7: Midterm
                Weeks 8-9: Receivables and inventory: FIFO, LIFO, weighted average (Ch. 5-6)
                Weeks 10-11: Long-lived assets and depreciation (Ch. 7)
                Weeks 12-13: Liabilities, equity, and the statement of cash flows (Ch. 8-11)

                Note: accounting builds cumulatively. Falling behind on journal entries makes later chapters very difficult.
            """),
        ),
        Document(
            file_name="ac221-ch3-accrual-accounting-notes.pdf",
            category="lecture_notes",
            summary="Chapter 3 lecture notes on accrual accounting: the revenue recognition and expense matching principles and the four categories of adjusting entries, with worked examples.",
            concept_notes=[
                ConceptNote(name="Revenue recognition principle", description="Record revenue when the company satisfies its performance obligation, not when cash is received."),
                ConceptNote(name="Matching principle", description="Record expenses in the same period as the revenues they helped generate."),
                ConceptNote(name="Unearned revenue", description="A liability for cash received before the service is performed."),
                ConceptNote(name="Accumulated depreciation", description="A contra-asset account that reduces the book value of equipment."),
            ],
            extracted_text=_t("""
                Chapter 3: The Accounting Cycle - End of the Period

                Accrual-Basis vs. Cash-Basis Accounting
                Under cash-basis accounting, revenues are recorded when cash is received and expenses when cash is paid. GAAP requires accrual-basis accounting, which records revenues when earned and expenses when incurred, regardless of when cash changes hands.

                Revenue Recognition Principle: record revenue when goods or services are provided to customers.
                Expense Recognition (Matching) Principle: record expenses in the same period as the revenues they help produce.

                Adjusting Entries
                Adjusting entries are recorded at the end of each period to update account balances. There are two broad categories:

                Prepayments
                1. Prepaid expenses: cash paid before the expense is incurred. Example: on Oct 1 the company pays $2,400 for one year of insurance. On Dec 31, three months have expired.
                   Dr Insurance Expense 600; Cr Prepaid Insurance 600
                2. Unearned revenues: cash received before the service is provided.
                3. Depreciation of equipment: Dr Depreciation Expense; Cr Accumulated Depreciation.

                Accruals
                4. Accrued expenses: incurred but not yet paid, such as salaries earned by employees in the last week of December.
                   Dr Salaries Expense; Cr Salaries Payable
                5. Accrued revenues: earned but not yet received, such as interest receivable.

                Key point: adjusting entries never involve the Cash account. Each one affects one balance sheet account and one income statement account.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="The Accounting Equation", front="State the accounting equation.", back="Assets = Liabilities + Stockholders' Equity"),
        Flashcard(concept="Debits and Credits", front="Which accounts increase with a debit?", back="Assets, expenses and dividends (DEA in DEALER)."),
        Flashcard(concept="Journal Entries and T-Accounts", front="Journal entry: company receives $5,000 cash in advance for services next month.", back="Dr Cash 5,000 / Cr Unearned Revenue 5,000"),
        Flashcard(concept="Accrual vs Cash Basis", front="Is unearned revenue an asset, liability or revenue?", back="A liability: the company owes the customer a service."),
        Flashcard(concept="Depreciation", front="Straight-line depreciation formula?", back="(Cost - Salvage value) / Useful life"),
        Flashcard(concept="Inventory Costing", front="In a period of rising prices, which method gives the higher cost of goods sold, FIFO or LIFO?", back="LIFO, because the most recent (higher) costs are expensed first."),
        Flashcard(concept="Adjusting Entries", front="Do adjusting entries ever involve Cash?", back="No. Each adjusts one balance sheet account and one income statement account."),
        Flashcard(concept="Statement of Cash Flows", front="What are the three sections of the statement of cash flows?", back="Operating, investing and financing activities."),
        Flashcard(concept="Depreciation", front="What is a contra-asset account? Give an example.", back="An account that reduces an asset's balance, e.g. Accumulated Depreciation or Allowance for Uncollectible Accounts."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Statement of Cash Flows", "Depreciation", "Inventory Costing", "Adjusting Entries", "Accrual vs Cash Basis"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="The accounting cycle", concepts=["The Accounting Equation", "Debits and Credits", "Journal Entries and T-Accounts"]),
        Unit(name="Accruals and adjustments", concepts=["Accrual vs Cash Basis", "Adjusting Entries"]),
        Unit(name="The financial statements", concepts=["Income Statement", "Balance Sheet", "Statement of Cash Flows"]),
        Unit(name="Inventory and long-lived assets", concepts=["Inventory Costing", "Depreciation"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        overview="The midterm covers Chapters 1-3: the accounting equation, the four financial statements, debits and credits, journal entries, the trial balance, and adjusting entries. Most points come from recording entries and preparing statements from an adjusted trial balance.",
        topics=[
            StudyGuideTopic(name="Recording transactions",
                            importance="Roughly 40% of the exam is writing journal entries; debits and credits must balance.",
                            concepts=["Debits and Credits", "Journal Entries and T-Accounts", "The Accounting Equation"]),
            StudyGuideTopic(name="Adjusting entries",
                            importance="Always a multi-part problem; this is where I've lost the most points so far.",
                            concepts=["Adjusting Entries", "Accrual vs Cash Basis"]),
            StudyGuideTopic(name="Preparing the financial statements",
                            importance="Build an income statement and balance sheet from an adjusted trial balance; know which accounts go where.",
                            concepts=["Income Statement", "Balance Sheet"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Debits and Credits", difficulty="easy", days_ago=38,
            questions=[
                QuizQuestion(
                    question="Which of the following increases with a credit?",
                    options=["Service Revenue", "Cash", "Rent Expense", "Equipment"], correct_answer="Service Revenue",
                    explanation="Revenues, liabilities and equity increase with credits."),
                QuizQuestion(
                    question="A company pays $500 on an account payable. The journal entry is:",
                    options=["Dr Accounts Payable 500 / Cr Cash 500", "Dr Cash 500 / Cr Accounts Payable 500",
                             "Dr Expense 500 / Cr Cash 500", "Dr Accounts Payable 500 / Cr Revenue 500"],
                    correct_answer="Dr Accounts Payable 500 / Cr Cash 500",
                    explanation="Both a liability and an asset decrease."),
                QuizQuestion(
                    question="What is the normal balance of the Dividends account?",
                    options=["Debit", "Credit", "Zero", "It depends on net income"], correct_answer="Debit",
                    explanation="Dividends reduce equity, so they carry a debit balance."),
            ],
            correct=[0, 2],
        ),
        QuizAttempt(
            concept="Adjusting Entries", difficulty="medium", days_ago=14,
            questions=[
                QuizQuestion(
                    question="On Nov 1, a company receives $3,000 for three months of service. What is the Dec 31 adjusting entry?",
                    options=["Dr Unearned Revenue 2,000 / Cr Service Revenue 2,000",
                             "Dr Cash 3,000 / Cr Service Revenue 3,000",
                             "Dr Service Revenue 1,000 / Cr Unearned Revenue 1,000",
                             "Dr Unearned Revenue 3,000 / Cr Service Revenue 3,000"],
                    correct_answer="Dr Unearned Revenue 2,000 / Cr Service Revenue 2,000",
                    explanation="Two of the three months ($1,000 each) have been earned by Dec 31."),
                QuizQuestion(
                    question="Employees earned $1,800 of wages in the last week of December, to be paid January 5. The Dec 31 adjusting entry is:",
                    options=["Dr Wages Expense 1,800 / Cr Wages Payable 1,800", "Dr Wages Payable 1,800 / Cr Cash 1,800",
                             "No entry until the wages are paid", "Dr Wages Expense 1,800 / Cr Cash 1,800"],
                    correct_answer="Dr Wages Expense 1,800 / Cr Wages Payable 1,800",
                    explanation="An accrued expense: incurred in December, paid later."),
                QuizQuestion(
                    question="Equipment costing $12,000 with a $2,000 salvage value and a 5-year life is depreciated straight-line. Annual depreciation is:",
                    options=["$2,000", "$2,400", "$2,800", "$10,000"], correct_answer="$2,000",
                    explanation="(12,000 - 2,000) / 5 = 2,000."),
                QuizQuestion(
                    question="Failing to record an accrued expense at year end will cause:",
                    options=["Expenses understated and net income overstated", "Assets overstated and net income understated",
                             "Liabilities overstated and expenses understated", "No effect on the financial statements"],
                    correct_answer="Expenses understated and net income overstated",
                    explanation="The expense and the liability are both missing, so net income is too high."),
            ],
            correct=[1],
        ),
        QuizAttempt(
            concept="Inventory Costing", difficulty="hard", days_ago=2, state="abandoned",
            questions=[
                QuizQuestion(
                    question="A store buys 10 units at $5, then 10 units at $7, and sells 12 units. Under FIFO, what is cost of goods sold?",
                    options=["$64", "$74", "$72", "$60"], correct_answer="$64",
                    explanation="10 x $5 + 2 x $7 = $64."),
                QuizQuestion(
                    question="Same purchases and sale, under LIFO. What is cost of goods sold?",
                    options=["$80", "$74", "$64", "$72"], correct_answer="$80",
                    explanation="10 x $7 + 2 x $5 = $80."),
                QuizQuestion(
                    question="In a period of rising costs, which method reports the highest net income?",
                    options=["FIFO", "LIFO", "Weighted average", "They are always identical"], correct_answer="FIFO",
                    explanation="FIFO expenses the older, cheaper costs, so COGS is lowest."),
            ],
            correct=[0, 2],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Unearned revenue confusion",
        topic="Adjusting Entries",
        mode="expository",
        summary_bullets=[
            "Explained why cash received in advance is a liability, not revenue.",
            "Walked through the initial entry and the period-end adjustment for a 6-month contract.",
            "Previewed accrued expenses as the mirror-image case.",
        ],
        messages=[
            ChatMessage(role="user", content="Why is unearned revenue a liability? The company got the cash, so isn't that good for them?"),
            ChatMessage(role="assistant", content="Getting cash is good, but at that moment the company hasn't done the work yet. It owes the customer either the service or a refund, and an obligation like that is exactly what a liability is. So when $6,000 arrives on Oct 1 for six months of service, the entry is Dr Cash 6,000 / Cr Unearned Revenue 6,000. Assets up, liabilities up, equation still balances."),
            ChatMessage(role="user", content="Ok so when does it become actual revenue?"),
            ChatMessage(role="assistant", content="As the service is performed. Under the revenue recognition principle, each month the company earns $1,000. At the Dec 31 year end, three months are done, so the adjusting entry is Dr Unearned Revenue 3,000 / Cr Service Revenue 3,000. The liability shrinks to $3,000 for the three months still owed, and $3,000 of revenue lands on this year's income statement."),
            ChatMessage(role="user", content="That's what I got wrong on HW 3. I put the whole $6,000 as revenue in October."),
            ChatMessage(role="assistant", content="That's the cash-basis instinct, and it's the most common mistake in Chapter 3. A quick self-check for any adjusting entry: it should touch one balance sheet account and one income statement account, and never Cash. Accrued expenses are the mirror image: you've used a service but haven't paid yet, so you debit an expense and credit a payable."),
        ],
    ),
)
