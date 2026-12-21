"""Computer Science seed pack: CAS CS 112 — Introduction to Computer Science 2 (data structures)."""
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
# CAS CS 112 — Introduction to Computer Science 2 (data structures)
# ---------------------------------------------------------------------------

CS112 = Course(
    code="CAS CS 112",
    name="Introduction to Computer Science 2",
    department="Computer Science",
    nickname="CS 112 Data Structures",
    color="#10B981",
    concepts=[
        Concept(name="Java Classes and Interfaces", mastery=0.84,
                description="Encapsulation with private fields, constructors, interfaces like Bag<T> and List<T>, and generics in Java."),
        Concept(name="Arrays and ArrayLists", mastery=0.96,
                description="Fixed-size arrays vs resizable array-backed lists; O(1) indexing and the cost of shifting on insert/remove."),
        Concept(name="Linked Lists", mastery=0.79,
                description="Nodes with a next reference; insertion and deletion by relinking, traversal with a trailing pointer, and dummy head nodes."),
        Concept(name="Stacks and Queues", mastery=0.71,
                description="LIFO and FIFO abstract data types; array and linked implementations; push/pop/peek and insert/remove in O(1)."),
        Concept(name="Big-O Analysis", mastery=0.66,
                description="Counting operations as a function of n and keeping the dominant term: O(1), O(log n), O(n), O(n log n), O(n^2)."),
        Concept(name="Recursion and Backtracking", mastery=0.52,
                description="Recursive search that builds a partial solution, tests constraints, and undoes choices: N-Queens and Sudoku."),
        Concept(name="Sorting Algorithms", mastery=0.58,
                description="Selection, insertion, Shell, bubble, quicksort and mergesort: how each works and its best/average/worst-case time."),
        Concept(name="Binary Search Trees", mastery=0.33,
                description="Ordered binary trees where left < root < right; search, insert, and the three cases of delete; O(h) operations."),
        Concept(name="Hash Tables", mastery=0.17,
                description="Mapping keys to array slots with a hash function; collisions via separate chaining or open addressing; load factor."),
        Concept(name="Heaps and Priority Queues", mastery=0.04,
                description="Complete binary trees stored in arrays with the heap property; sift-down/sift-up and heapsort."),
    ],
    edges=[
        Edge(source="Java Classes and Interfaces", target="Linked Lists", relationship="prerequisite", strength=0.7),
        Edge(source="Linked Lists", target="Stacks and Queues", relationship="builds_on", strength=0.8),
        Edge(source="Arrays and ArrayLists", target="Stacks and Queues", relationship="builds_on", strength=0.6),
        Edge(source="Big-O Analysis", target="Sorting Algorithms", relationship="related", strength=0.8),
        Edge(source="Recursion and Backtracking", target="Sorting Algorithms", relationship="prerequisite", strength=0.6),
        Edge(source="Recursion and Backtracking", target="Binary Search Trees", relationship="prerequisite", strength=0.8),
        Edge(source="Arrays and ArrayLists", target="Hash Tables", relationship="prerequisite", strength=0.7),
        Edge(source="Binary Search Trees", target="Heaps and Priority Queues", relationship="related", strength=0.5),
    ],
    mastery_events=[
        MasteryEvent(concept="Linked Lists", delta=0.14, reason="PS4 linked-list methods passed all tests"),
        MasteryEvent(concept="Big-O Analysis", delta=-0.05, reason="Confused best and worst case of quicksort"),
        MasteryEvent(concept="Binary Search Trees", delta=0.08, reason="Practiced BST delete with two children"),
        MasteryEvent(concept="Recursion and Backtracking", delta=0.1, reason="Got N-Queens backtracking working"),
    ],
    categories=[
        Category(name="Problem Sets", weight=0.5),
        Category(name="Exams", weight=0.5),
    ],
    assignments=[
        Assignment(title="PS1: Java Review and ArrayBag", category="Problem Sets", type="homework",
                   due_in_days=-55, points_possible=100, points_earned=94),
        Assignment(title="PS2: Recursive Backtracking (N-Queens)", category="Problem Sets", type="homework",
                   due_in_days=-42, points_possible=100, points_earned=85),
        Assignment(title="PS3: Sorting and Big-O", category="Problem Sets", type="homework",
                   due_in_days=-29, points_possible=100, points_earned=88),
        Assignment(title="PS4: Linked Lists and LLList", category="Problem Sets", type="homework",
                   due_in_days=-18, points_possible=100, points_earned=96),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-11, points_possible=100, points_earned=80, is_midterm=True),
        Assignment(title="PS5: Stacks, Queues and BSTs", category="Problem Sets", type="homework",
                   due_in_days=9, points_possible=100),
        Assignment(title="PS6: Hash Tables and Heaps", category="Problem Sets", type="homework",
                   due_in_days=28, points_possible=100),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=42, points_possible=150),
    ],
    notes=[
        Note(
            title="Sorting algorithms comparison",
            tags=["sorting", "big-o", "midterm"],
            concepts=["Sorting Algorithms", "Big-O Analysis"],
            body=_t("""
                ## Running times (n = array length)

                | Algorithm | Best | Average | Worst | Extra memory |
                |---|---|---|---|---|
                | Selection | O(n^2) | O(n^2) | O(n^2) | O(1) |
                | Insertion | O(n) | O(n^2) | O(n^2) | O(1) |
                | Shell | O(n log n) | ~O(n^1.5) | O(n^1.5) | O(1) |
                | Quicksort | O(n log n) | O(n log n) | O(n^2) | O(log n) stack |
                | Mergesort | O(n log n) | O(n log n) | O(n log n) | O(n) |

                ### Things to remember
                - Insertion sort is **O(n)** on an already-sorted array, since each element only gets compared once.
                - Quicksort's worst case happens when the pivot is always the smallest/largest element (e.g. sorted input with first-element pivot).
                - Mergesort is the only one here that is O(n log n) in every case, but it needs a temp array.
                - Selection sort always does n(n-1)/2 comparisons no matter what.

                I lost points on PS3 for saying quicksort is O(n log n) worst case. It is NOT.
            """),
        ),
        Note(
            title="Linked list traversal patterns",
            tags=["linked-lists", "java"],
            concepts=["Linked Lists", "Java Classes and Interfaces", "Stacks and Queues"],
            body=_t("""
                ## Basic traversal
                ```java
                Node trav = head;
                while (trav != null) {
                    // do something with trav.val
                    trav = trav.next;
                }
                ```

                ## Trailing pointer (for deletes)
                Keep `trail` one node behind `trav` so you can do `trail.next = trav.next` to unlink.

                ## Dummy head node
                LLList uses a dummy head so inserting at position 0 is not a special case. `getNode(-1)` returns the dummy.

                ## Costs
                - get(i): O(i) because you have to walk there, vs O(1) for ArrayList.
                - addFirst: O(1).
                - A linked stack pushes and pops at the head, both O(1). A linked queue keeps a `rear` reference too.

                Draw boxes and arrows before writing ANY code. Every NullPointerException I hit on PS4 was a case I didn't draw (empty list or last node).
            """),
        ),
    ],
    documents=[
        Document(
            file_name="cs112-syllabus.pdf",
            category="syllabus",
            summary="CS 112 syllabus: data structures and algorithms in Java, covering recursion, sorting, linked lists, stacks and queues, trees, heaps and hash tables, graded on problem sets and exams.",
            concept_notes=[
                ConceptNote(name="Language", description="All assignments are written in Java using VS Code."),
                ConceptNote(name="Grading", description="Problem sets 50%, midterm and final exam 50% combined."),
                ConceptNote(name="Exam rule", description="You must pass the exam portion of the course to pass CS 112."),
            ],
            extracted_text=_t("""
                CAS CS 112: Introduction to Computer Science II
                Boston University

                Overview
                This course covers the fundamental data structures and algorithms used in computer science and the techniques for analyzing their efficiency. Programming assignments are completed in Java.

                Prerequisite: CAS CS 111 or equivalent experience with Python.

                Topics
                Java fundamentals; classes, interfaces and generics
                Recursion and recursive backtracking
                Sorting algorithms and Big-O notation
                Linked lists; the List abstract data type
                Stacks and queues
                Binary trees and binary search trees; balanced search trees
                Heaps and priority queues
                Hash tables
                Graphs (time permitting)

                Grading
                Problem sets: 50%
                Midterm exam: 20%
                Final exam: 30%
                Note: you must earn a passing average on the exams to pass the course.

                Problem Sets
                Each problem set has a written part (Part I) and a programming part (Part II). Submit through Gradescope. Late submissions within 24 hours receive a 10% deduction; after that, no credit.

                Office Hours
                Held daily in the CS lab. Please bring a specific question and the code you have tried.

                Textbook
                Course notes are posted on the course website; no textbook purchase is required.
            """),
        ),
        Document(
            file_name="cs112-lecture14-binary-search-trees.pdf",
            category="lecture_notes",
            summary="Lecture notes on binary search trees: the BST ordering property, search and insert, the three deletion cases, and why performance depends on tree height.",
            concept_notes=[
                ConceptNote(name="BST property", description="Every key in the left subtree is less than the root and every key in the right subtree is greater."),
                ConceptNote(name="Delete with two children", description="Replace the node's key with its inorder successor (smallest in right subtree), then delete the successor."),
                ConceptNote(name="Tree height", description="Operations are O(h); h is O(log n) when balanced and O(n) in the worst case."),
                ConceptNote(name="Inorder traversal", description="Visits a BST's keys in sorted order."),
            ],
            extracted_text=_t("""
                Binary Search Trees

                A binary search tree is a binary tree in which, for every node k:
                - all keys in k's left subtree are less than k's key
                - all keys in k's right subtree are greater than or equal to k's key

                An inorder traversal of a BST visits the keys in sorted order.

                Searching
                Start at the root. If the key equals the root's key, we're done. If it is smaller, search the left subtree; otherwise search the right subtree. Each comparison moves one level down the tree, so search is O(h), where h is the height.

                Inserting
                Search for the key; when we fall off the tree (reach null), attach a new leaf there. We keep a trailing reference to the parent so we can link the new node in.

                Deleting: three cases
                Case 1: the node has no children. Set the parent's reference to null.
                Case 2: the node has one child. Replace the node with its child.
                Case 3: the node has two children. Find the node's inorder successor, the smallest key in its right subtree. Copy the successor's key and data into the node, then delete the successor, which has at most one child.

                Efficiency
                In a balanced tree with n nodes, h = O(log n). If keys are inserted in sorted order, the tree degenerates into a linked list and h = O(n).
                Next lecture: balanced trees (2-3 trees) keep h logarithmic.
            """),
        ),
    ],
    flashcards=[
        Flashcard(concept="Linked Lists", front="Big-O of get(i) on a linked list vs an ArrayList?", back="Linked list O(i) / O(n) worst case; ArrayList O(1)."),
        Flashcard(concept="Sorting Algorithms", front="When is quicksort O(n^2)?", back="When the pivot is repeatedly the smallest or largest element, e.g. already-sorted input with the first element as pivot."),
        Flashcard(concept="Sorting Algorithms", front="Which sort is O(n) in the best case?", back="Insertion sort, on an already-sorted array."),
        Flashcard(concept="Recursion and Backtracking", front="What three steps does every backtracking method repeat?", back="Make a choice, recurse if the partial solution is valid, then undo the choice (backtrack)."),
        Flashcard(concept="Binary Search Trees", front="How do you delete a BST node with two children?", back="Replace its key with its inorder successor's key, then delete the successor node."),
        Flashcard(concept="Binary Search Trees", front="What traversal of a BST visits keys in sorted order?", back="Inorder: left subtree, root, right subtree."),
        Flashcard(concept="Hash Tables", front="What is a hash table's load factor?", back="Number of keys divided by table size; when it gets too high, collisions increase and the table should be resized."),
        Flashcard(concept="Stacks and Queues", front="Stack vs queue?", back="Stack is LIFO (push/pop at the top). Queue is FIFO (insert at rear, remove from front)."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Hash Tables", "Binary Search Trees", "Recursion and Backtracking", "Sorting Algorithms", "Stacks and Queues"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Java and analysis", concepts=["Java Classes and Interfaces", "Arrays and ArrayLists", "Big-O Analysis"]),
        Unit(name="Recursion and sorting", concepts=["Recursion and Backtracking", "Sorting Algorithms"]),
        Unit(name="Linear structures", concepts=["Linked Lists", "Stacks and Queues"]),
        Unit(name="Trees and hashing", concepts=["Binary Search Trees", "Hash Tables", "Heaps and Priority Queues"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        overview="The midterm covers Java classes and interfaces, recursion and backtracking, the sorting algorithms and their Big-O, and linked lists. Expect written traces (show the array after each pass), Big-O questions, and two code-writing problems in Java.",
        topics=[
            StudyGuideTopic(name="Sorting traces and running times",
                            importance="Heavily weighted: tracing passes of selection/insertion/quicksort and stating best/worst cases.",
                            concepts=["Sorting Algorithms", "Big-O Analysis"]),
            StudyGuideTopic(name="Linked list methods",
                            importance="One long problem asks you to write a method on a linked list without using get().",
                            concepts=["Linked Lists", "Java Classes and Interfaces"]),
            StudyGuideTopic(name="Recursive backtracking",
                            importance="A template-completion problem similar to N-Queens; know where the undo step goes.",
                            concepts=["Recursion and Backtracking"]),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Sorting Algorithms", difficulty="medium", days_ago=30,
            questions=[
                QuizQuestion(
                    question="What is the worst-case running time of quicksort?",
                    options=["O(n)", "O(n log n)", "O(n^2)", "O(log n)"], correct_answer="O(n^2)",
                    explanation="Bad pivots split the array into sizes 0 and n-1 every time."),
                QuizQuestion(
                    question="Which algorithm runs in O(n log n) time in the best, average and worst case?",
                    options=["Quicksort", "Mergesort", "Insertion sort", "Selection sort"], correct_answer="Mergesort",
                    explanation="Mergesort always splits in half and merges in linear time."),
                QuizQuestion(
                    question="After the first pass of selection sort on [5, 2, 8, 1, 9], what is the array?",
                    options=["[1, 2, 8, 5, 9]", "[2, 5, 8, 1, 9]", "[1, 5, 2, 8, 9]", "[2, 5, 1, 8, 9]"],
                    correct_answer="[1, 2, 8, 5, 9]",
                    explanation="Selection sort swaps the smallest element (1) into position 0."),
                QuizQuestion(
                    question="Why is insertion sort fast on an almost-sorted array?",
                    options=["Each element moves only a short distance, so few comparisons are needed",
                             "It uses a pivot to split the array in half",
                             "It skips the inner loop entirely",
                             "It copies the array into a temporary buffer first"],
                    correct_answer="Each element moves only a short distance, so few comparisons are needed",
                    explanation="The inner loop stops as soon as it finds an element that is not larger."),
            ],
            correct=[1, 2, 3],
        ),
        QuizAttempt(
            concept="Binary Search Trees", difficulty="hard", days_ago=6, state="abandoned",
            questions=[
                QuizQuestion(
                    question="In a BST, where is a node's inorder successor if the node has a right child?",
                    options=["The leftmost node of its right subtree", "Its parent", "The rightmost node of its left subtree", "The root"],
                    correct_answer="The leftmost node of its right subtree",
                    explanation="It is the smallest key larger than the node's key."),
                QuizQuestion(
                    question="Inserting 10, 20, 30, 40, 50 in that order into an empty BST gives a tree of what height?",
                    options=["2", "3", "4", "5"], correct_answer="4",
                    explanation="Sorted inserts form a chain of 5 nodes; with a single node at height 0, the height is 4."),
                QuizQuestion(
                    question="What is the worst-case time to search a BST with n nodes?",
                    options=["O(1)", "O(log n)", "O(n)", "O(n log n)"], correct_answer="O(n)",
                    explanation="A degenerate (linked-list-shaped) tree has height n - 1."),
            ],
            correct=[0],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="BST delete, case 3",
        topic="Binary Search Trees",
        mode="expository",
        summary_bullets=[
            "Reviewed the three BST deletion cases.",
            "Worked through deleting a node with two children using the inorder successor.",
            "Clarified why the successor has at most one child.",
        ],
        messages=[
            ChatMessage(role="user", content="I get deleting a leaf, but how do you delete a node in a BST that has two children? Lecture went fast."),
            ChatMessage(role="assistant", content="You can't just unlink it, because two subtrees would need one parent slot. Instead, you swap in a replacement key that keeps the BST property: the inorder successor, which is the smallest key in the node's right subtree. Go right once, then left as far as possible."),
            ChatMessage(role="user", content="So if I delete 26 from a tree where 26's right subtree is 35 with left child 30, the successor is 30?"),
            ChatMessage(role="assistant", content="Right, as long as 30 has no left child. Copy 30's key and data into the node holding 26. Now there are two 30s, so delete the original 30 from the right subtree. Every key on the left is still less than 30 and every key on the right is still greater, so the ordering holds."),
            ChatMessage(role="user", content="And deleting the second 30 is easy because...?"),
            ChatMessage(role="assistant", content="Because the successor is the leftmost node, it can't have a left child, so it has zero or one child. That means removing it is always case 1 or case 2, never another case 3. In code, you link the successor's parent to the successor's right child."),
        ],
    ),
)
