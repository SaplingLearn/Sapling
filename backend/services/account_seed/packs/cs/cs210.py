"""Computer Science seed pack: CAS CS 210 — Computer Systems (C, memory, assembly)."""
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
# CAS CS 210 — Computer Systems (C, memory, assembly)
# ---------------------------------------------------------------------------

CS210 = Course(
    code="CAS CS 210",
    name="Computer Systems",
    department="Computer Science",
    nickname="CS 210 Systems",
    color="#8B5CF6",
    concepts=[
        Concept(name="Binary and Two's Complement", mastery=0.96,
                description="Unsigned and signed integer encodings; negating with ~x + 1; ranges like -128..127 for 8 bits; overflow."),
        Concept(name="C Pointers and Arrays", mastery=0.76,
                description="Address-of (&) and dereference (*), pointer arithmetic scaled by type size, and arrays decaying to pointers."),
        Concept(name="Bitwise Operations", mastery=0.69,
                description="&, |, ^, ~, << and >> (logical vs arithmetic shift); masking and extracting bit fields."),
        Concept(name="Memory Layout", mastery=0.57,
                description="A process's address space: text, data, bss, heap growing up, and stack growing down."),
        Concept(name="Dynamic Memory Allocation", mastery=0.46,
                description="malloc, calloc, realloc and free; memory leaks, double frees, dangling pointers; checking with valgrind."),
        Concept(name="x86-64 Assembly Basics", mastery=0.31,
                description="Registers (%rax, %rdi, %rsp...), mov/add/lea/cmp/jmp, addressing modes like 8(%rbp,%rcx,4), and condition codes."),
        Concept(name="Calling Conventions and Stack Frames", mastery=0.18,
                description="System V ABI: arguments in %rdi, %rsi, %rdx..., return in %rax, call/ret, saving %rbp, callee- vs caller-saved registers."),
        Concept(name="IEEE 754 Floating Point", mastery=0.12,
                description="Sign, exponent and fraction fields; bias of 127 for float; normalized vs denormalized values; rounding error."),
        Concept(name="Caches and Locality", mastery=0.03,
                description="Temporal and spatial locality, cache lines, hits and misses, and why row-major traversal is faster."),
        Concept(name="Linking and Loading", mastery=0.0,
                description="Object files, symbol resolution, static vs dynamic linking, and how the loader maps an executable into memory."),
    ],
    edges=[
        Edge(source="Binary and Two's Complement", target="Bitwise Operations", relationship="prerequisite", strength=0.85),
        Edge(source="Binary and Two's Complement", target="IEEE 754 Floating Point", relationship="prerequisite", strength=0.7),
        Edge(source="C Pointers and Arrays", target="Dynamic Memory Allocation", relationship="prerequisite", strength=0.9),
        Edge(source="C Pointers and Arrays", target="Memory Layout", relationship="related", strength=0.6),
        Edge(source="Memory Layout", target="Calling Conventions and Stack Frames", relationship="prerequisite", strength=0.75),
        Edge(source="x86-64 Assembly Basics", target="Calling Conventions and Stack Frames", relationship="builds_on", strength=0.85),
        Edge(source="Memory Layout", target="Caches and Locality", relationship="related", strength=0.5),
        Edge(source="x86-64 Assembly Basics", target="Linking and Loading", relationship="related", strength=0.4),
    ],
    mastery_events=[
        MasteryEvent(concept="Bitwise Operations", delta=0.11, reason="Solved PA1 bit puzzles under the op limit"),
        MasteryEvent(concept="Dynamic Memory Allocation", delta=-0.06, reason="valgrind found leaks in PA2 dynamic array"),
        MasteryEvent(concept="x86-64 Assembly Basics", delta=0.09, reason="Traced bomb phase 1 in gdb"),
        MasteryEvent(concept="C Pointers and Arrays", delta=0.07, reason="Lab 4 pointer arithmetic all correct"),
    ],
    categories=[
        Category(name="Labs", weight=0.15, drop_lowest=1),
        Category(name="Programming Assignments", weight=0.4),
        Category(name="Exams", weight=0.45),
    ],
    assignments=[
        Assignment(title="Lab 1: Shell, Make and GDB Setup", category="Labs", type="other",
                   due_in_days=-57, points_possible=10, points_earned=10),
        Assignment(title="PA1: Bit Puzzles", category="Programming Assignments", type="project",
                   due_in_days=-45, points_possible=60, points_earned=55),
        Assignment(title="Lab 4: Pointer Arithmetic", category="Labs", type="other",
                   due_in_days=-34, points_possible=10, points_earned=9),
        Assignment(title="PA2: Dynamic Array in C", category="Programming Assignments", type="project",
                   due_in_days=-22, points_possible=60, points_earned=48),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-11, points_possible=100, points_earned=78, is_midterm=True),
        Assignment(title="PA3: Binary Bomb", category="Programming Assignments", type="project",
                   due_in_days=9, points_possible=60),
        Assignment(title="PA4: Cache Simulator", category="Programming Assignments", type="project",
                   due_in_days=31, points_possible=60),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=45, points_possible=150),
    ],
    notes=[
        Note(
            title="Two's complement + bit tricks",
            tags=["binary", "bitwise", "pa1"],
            concepts=["Binary and Two's Complement", "Bitwise Operations"],
            body=_t("""
                ## Two's complement (w bits)
                - Range: -2^(w-1) to 2^(w-1) - 1. For 8 bits: -128..127.
                - Negate: `-x == ~x + 1`. Ex: 5 = 0000 0101 -> ~5 = 1111 1010 -> +1 = 1111 1011 = -5.
                - TMin has no positive counterpart: -(-128) overflows back to -128 in 8 bits.

                ## Shifts
                - `x << k` multiplies by 2^k.
                - `>>` on a **signed** int is arithmetic (copies the sign bit); on unsigned it's logical (fills with 0).

                ## PA1 tricks that worked
                - Get bit k: `(x >> k) & 1`
                - Check if x is negative: `(x >> 31) & 1`
                - Make a mask of the low n bits: `(1 << n) + ~0`  (since ~0 == -1 and the minus operator isn't allowed)
                - x == y without ==: `!(x ^ y)`

                **Gotcha:** comparing signed and unsigned in C converts the signed one to unsigned, so `-1 < 0u` is FALSE.
            """),
        ),
        Note(
            title="Reading assembly for the bomb lab",
            tags=["assembly", "gdb", "pa3"],
            concepts=["x86-64 Assembly Basics", "Calling Conventions and Stack Frames", "Memory Layout"],
            body=_t("""
                ## Registers to remember
                - Args: `%rdi, %rsi, %rdx, %rcx, %r8, %r9` (in that order)
                - Return value: `%rax`
                - Stack pointer: `%rsp`; frame/base pointer: `%rbp`

                ## Instructions
                - `mov src, dst` (AT&T syntax, so **destination is on the right**)
                - `lea 0x8(%rdi), %rax` computes an address but does NOT read memory. Often just arithmetic: rax = rdi + 8.
                - `cmp a, b` sets flags from b - a, then `jg`/`jle` etc. read the flags.
                - `test %eax, %eax` + `je` = "jump if eax is 0".

                ## gdb commands
                - `break phase_1`, `run`, `disas`, `stepi`, `x/s $rdi`, `info registers`
                - `x/6dw $rsp` to see six ints on the stack (phase 2 reads six numbers).

                Still confused about why the function does `sub $0x18, %rsp` at the start. I think it's making space for locals in the stack frame? Ask in OH.
            """),
        ),
    ],
    documents=[
        Document(
            file_name="cs210-syllabus.pdf",
            category="syllabus",
            summary="CS 210 syllabus: how software meets hardware, covering data representation, C programming, x86-64 assembly, the memory hierarchy and linking, assessed with labs, programming assignments and exams.",
            concept_notes=[
                ConceptNote(name="Environment", description="All work is done on the course's Linux server using gcc, make and gdb."),
                ConceptNote(name="Grading", description="Labs 15% (lowest dropped), programming assignments 40%, exams 45%."),
                ConceptNote(name="Late days", description="Three free late days for programming assignments across the semester."),
            ],
            extracted_text=_t("""
                CAS CS 210: Computer Systems
                Boston University

                Course Description
                This course examines how programs are actually executed on a computer. Students learn how data is represented in binary, how C programs map onto x86-64 machine code, how the stack and heap are organized, and how the memory hierarchy affects performance. Prerequisite: CAS CS 112.

                Textbook
                Bryant and O'Hallaron, Computer Systems: A Programmer's Perspective, 3rd edition.

                Grading
                Labs: 15% (lowest dropped)
                Programming Assignments: 40%
                Midterm Exam: 20%
                Final Exam: 25%

                Programming Assignments
                PA1 Bit Puzzles: implement integer operations with a restricted set of bitwise operators.
                PA2 Dynamic Array: a resizable array in C with no memory leaks.
                PA3 Binary Bomb: defuse a compiled program by reverse engineering its assembly in gdb.
                PA4 Cache Simulator: simulate hits, misses and evictions for a set-associative cache.

                Late Policy
                Each student has three late days for programming assignments. After those are used, late work loses 25% per day.

                Schedule
                Weeks 1-3: Bits, bytes, integers, floating point
                Weeks 4-6: C programming, pointers, dynamic memory
                Week 7: Midterm
                Weeks 8-10: x86-64 assembly, control flow, procedures
                Weeks 11-12: Memory hierarchy and caches
                Weeks 13-14: Linking and loading
            """),
        ),
        Document(
            file_name="cs210-lecture07-pointers-and-memory.pdf",
            category="lecture_notes",
            summary="Lecture on C pointers and process memory: pointer arithmetic, arrays vs pointers, the layout of a process's address space, and correct use of malloc and free.",
            concept_notes=[
                ConceptNote(name="Pointer arithmetic", description="p + 1 advances by sizeof(*p) bytes, not by one byte."),
                ConceptNote(name="Array decay", description="An array name used in an expression becomes a pointer to its first element."),
                ConceptNote(name="Heap vs stack", description="Locals live on the stack and vanish on return; malloc'd memory lives on the heap until freed."),
                ConceptNote(name="Dangling pointer", description="A pointer to memory that has been freed or to a returned function's local variable."),
                ConceptNote(name="Memory leak", description="Heap memory that is never freed after its last pointer is lost."),
            ],
            extracted_text=_t("""
                Lecture 7: Pointers and Memory

                A pointer is a variable that holds a memory address.
                int x = 42;
                int *p = &x;     // p holds the address of x
                *p = 7;          // writes 7 into x

                Pointer Arithmetic
                If p is an int *, then p + 1 points sizeof(int) = 4 bytes later. For a char *, p + 1 is one byte later. a[i] is defined as *(a + i).

                Arrays and Pointers
                int a[5];
                int *q = a;      // a decays to &a[0]
                sizeof(a) is 20, but sizeof(q) is 8 on a 64-bit machine.

                Process Address Space (low to high)
                text (code) | data (initialized globals) | bss (zeroed globals) | heap (grows up) ... stack (grows down)

                Dynamic Allocation
                int *arr = malloc(n * sizeof(int));
                if (arr == NULL) { /* handle error */ }
                ...
                free(arr);
                arr = NULL;

                Common Bugs
                1. Returning the address of a local variable: the stack frame is gone after return.
                2. Forgetting to free: a memory leak.
                3. Freeing twice: undefined behavior.
                4. Writing past the end of a buffer: may corrupt other data.

                Use valgrind --leak-check=full ./prog to find leaks and invalid reads.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Binary and Two's Complement", front="What is -x in two's complement, in terms of bitwise ops?", back="~x + 1"),
        Flashcard(concept="Binary and Two's Complement", front="Range of a signed 8-bit integer?", back="-128 to 127"),
        Flashcard(concept="C Pointers and Arrays", front="If int *p = 0x1000, what is p + 3?", back="0x100C, because each int is 4 bytes."),
        Flashcard(concept="Calling Conventions and Stack Frames", front="Which register holds a function's first argument in x86-64 (System V)?", back="%rdi"),
        Flashcard(concept="Calling Conventions and Stack Frames", front="Which register holds a function's return value?", back="%rax"),
        Flashcard(concept="x86-64 Assembly Basics", front="What does lea do differently from mov?", back="lea computes an address expression and stores it without reading memory; mov with a memory operand reads/writes memory."),
        Flashcard(concept="Bitwise Operations", front="Is >> on a signed int logical or arithmetic in gcc?", back="Arithmetic: it copies the sign bit into the vacated high bits."),
        Flashcard(concept="Dynamic Memory Allocation", front="What tool finds memory leaks in a C program?", back="valgrind (e.g. valgrind --leak-check=full ./prog)"),
        Flashcard(concept="IEEE 754 Floating Point", front="Float bias for the exponent field?", back="127 for 32-bit float (8 exponent bits); 1023 for 64-bit double."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["IEEE 754 Floating Point", "Calling Conventions and Stack Frames", "x86-64 Assembly Basics", "Dynamic Memory Allocation", "Bitwise Operations"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Data representation", concepts=["Binary and Two's Complement", "Bitwise Operations", "IEEE 754 Floating Point"]),
        Unit(name="C and memory", concepts=["C Pointers and Arrays", "Memory Layout", "Dynamic Memory Allocation"]),
        Unit(name="Machine-level programs", concepts=["x86-64 Assembly Basics", "Calling Conventions and Stack Frames"]),
        Unit(name="The memory system", concepts=["Caches and Locality", "Linking and Loading"]),
    ],
    study_guide=StudyGuide(
        goal="exam_prep", depth="deep",
        overview="The midterm covers data representation (integers, two's complement, bitwise ops, floating point) and C (pointers, arrays, structs, dynamic memory). Expect bit-level conversions by hand, short C-tracing questions, and one 'find the memory bug' problem.",
        topics=[
            StudyGuideTopic(name="Integer representation and bit manipulation",
                            importance="Several questions require converting between hex, binary, unsigned and signed by hand.",
                            concepts=["Binary and Two's Complement", "Bitwise Operations"]),
            StudyGuideTopic(name="Pointers and memory bugs",
                            importance="The longest question asks you to trace pointer code and identify leaks or dangling pointers.",
                            concepts=["C Pointers and Arrays", "Dynamic Memory Allocation", "Memory Layout"]),
            StudyGuideTopic(name="Floating point",
                            importance="One question decodes a 32-bit float; it's my weakest area, so do the practice problems twice.",
                            concepts=["IEEE 754 Floating Point"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Binary and Two's Complement", difficulty="easy", days_ago=45,
            questions=[
                QuizQuestion(
                    question="What is the 8-bit two's complement representation of -5?",
                    options=["1111 1011", "1000 0101", "1111 1010", "0000 0101"], correct_answer="1111 1011",
                    explanation="5 = 0000 0101, invert to 1111 1010, add 1."),
                QuizQuestion(
                    question="What is 0x2F in decimal?",
                    options=["47", "32", "215", "45"], correct_answer="47",
                    explanation="2 * 16 + 15 = 47."),
                QuizQuestion(
                    question="In C, what does the comparison -1 < 0u evaluate to?",
                    options=["0 (false)", "1 (true)", "It is a compile error", "Undefined behavior"], correct_answer="0 (false)",
                    explanation="-1 is converted to unsigned (UINT_MAX), which is larger than 0."),
            ],
            correct=[0, 1],
        ),
        QuizAttempt(
            concept="x86-64 Assembly Basics", difficulty="medium", days_ago=5,
            questions=[
                QuizQuestion(
                    question="In AT&T syntax, after mov %rdi, %rax, which register was written?",
                    options=["%rax", "%rdi", "Both", "Neither; it reads memory"], correct_answer="%rax",
                    explanation="AT&T syntax is source, destination."),
                QuizQuestion(
                    question="If %rdi = 0x100 and %rsi = 3, what does lea 8(%rdi,%rsi,4), %rax put in %rax?",
                    options=["0x114", "0x10C", "0x118", "The value stored at address 0x114"], correct_answer="0x114",
                    explanation="0x100 + 3*4 + 8 = 0x114; lea does not dereference."),
                QuizQuestion(
                    question="Which pair of instructions implements 'if (x == 0) goto L' for x in %eax?",
                    options=["test %eax, %eax then je L", "cmp %eax, %eax then jne L", "mov $0, %eax then jmp L", "add %eax, %eax then jg L"],
                    correct_answer="test %eax, %eax then je L",
                    explanation="test ANDs the register with itself, setting ZF when it is zero."),
                QuizQuestion(
                    question="What does the ret instruction do?",
                    options=["Pops the return address off the stack and jumps to it", "Copies %rax into the caller's frame",
                             "Restores every callee-saved register", "Frees the current stack frame's locals"],
                    correct_answer="Pops the return address off the stack and jumps to it",
                    explanation="call pushes the return address; ret pops it into %rip."),
            ],
            correct=[0, 2],
        ),
    ],
    session=TutorSession(
        days_ago=5, ended=True,
        name="Stack frames in the bomb lab",
        topic="Calling Conventions and Stack Frames",
        mode="expository",
        summary_bullets=[
            "Explained the function prologue (push %rbp; mov %rsp, %rbp; sub $N, %rsp).",
            "Connected sub from %rsp to reserving space for locals, since the stack grows down.",
            "Mapped phase_2's read_six_numbers buffer to offsets from %rsp.",
        ],
        messages=[
            ChatMessage(role="user", content="Phase 2 of my bomb starts with push %rbp, then sub $0x28,%rsp. Why subtract from the stack pointer? Doesn't that make it smaller?"),
            ChatMessage(role="assistant", content="It does make the address smaller, and that's the point: on x86-64 the stack grows toward lower addresses. Subtracting 0x28 from %rsp reserves 40 bytes below the old top of the stack for this function's local variables. When the function finishes, it adds the same amount back (or uses leave) before ret."),
            ChatMessage(role="user", content="So the 40 bytes are where the six numbers go? There's a call to read_six_numbers right after with mov %rsp,%rsi."),
            ChatMessage(role="assistant", content="Exactly. %rsi is the second argument register, so phase_2 is passing a pointer to the start of that local buffer as read_six_numbers's second argument (the first, in %rdi, is your input string). After the call, the six ints sit at (%rsp), 4(%rsp), 8(%rsp), up to 0x14(%rsp)."),
            ChatMessage(role="user", content="Oh, so in gdb I can do x/6dw $rsp right after that call to see what it parsed?"),
            ChatMessage(role="assistant", content="Yes. Then step through the loop after it: you'll usually see something like mov (%rbx),%eax compared against a value derived from the previous element. Write down the relationship between consecutive numbers, and that's the pattern the phase is checking."),
        ],
    ),
)
