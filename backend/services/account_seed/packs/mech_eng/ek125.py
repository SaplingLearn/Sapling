"""Mechanical Engineering seed pack: ENG EK 125 — Introduction to Programming for Engineers (MATLAB)."""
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
# ENG EK 125 — Introduction to Programming for Engineers (MATLAB)
# ---------------------------------------------------------------------------

EK125 = Course(
    code="ENG EK 125",
    name="Introduction to Programming for Engineers",
    department="Engineering Core",
    nickname="MATLAB",
    color="#2563EB",
    concepts=[
        Concept(name="Vectors and Matrices", mastery=0.96,
                description="Creating arrays with [ ], colon notation and linspace; indexing with "
                            "row/column subscripts and `end`; size, numel and reshape."),
        Concept(name="Element-wise Operators", mastery=0.84,
                description="The difference between matrix operators (*, /, ^) and array operators "
                            "(.*, ./, .^), and vectorizing a formula over a whole array."),
        Concept(name="Selection Statements", mastery=0.8,
                description="if/elseif/else and switch, relational and logical operators, and "
                            "short-circuit && / || in conditions."),
        Concept(name="Loops", mastery=0.72,
                description="for loops over a range or array, while loops with a condition, running sums, "
                            "preallocation with zeros(), and when a loop can be replaced by vectorized code."),
        Concept(name="User-Defined Functions", mastery=0.66,
                description="Function files with multiple inputs and outputs, local variables and scope, "
                            "nargin, and anonymous functions with @."),
        Concept(name="Plotting and Visualization", mastery=0.58,
                description="plot, subplot, hold on, axis labels and legends, and choosing bar, scatter "
                            "or semilogy for engineering data."),
        Concept(name="Logical Indexing", mastery=0.5,
                description="Building a logical mask (x > 0) and using it to select, count with sum, or "
                            "replace elements — plus find, any and all."),
        Concept(name="Cell Arrays and Structures", mastery=0.3,
                description="Curly-brace vs parenthesis indexing of cell arrays, struct fields, and "
                            "vectors of structs for records like sensor readings."),
        Concept(name="File Input and Output", mastery=0.14,
                description="Reading data with readmatrix, readtable, fopen/fgetl/fclose and textscan, "
                            "and writing results with fprintf and writematrix."),
        Concept(name="Recursion", mastery=0.02,
                description="Functions that call themselves with a base case and a smaller subproblem, "
                            "e.g. factorial and Fibonacci, and their cost compared to loops."),
    ],
    edges=[
        Edge(source="Vectors and Matrices", target="Element-wise Operators", relationship="prerequisite", strength=0.9),
        Edge(source="Vectors and Matrices", target="Logical Indexing", relationship="prerequisite", strength=0.8),
        Edge(source="Selection Statements", target="Loops", relationship="related", strength=0.6),
        Edge(source="Element-wise Operators", target="Plotting and Visualization", relationship="prerequisite", strength=0.65),
        Edge(source="User-Defined Functions", target="Recursion", relationship="prerequisite", strength=0.85),
        Edge(source="Cell Arrays and Structures", target="File Input and Output", relationship="related", strength=0.7),
        Edge(source="Loops", target="Logical Indexing", relationship="related", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Vectors and Matrices", delta=0.1, reason="HW 1 full marks"),
        MasteryEvent(concept="Loops", delta=0.08, reason="Vectorized the HW 3 loop correctly"),
        MasteryEvent(concept="Cell Arrays and Structures", delta=-0.05, reason="Used () instead of {} on quiz"),
        MasteryEvent(concept="Logical Indexing", delta=0.12, reason="Tutor session on logical masks"),
    ],
    categories=[
        Category(name="Homework", weight=0.35),
        Category(name="Exams", weight=0.45),
        Category(name="Final Project", weight=0.2),
    ],
    assignments=[
        Assignment(title="HW 1: Variables, Vectors and the Command Window", category="Homework", type="homework",
                   due_in_days=-51, points_possible=20, points_earned=20),
        Assignment(title="HW 2: Selection Statements and a Menu-Driven Script", category="Homework", type="homework",
                   due_in_days=-37, points_possible=20, points_earned=19),
        Assignment(title="HW 3: Loops and Vectorizing Code", category="Homework", type="homework",
                   due_in_days=-23, points_possible=20, points_earned=18),
        Assignment(title="Exam 1", category="Exams", type="exam",
                   due_in_days=-11, points_possible=100, points_earned=93, is_midterm=True),
        Assignment(title="HW 4: Cell Arrays and Structs", category="Homework", type="homework",
                   due_in_days=9, points_possible=20),
        Assignment(title="HW 5: File I/O and Sensor Data Processing", category="Homework", type="homework",
                   due_in_days=23, points_possible=20),
        Assignment(title="Final Project: Projectile Trajectory Simulator", category="Final Project", type="project",
                   due_in_days=37, points_possible=100),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=51, points_possible=100),
    ],
    notes=[
        Note(
            title="Vectorizing loops — HW 3 notes",
            tags=["loops", "vectorization", "hw3"],
            concepts=["Loops", "Element-wise Operators"],
            body=(
                "HW 3 asked for the sum of `1/n^2` for n = 1..1000 (should approach pi^2/6).\n\n"
                "**Loop version**\n"
                "```matlab\n"
                "total = 0;\n"
                "for n = 1:1000\n"
                "    total = total + 1/n^2;\n"
                "end\n"
                "```\n\n"
                "**Vectorized version**\n"
                "```matlab\n"
                "n = 1:1000;\n"
                "total = sum(1 ./ n.^2);\n"
                "```\n"
                "The dots matter: `n^2` tries a matrix power on a 1x1000 vector and errors. "
                "`.^` squares each element, `./` divides element-wise.\n\n"
                "**Preallocation:** if a loop must build an array, start with `y = zeros(1, N);` "
                "instead of growing `y(end+1) = ...` — growing reallocates memory every iteration and "
                "was ~20x slower when I timed it with tic/toc.\n\n"
                "Rule of thumb from lecture: if each iteration doesn't depend on the previous one, it "
                "can probably be vectorized. Running totals like a bank balance with interest do depend "
                "on the previous value, so those stay loops (or use cumsum / cumprod)."
            ),
        ),
        Note(
            title="Cell arrays vs structs (still confusing)",
            tags=["cell arrays", "structs", "hw4"],
            concepts=["Cell Arrays and Structures", "File Input and Output"],
            body=(
                "## Cell arrays — containers that hold *anything*\n"
                "```matlab\n"
                "c = {'beam', 3.2, [1 2 3]};\n"
                "c(1)   % returns a 1x1 CELL containing 'beam'\n"
                "c{1}   % returns the char array 'beam' itself\n"
                "```\n"
                "Parentheses give you the box, curly braces give you what's inside. This is the "
                "mistake I made on the quiz: `upper(c(1))` errors, `upper(c{1})` works.\n\n"
                "## Structs — named fields\n"
                "```matlab\n"
                "s.name = 'Sensor A';\n"
                "s.readings = [20.1 20.4 21.0];\n"
                "s(2).name = 'Sensor B';   % now s is a 1x2 struct array\n"
                "mean(s(1).readings)\n"
                "```\n\n"
                "When to use which: a struct when each record has the same named properties; a cell "
                "array when you just need a list of mixed things, e.g. lines of text returned by "
                "`textscan` or `strsplit`.\n\n"
                "For HW 5: `readtable` returns a table, and `T.Temperature` pulls one column — closer to "
                "a struct of column vectors."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ek125-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for ENG EK 125: problem solving and programming in MATLAB for engineers, with "
                    "weekly homework, two exams and a final simulation project.",
            concept_notes=[
                ConceptNote(name="Vectors and Matrices", description="Weeks 1–2; MATLAB's core data type."),
                ConceptNote(name="Loops", description="Weeks 4–5, with vectorization as the follow-up."),
                ConceptNote(name="Cell Arrays and Structures", description="Weeks 8–9 after Exam 1."),
                ConceptNote(name="File Input and Output", description="Weeks 10–11, feeding the final project."),
            ],
            extracted_text=(
                "ENG EK 125 Introduction to Programming for Engineers\n"
                "Boston University College of Engineering\n\n"
                "Course Description: Introduction to computer programming and algorithmic problem solving "
                "using MATLAB. Topics include variables and arrays, vectorized computation, selection and "
                "loop statements, user-defined functions, data structures (cell arrays and structures), "
                "file input/output, plotting and data visualization, and an introduction to recursion. "
                "Engineering applications are emphasized throughout.\n\n"
                "Textbook: Attaway, MATLAB: A Practical Introduction to Programming and Problem Solving.\n\n"
                "Grading\n"
                "  Homework (weekly, submitted as .m files)  35%\n"
                "  Exam 1  20%\n"
                "  Final exam  25%\n"
                "  Final project  20%\n\n"
                "Academic conduct: You may discuss approaches with classmates but all submitted code must "
                "be your own. Code is checked with similarity-detection software.\n\n"
                "Weekly schedule\n"
                "  1-2  MATLAB environment, variables, vectors and matrices, colon operator\n"
                "  3  Selection statements: if, switch, logical operators\n"
                "  4-5  Loops; vectorizing code; preallocation\n"
                "  6  User-defined functions and anonymous functions\n"
                "  7  EXAM 1 (weeks 1-6)\n"
                "  8-9  Strings, cell arrays, structures\n"
                "  10-11  File I/O: readmatrix, readtable, fprintf; data processing\n"
                "  12  Plotting for engineering reports\n"
                "  13  Recursion\n"
                "  14  Final project demos"
            ),
        ),
        Document(
            file_name="ek125-lecture06-functions.pdf",
            category="lecture_notes",
            summary="Lecture on user-defined functions in MATLAB: function file syntax, multiple return "
                    "values, variable scope, and anonymous function handles used with fzero and plotting.",
            concept_notes=[
                ConceptNote(name="User-Defined Functions", description="Header syntax and multiple outputs."),
                ConceptNote(name="Variable scope", description="Function workspaces are separate from the base workspace."),
                ConceptNote(name="Anonymous functions", description="@(x) handles passed to fzero and fplot."),
            ],
            extracted_text=(
                "Lecture 6 — User-Defined Functions\n\n"
                "A function file must have the same name as the function. General form:\n"
                "  function [out1, out2] = fname(in1, in2)\n"
                "  % FNAME  one-line description shown by help and lookfor\n"
                "      out1 = ...;\n"
                "      out2 = ...;\n"
                "  end\n\n"
                "Example — area and circumference of a circle:\n"
                "  function [A, C] = circleProps(r)\n"
                "      A = pi * r.^2;\n"
                "      C = 2 * pi * r;\n"
                "  end\n"
                "Call with [a, c] = circleProps(2). Using .^ means the function also accepts a vector of radii.\n\n"
                "Scope: variables inside a function live in the function's own workspace. They are not "
                "visible from the Command Window and do not overwrite variables there. Pass everything "
                "in as an argument and return everything you need as an output.\n\n"
                "nargin returns the number of inputs actually passed, so a function can supply defaults:\n"
                "  if nargin < 2, tol = 1e-6; end\n\n"
                "Anonymous functions: a one-line function stored in a variable.\n"
                "  f = @(x) x.^3 - 2*x - 5;\n"
                "  root = fzero(f, 2)      % approx 2.0946\n"
                "  fplot(f, [0 3]); grid on\n\n"
                "Common errors: calling a script name as a function, forgetting to assign an output, and "
                "naming a file sum.m, which shadows the built-in sum."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Element-wise Operators", front="Difference between * and .*", back="* is matrix multiplication (inner dimensions must agree); .* multiplies element by element (same size or compatible)."),
        Flashcard(concept="Vectors and Matrices", front="linspace(0, 1, 5)", back="[0 0.25 0.5 0.75 1] — five evenly spaced points including both endpoints."),
        Flashcard(concept="Cell Arrays and Structures", front="c(2) vs c{2} for a cell array c", back="c(2) returns a 1x1 cell; c{2} returns the contents of that cell."),
        Flashcard(concept="Logical Indexing", front="Count the negative values in vector x", back="sum(x < 0) — the logical mask is summed as 0s and 1s."),
        Flashcard(concept="Loops", front="Why preallocate with zeros()?", back="Growing an array inside a loop reallocates memory every iteration; preallocating is much faster."),
        Flashcard(concept="User-Defined Functions", front="Anonymous function for f(x) = x^2 + 3x", back="f = @(x) x.^2 + 3*x;"),
        Flashcard(concept="User-Defined Functions", front="What does nargin return?", back="The number of input arguments the caller actually passed to the function."),
        Flashcard(concept="Recursion", front="Two parts every recursive function needs", back="A base case that stops the recursion, and a recursive call on a smaller problem."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Recursion", "Cell Arrays and Structures", "Logical Indexing", "User-Defined Functions", "Loops"],
                exam="Final Exam", days_ago=2),
        CardSet(name="Weak spots", concepts=["Recursion", "Cell Arrays and Structures"],
                only_due=True, shuffle=False, days_ago=6),
    ],
    units=[
        Unit(name="Arrays and plots", concepts=["Vectors and Matrices", "Element-wise Operators", "Logical Indexing", "Plotting and Visualization"]),
        Unit(name="Control flow and functions", concepts=["Selection Statements", "Loops", "User-Defined Functions", "Recursion"]),
        Unit(name="Data and files", concepts=["Cell Arrays and Structures", "File Input and Output"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="standard",
        overview="Exam 1 covers weeks 1–6: arrays, operators, selection, loops and functions. Part A is "
                 "tracing code by hand (what does this print?); Part B is writing short scripts and "
                 "functions on paper, so practise without MATLAB's autocomplete.",
        topics=[
            StudyGuideTopic(name="Arrays and operators", importance="Every tracing question depends on these.",
                            concepts=["Vectors and Matrices", "Element-wise Operators"]),
            StudyGuideTopic(name="Control flow", importance="Expect one loop and one if/switch to write.",
                            concepts=["Selection Statements", "Loops"]),
            StudyGuideTopic(name="Functions", importance="Write a function with two outputs from a word problem.",
                            concepts=["User-Defined Functions"]),
            StudyGuideTopic(name="Logical indexing", importance="Bonus-style question; a weaker spot to shore up.",
                            concepts=["Logical Indexing"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Element-wise Operators", difficulty="easy", days_ago=45, correct=[0, 1, 2],
            questions=[
                QuizQuestion(question="x = [1 2 3]; What is x.^2?",
                             options=["[1 4 9]", "14", "An error", "[2 4 6]"],
                             correct_answer="[1 4 9]",
                             explanation=".^ squares each element; x^2 on a 1x3 vector errors."),
                QuizQuestion(question="a = [1 2; 3 4]; b = [1 0; 0 1]; What is a .* b?",
                             options=["[1 0; 0 4]", "[1 2; 3 4]", "[2 2; 3 5]", "An error"],
                             correct_answer="[1 0; 0 4]",
                             explanation="Element-wise multiply by the identity zeroes the off-diagonal."),
                QuizQuestion(question="Which expression computes 1/x for every element of vector x?",
                             options=["1 ./ x", "1 / x", "x ^ -1", "inv(x)"],
                             correct_answer="1 ./ x",
                             explanation="./ divides element-wise; 1/x attempts a matrix division."),
            ],
        ),
        QuizAttempt(
            concept="Cell Arrays and Structures", difficulty="medium", days_ago=0, state="open", correct=[1, 3],
            questions=[
                QuizQuestion(question="c = {'steel', 200}; What is class(c(1))?",
                             options=["cell", "char", "double", "string"],
                             correct_answer="cell",
                             explanation="Parentheses return a sub-cell; c{1} would be char."),
                QuizQuestion(question="s.E = 200; s.nu = 0.3; How do you access Poisson's ratio?",
                             options=["s.nu", "s{nu}", "s('nu')", "nu.s"],
                             correct_answer="s.nu",
                             explanation="Struct fields use dot notation."),
                QuizQuestion(question="c = {1, 'two', [3 4]}; numel(c{3}) returns:",
                             options=["2", "3", "1", "An error"],
                             correct_answer="2",
                             explanation="c{3} is the vector [3 4], which has two elements."),
                QuizQuestion(question="Which function returns a list of substrings as a cell array?",
                             options=["strsplit", "num2str", "strcat", "fprintf"],
                             correct_answer="strsplit",
                             explanation="strsplit('a,b,c', ',') returns {'a','b','c'}."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=0, ended=False,
        name="Logical indexing instead of loops",
        topic="Logical Indexing",
        mode="socratic",
        summary_bullets=[
            "Replaced a for/if loop with a logical mask",
            "Used sum() on a mask to count and the mask itself to replace values",
            "Practised combining conditions with & instead of &&",
        ],
        messages=[
            ChatMessage(role="user", content="I wrote a loop that goes through temperature readings and sets any reading above 120 to NaN because the sensor glitches. It works but the TA said 'use logical indexing'. What does that mean?"),
            ChatMessage(role="assistant", content="Let's build it up. If temps = [98 130 101 125], what do you think the expression temps > 120 evaluates to?"),
            ChatMessage(role="user", content="Maybe [false true false true]? Like a 0/1 for each element?"),
            ChatMessage(role="assistant", content="Exactly — a logical array the same size as temps. MATLAB lets you index with that mask: temps(mask) picks out only the elements where the mask is true. So how would you write the replacement in one line?"),
            ChatMessage(role="user", content="temps(temps > 120) = NaN;"),
            ChatMessage(role="assistant", content="That's the whole loop in one line. Two more tricks for the same mask: sum(temps > 120) counts the glitches, since true counts as 1, and you can combine conditions with element-wise & — temps(temps < 32 | temps > 120) = NaN catches both ends. Use & and | here, not && and ||, because those short-circuit operators only work on single true/false values, not whole arrays."),
        ],
    ),
)
