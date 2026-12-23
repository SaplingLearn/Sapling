"""Computer Science seed pack: CAS CS 111 — Introduction to Computer Science 1 (Python)."""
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
# CAS CS 111 — Introduction to Computer Science 1 (Python)
# ---------------------------------------------------------------------------

CS111 = Course(
    code="CAS CS 111",
    name="Introduction to Computer Science 1",
    department="Computer Science",
    nickname="CS 111 Python",
    color="#3B82F6",
    concepts=[
        Concept(name="Variables and Expressions", mastery=0.96,
                description="Binding names to values, operator precedence, integer vs float division (// vs /), and the % modulus operator."),
        Concept(name="Conditionals and Boolean Logic", mastery=0.88,
                description="if/elif/else chains, and/or/not, short-circuit evaluation, and writing boolean expressions that read like the spec."),
        Concept(name="Functions and Scope", mastery=0.82,
                description="Defining functions with parameters and return values; local vs global scope; why print is not the same as return."),
        Concept(name="Lists and String Slicing", mastery=0.78,
                description="Indexing and slicing sequences with s[start:stop:step], negative indices, and the fact that slicing makes a copy."),
        Concept(name="Recursion", mastery=0.63,
                description="Solving a problem by reducing it to a smaller instance of itself: a base case plus a recursive case that trusts the call."),
        Concept(name="List Comprehensions", mastery=0.56,
                description="Building lists declaratively with [expr for x in seq if cond]; LC-based alternatives to explicit loops and recursion."),
        Concept(name="Higher-Order Functions", mastery=0.37,
                description="Functions as values: lambda expressions, map, filter, and passing key= functions to max/min/sorted."),
        Concept(name="Memoization", mastery=0.21,
                description="Caching the results of recursive calls in a dictionary so overlapping subproblems (fib, LCS, change-making) are solved once."),
        Concept(name="Binary Representation", mastery=0.06,
                description="Representing integers in base 2, converting between decimal and binary, and binary addition as used in logic circuits."),
        Concept(name="Classes and Objects", mastery=0.0,
                description="Object-oriented Python: defining a class, __init__, self, methods, and __repr__ for printing objects."),
    ],
    edges=[
        Edge(source="Variables and Expressions", target="Functions and Scope", relationship="prerequisite", strength=0.8),
        Edge(source="Functions and Scope", target="Recursion", relationship="prerequisite", strength=0.9),
        Edge(source="Conditionals and Boolean Logic", target="Recursion", relationship="prerequisite", strength=0.7),
        Edge(source="Recursion", target="Memoization", relationship="builds_on", strength=0.9),
        Edge(source="Lists and String Slicing", target="List Comprehensions", relationship="builds_on", strength=0.8),
        Edge(source="Functions and Scope", target="Higher-Order Functions", relationship="prerequisite", strength=0.75),
        Edge(source="Higher-Order Functions", target="List Comprehensions", relationship="related", strength=0.6),
        Edge(source="Functions and Scope", target="Classes and Objects", relationship="prerequisite", strength=0.7),
        Edge(source="Recursion", target="Binary Representation", relationship="related", strength=0.4),
    ],
    mastery_events=[
        MasteryEvent(concept="Recursion", delta=0.12, reason="Finished PS3 use-it-or-lose-it problems"),
        MasteryEvent(concept="Higher-Order Functions", delta=-0.08, reason="Missed map/filter questions on quiz"),
        MasteryEvent(concept="List Comprehensions", delta=0.1, reason="Rewrote PS4 loops as comprehensions"),
        MasteryEvent(concept="Memoization", delta=0.06, reason="Tutor session on caching fib calls"),
        MasteryEvent(concept="Functions and Scope", delta=0.05, reason="Function-tracing practice for Midterm 1"),
    ],
    categories=[
        Category(name="Problem Sets", weight=0.4, drop_lowest=1),
        Category(name="Labs", weight=0.15),
        Category(name="Exams", weight=0.45),
    ],
    assignments=[
        Assignment(title="PS1: Python Basics and String Indexing", category="Problem Sets", type="homework",
                   due_in_days=-37, points_possible=50, points_earned=48),
        Assignment(title="Lab 3: Tracing Code in Python Tutor", category="Labs", type="homework",
                   due_in_days=-27, points_possible=20, points_earned=20),
        Assignment(title="PS3: Recursion and Use-It-or-Lose-It", category="Problem Sets", type="homework",
                   due_in_days=-15, points_possible=50, points_earned=42),
        Assignment(title="PS4: List Comprehensions and Lambda", category="Problem Sets", type="homework",
                   due_in_days=-2, points_possible=50, points_earned=39),
        Assignment(title="Midterm Exam 1", category="Exams", type="exam",
                   due_in_days=6, points_possible=100, is_midterm=True),
        Assignment(title="PS6: Memoization and Dynamic Programming", category="Problem Sets", type="homework",
                   due_in_days=26, points_possible=50),
        Assignment(title="Lab 10: Writing a Board Class", category="Labs", type="homework",
                   due_in_days=42, points_possible=20),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=62, points_possible=150),
    ],
    notes=[
        Note(
            title="Recursion checklist (from lecture 9)",
            tags=["recursion", "midterm"],
            concepts=["Recursion", "Functions and Scope", "Conditionals and Boolean Logic"],
            body=_t("""
                ## How to write a recursive function

                1. **Base case first.** What is the smallest input? Usually `[]`, `''`, or `0`. Return the answer directly.
                2. **Recursive case.** Peel off one piece (`s[0]` / `s[1:]`) and *trust* the recursive call on the rest.
                3. **Combine.** Use the result of the call: `return s[0] + rest` or `return 1 + rest`.

                ```python
                def num_vowels(s):
                    if s == '':
                        return 0
                    rest = num_vowels(s[1:])
                    if s[0] in 'aeiou':
                        return 1 + rest
                    return rest
                ```

                ### Use-it-or-lose-it
                For subset problems, make TWO calls: one that *uses* the first element and one that *loses* it, then pick the better result.
                Prof said: "if you're stuck, draw the call tree for a 3-element list." That actually helped on PS3 #4.

                **Common bug I keep making:** forgetting to `return` the recursive call, so the function returns `None`.
            """),
        ),
        Note(
            title="map / filter / lambda cheat sheet",
            tags=["higher-order", "review"],
            concepts=["Higher-Order Functions", "List Comprehensions"],
            body=_t("""
                ## Lambda
                `lambda x: x * 2` is an anonymous function with ONE expression and no `return` keyword.

                ## map and filter
                - `list(map(f, seq))` applies `f` to every element.
                - `list(filter(pred, seq))` keeps elements where `pred(x)` is truthy.
                - Both return iterators in Python 3, so wrap them in `list(...)` before printing.

                ## Same thing with comprehensions
                | map/filter | comprehension |
                |---|---|
                | `map(lambda x: x**2, nums)` | `[x**2 for x in nums]` |
                | `filter(lambda x: x > 0, nums)` | `[x for x in nums if x > 0]` |

                ## key= functions
                `max(words, key=len)` returns the longest *word*, not its length. On the quiz I picked the number. Remember: key only changes how things are **compared**.

                TODO: redo the "best word" problem from lecture with `max(scored, key=lambda pair: pair[0])`.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="cs111-syllabus.pdf",
            category="syllabus",
            summary="CS 111 course syllabus: Python-based introduction covering functional problem solving, recursion, loops, binary data, and OOP, with weekly problem sets, labs, two midterms and a final.",
            concept_notes=[
                ConceptNote(name="Grading", description="Problem sets 40% (lowest dropped), labs 15%, exams 45%."),
                ConceptNote(name="Late policy", description="Problem sets accepted up to 24 hours late for 20% off; no late labs."),
                ConceptNote(name="Collaboration", description="Pair programming allowed on designated problems only; name your partner in the header."),
                ConceptNote(name="Recursion", description="Weeks 3-6 focus on recursive problem solving, including use-it-or-lose-it."),
            ],
            extracted_text=_t("""
                CAS CS 111: Introduction to Computer Science 1
                Boston University, Fall Semester

                Course Description
                This course introduces computational problem solving using the Python programming language. Topics include functional programming, recursion, list comprehensions, higher-order functions, the representation of data in binary, loops and the imperative style, and an introduction to object-oriented programming. No prior programming experience is assumed.

                Learning Objectives
                By the end of the course students should be able to decompose a problem into functions, write and trace recursive solutions, reason about the efficiency of simple algorithms, and design small classes.

                Course Components
                Problem Sets (40%): weekly, due Thursdays at 11:59 p.m. The lowest problem set score is dropped.
                Labs (15%): attendance and completion of the weekly lab exercise.
                Exams (45%): Midterm 1, Midterm 2, and a cumulative final exam.

                Tentative Schedule
                Weeks 1-2: Python basics, strings and lists, functions
                Weeks 3-6: Recursion, use-it-or-lose-it, list comprehensions, lambda
                Week 7: Midterm Exam 1
                Weeks 8-9: Memoization and dynamic programming; binary numbers and logic circuits
                Weeks 10-11: Loops, nested loops, 2-D lists
                Weeks 12-14: Classes, objects, and a Connect Four project

                Academic Conduct
                Collaboration is permitted only where an assignment explicitly allows it. Copying code from classmates or online sources is a violation of the BU Academic Conduct Code.
            """),
        ),
        Document(
            file_name="cs111-lecture09-recursion.pdf",
            category="lecture_notes",
            summary="Lecture 9 slides on recursive design: base cases, the recursive leap of faith, tracing call stacks, and the use-it-or-lose-it strategy for subset problems.",
            concept_notes=[
                ConceptNote(name="Base case", description="The input small enough to answer directly, without another call."),
                ConceptNote(name="Recursive leap of faith", description="Assume the call on the smaller input is correct and focus on combining its result."),
                ConceptNote(name="Use-it-or-lose-it", description="Explore both including and excluding the first element, then choose the better result."),
                ConceptNote(name="Call stack", description="Each recursive call gets its own frame with its own local variables."),
            ],
            extracted_text=_t("""
                Lecture 9: Designing Recursive Functions

                Recall: a recursive function calls itself on a smaller version of the same problem.
                Every recursive function needs (1) a base case and (2) a recursive case that makes progress toward the base case.

                Example: computing the length of a list
                def mylen(lst):
                    if lst == []:
                        return 0
                    else:
                        len_rest = mylen(lst[1:])
                        return 1 + len_rest

                Tracing mylen([7, 3, 5]):
                mylen([7,3,5]) -> 1 + mylen([3,5]) -> 1 + 1 + mylen([5]) -> 1 + 1 + 1 + mylen([]) -> 3
                Each call has its own stack frame. The frames are popped in reverse order as values are returned.

                The Recursive Leap of Faith
                Do not trace every call in your head. Assume the recursive call returns the right answer for the rest of the list, and ask: how do I use that answer to solve the whole problem?

                Use-It-or-Lose-It
                Problem: given a list of item weights and a capacity, find the largest total weight that fits.
                use_it = values[0] + best(values[1:], cap - values[0])
                lose_it = best(values[1:], cap)
                return max(use_it, lose_it)
                Remember to check that values[0] <= cap before using it.

                Next time: list comprehensions and lambda.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Recursion", front="What two parts must every recursive function have?",
                  back="A base case that returns directly, and a recursive case that calls the function on a smaller input."),
        Flashcard(concept="Lists and String Slicing", front="What does 'hello'[1:4] evaluate to?", back="'ell' — the stop index 4 is excluded."),
        Flashcard(concept="Variables and Expressions", front="What is the difference between 7 / 2 and 7 // 2 in Python 3?", back="7 / 2 is 3.5 (float division); 7 // 2 is 3 (floor division)."),
        Flashcard(concept="List Comprehensions", front="Write a list comprehension for the squares of the odd numbers in range(10).",
                  back="[x**2 for x in range(10) if x % 2 == 1]  ->  [1, 9, 25, 49, 81]"),
        Flashcard(concept="Higher-Order Functions", front="What does max(['pear', 'fig', 'banana'], key=len) return?", back="'banana' — key changes how items are compared, not what is returned."),
        Flashcard(concept="Memoization", front="Why does naive recursive fib(n) run in exponential time?",
                  back="It recomputes the same subproblems repeatedly; the call tree roughly doubles at every level, O(2^n)."),
        Flashcard(concept="Memoization", front="How does memoization fix fib?", back="Store each fib(k) in a dictionary the first time it is computed and look it up afterwards, making it O(n)."),
        Flashcard(concept="Recursion", front="What is the use-it-or-lose-it strategy?", back="Make one recursive call that includes the first element and one that excludes it, then combine (often with max)."),
    ],
    card_sets=[
        CardSet(name="Midterm Exam 1 review", concepts=["Variables and Expressions", "Higher-Order Functions", "List Comprehensions", "Recursion", "Lists and String Slicing"],
                exam="Midterm Exam 1", days_ago=2),
        CardSet(name="Weak spots", concepts=["Memoization", "Higher-Order Functions"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Python foundations", concepts=["Variables and Expressions", "Conditionals and Boolean Logic", "Functions and Scope", "Lists and String Slicing"]),
        Unit(name="Recursion and functional style", concepts=["Recursion", "List Comprehensions", "Higher-Order Functions", "Memoization"]),
        Unit(name="Data and objects", concepts=["Binary Representation", "Classes and Objects"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        overview="Midterm 1 covers weeks 1-6: Python fundamentals, functions, string/list slicing, recursion (including use-it-or-lose-it), list comprehensions and lambda. Expect code tracing, short write-a-function problems, and one longer recursion problem.",
        topics=[
            StudyGuideTopic(name="Tracing functions and slices",
                            importance="About a third of the exam is predicting output; slicing off-by-one errors are the most common lost points.",
                            concepts=["Variables and Expressions", "Functions and Scope", "Lists and String Slicing"]),
            StudyGuideTopic(name="Writing recursive functions",
                            importance="The long-answer problem is always recursive; partial credit goes to a correct base case and a sensible recursive call.",
                            concepts=["Recursion", "Conditionals and Boolean Logic"]),
            StudyGuideTopic(name="Comprehensions and lambda",
                            importance="Short questions ask you to convert between a loop, map/filter, and a list comprehension.",
                            concepts=["List Comprehensions", "Higher-Order Functions"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Recursion", difficulty="medium", days_ago=24,
            questions=[
                QuizQuestion(
                    question="Given def mystery(n): return 0 if n == 0 else n + mystery(n - 1), what does mystery(4) return?",
                    options=["4", "10", "24", "It recurses forever"], correct_answer="10",
                    explanation="4 + 3 + 2 + 1 + 0 = 10; the base case n == 0 stops the recursion."),
                QuizQuestion(
                    question="Which is the correct base case for a recursive function rem_all(elem, values) that removes every occurrence of elem from a list?",
                    options=["if values == []: return []", "if values[0] == elem: return []", "if elem == []: return values", "if len(values) == 1: return values"],
                    correct_answer="if values == []: return []",
                    explanation="The smallest input is the empty list, from which there is nothing to remove."),
                QuizQuestion(
                    question="In a use-it-or-lose-it solution, what does the 'lose it' call do?",
                    options=["Recurses on the rest of the list without the first element",
                             "Removes the largest element and recurses",
                             "Returns the first element immediately",
                             "Recurses on the whole list again with a smaller capacity"],
                    correct_answer="Recurses on the rest of the list without the first element",
                    explanation="'Lose it' skips values[0] entirely and solves the subproblem on values[1:]."),
                QuizQuestion(
                    question="What happens if a recursive function computes its result but forgets the return keyword in the recursive case?",
                    options=["Python raises a SyntaxError", "The function returns None", "The function returns the base case value", "The recursion never terminates"],
                    correct_answer="The function returns None",
                    explanation="A Python function without a return statement on that path returns None, which then breaks the caller's arithmetic."),
            ],
            correct=[0, 1, 3],
        ),
        QuizAttempt(
            concept="Higher-Order Functions", difficulty="medium", days_ago=11,
            questions=[
                QuizQuestion(
                    question="What does list(map(lambda x: x * 2, [1, 2, 3])) evaluate to?",
                    options=["[2, 4, 6]", "[1, 2, 3, 1, 2, 3]", "6", "[1, 4, 9]"], correct_answer="[2, 4, 6]",
                    explanation="map applies the lambda to each element."),
                QuizQuestion(
                    question="What does list(filter(lambda s: len(s) > 3, ['cat', 'house', 'ox', 'tree'])) evaluate to?",
                    options=["['house', 'tree']", "['cat', 'ox']", "[False, True, False, True]", "['house']"],
                    correct_answer="['house', 'tree']",
                    explanation="filter keeps the elements for which the predicate is True; 'tree' has 4 letters."),
                QuizQuestion(
                    question="Which statement about lambda expressions in Python is true?",
                    options=["A lambda body can contain only a single expression", "A lambda must use the return keyword",
                             "A lambda cannot take more than one parameter", "A lambda is evaluated as soon as it is defined"],
                    correct_answer="A lambda body can contain only a single expression",
                    explanation="lambda x, y: x + y is legal; statements and return are not."),
                QuizQuestion(
                    question="What does max(['pear', 'fig', 'banana'], key=len) return?",
                    options=["6", "'banana'", "'pear'", "'fig'"], correct_answer="'banana'",
                    explanation="key=len compares by length but max still returns the element itself."),
            ],
            correct=[0, 2],
        ),
        QuizAttempt(
            concept="Memoization", difficulty="hard", days_ago=0, state="open",
            questions=[
                QuizQuestion(
                    question="What is the running time of the naive recursive Fibonacci function fib(n) = fib(n-1) + fib(n-2)?",
                    options=["O(n)", "O(n log n)", "O(n^2)", "O(2^n)"], correct_answer="O(2^n)",
                    explanation="Each call spawns two more and subproblems are recomputed, so the call tree is exponential."),
                QuizQuestion(
                    question="In a memoized function, what is stored in the memo dictionary?",
                    options=["The results of previous calls, keyed by their arguments", "Every line of code that has run",
                             "Only the base case values", "The call stack frames"],
                    correct_answer="The results of previous calls, keyed by their arguments",
                    explanation="Before computing, check whether the argument is already a key; if so, return the cached value."),
                QuizQuestion(
                    question="Where should the memo lookup happen in a memoized recursive function?",
                    options=["Before any recursive calls are made", "Only inside the base case",
                             "After both recursive calls return", "At the very end, just before returning"],
                    correct_answer="Before any recursive calls are made",
                    explanation="Checking first is what avoids repeating the expensive recursive work."),
            ],
            correct=[0],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Why is my fib so slow?",
        topic="Memoization",
        mode="socratic",
        summary_bullets=[
            "Drew the call tree for fib(5) and found fib(3) is computed twice and fib(2) three times.",
            "Connected repeated subproblems to the exponential running time.",
            "Sketched a memo dictionary checked before recursing; next step is applying it to PS6 LCS.",
        ],
        messages=[
            ChatMessage(role="user", content="My recursive fib works but fib(35) takes forever. PS6 says to use memoization but I don't really get what it's fixing."),
            ChatMessage(role="assistant", content="Let's find out what's slow first. If you draw the call tree for fib(5), which calls does fib(5) make, and which calls do those make? Try listing them level by level."),
            ChatMessage(role="user", content="fib(5) calls fib(4) and fib(3). fib(4) calls fib(3) and fib(2). fib(3) calls fib(2) and fib(1)... oh, fib(3) shows up twice."),
            ChatMessage(role="assistant", content="Exactly. And fib(2) appears three times, fib(1) five times. Each repeat redoes an entire subtree. If you could remember an answer the first time you computed it, what would you need to store, and what would you use to look it up?"),
            ChatMessage(role="user", content="Store the answer for each n? So like a dictionary where the key is n and the value is fib(n)?"),
            ChatMessage(role="assistant", content="That's the whole idea. Pass a dict called memo along; at the top of the function check `if n in memo: return memo[n]`, otherwise compute the result, save it with `memo[n] = result`, and return it. Now each fib(k) is computed once, so the work drops from O(2^n) to O(n). For PS6's LCS problem, what would the key need to be, since that function takes two strings?"),
            ChatMessage(role="user", content="Both strings, so maybe a tuple (s1, s2) as the key?"),
            ChatMessage(role="assistant", content="Yes, a tuple works because it's hashable, and a list wouldn't be. Try it on the PS6 test cases and compare the timing with and without the memo."),
        ],
    ),
)
