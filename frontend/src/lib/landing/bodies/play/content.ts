/**
 * The 'play' body's own fixture content: quiz questions for the two concepts
 * the thread fixtures do not cover (AVL rotations in CS 112, Sampling in
 * STAT 101), the thread's Eigenvalues questions with their options
 * reordered, and the recorded Expository session on Sampling. Eigenvalues
 * reuses the thread's Socratic session (lib/landing), and AVL rotations
 * reuses the Teach-back session the product's demos have always used
 * (sampleCourse SAMPLE_SESSIONS).
 *
 * The keys are spread over A to D in every bank, so a visitor who taps one
 * letter every time never gets a run right (play.test.ts holds it).
 *
 * Fixture data, never a real account: the landing replays a session, it
 * never answers a visitor. A quiz that opens Easy needs at most three Easy,
 * one Medium and one Hard question in a run of three (quizModel); each bank
 * has a spare at the upper levels.
 */
import { THREAD_QUESTIONS, type QuizQuestion } from '../roundOneQuiz';
import type { ReplayTurn } from '../../replay';

/** Per thread question, its options in the order this workspace shows them
 *  (indices into the thread's own order). */
const EIGEN_ORDER: Readonly<Record<string, readonly number[]>> = {
  e1: [0, 1, 2, 3], e2: [1, 2, 3, 0], e3: [0, 1, 3, 2],
  m1: [3, 2, 0, 1], m2: [2, 0, 1, 3], m3: [2, 1, 0, 3],
  h1: [2, 0, 1, 3], h2: [3, 0, 1, 2], h3: [1, 2, 0, 3],
};

/** The thread's Eigenvalues questions, word for word, in that order. */
export const EIGEN_QUESTIONS: readonly QuizQuestion[] = THREAD_QUESTIONS.map((q) => {
  const order = EIGEN_ORDER[q.id];
  if (!order) throw new Error(`No option order for ${q.id}`);
  return { ...q, options: order.map((i) => q.options[i]), correct: order.indexOf(q.correct) };
});

export const AVL_QUESTIONS: readonly QuizQuestion[] = [
  { id: 'avl-e1', difficulty: 'Easy', text: 'In an AVL tree, how far apart may the heights of a node’s two subtrees be?',
    options: ['At most one level', 'At most two levels', 'They must be equal', 'Any amount, if the tree is full'], correct: 0,
    explanation: 'That is the AVL rule: at every node the two subtree heights differ by at most one. An insert that makes the gap two calls for a rotation.' },
  { id: 'avl-e2', difficulty: 'Easy', text: 'Insert 10, 20 and 30 into an empty AVL tree. Which key is the root once it is balanced?',
    options: ['10', '20', '30', 'No rotation is needed'], correct: 1,
    explanation: 'After 30 goes in, 10 is two levels heavier on its right. A left rotation at 10 lifts 20 to the root, with 10 and 30 below it.' },
  { id: 'avl-e3', difficulty: 'Easy', text: 'What does a rotation keep true about an AVL tree?',
    options: ['Every leaf is at the same depth', 'Each node has two children', 'The root holds the median key', 'Its height stays O(log n)'], correct: 3,
    explanation: 'Rotations restore balance, so the height stays O(log n) and search, insert and delete stay fast. Leaves can still sit at different depths.' },
  { id: 'avl-m1', difficulty: 'Medium', text: 'After a left rotation at node x, which node takes x’s place?',
    options: ['x’s parent', 'x’s left child', 'x’s right child', 'The smallest key below x'], correct: 2,
    explanation: 'The right child moves up into x’s place and x moves down to become its left child. The child’s old left subtree becomes x’s right subtree.' },
  { id: 'avl-m2', difficulty: 'Medium', text: 'Insert 30, 10 and 20 into an empty AVL tree. What restores balance?',
    options: ['Nothing; it is balanced', 'One right rotation at 30', 'One left rotation at 10', 'A left rotation at 10, then a right rotation at 30'], correct: 3,
    explanation: '10 hangs left of 30 and 20 hangs right of 10, a zig-zag. A left rotation at 10 straightens it, then a right rotation at 30 lifts 20 to the root.' },
  { id: 'avl-h1', difficulty: 'Hard', text: 'At most how many rotations does one AVL insertion need to restore balance?',
    options: ['One per level of the tree', 'O(log n) double rotations', 'One single or one double rotation', 'None; inserts never unbalance it'], correct: 2,
    explanation: 'Fixing the lowest unbalanced node gives its subtree back the height it had before the insert, so nothing above it is out of balance.' },
  { id: 'avl-h2', difficulty: 'Hard', text: 'Which bound holds for the height h of an AVL tree with n nodes?',
    options: ['h = O(1)', 'h = O(log n)', 'h = O(√n)', 'h = O(n)'], correct: 1,
    explanation: 'The fewest nodes an AVL tree of height h can hold grows like the Fibonacci numbers, so h stays below about 1.44 log₂ n.' },
];

export const SAMPLING_QUESTIONS: readonly QuizQuestion[] = [
  { id: 'smp-e1', difficulty: 'Easy', text: 'What does the mean of a random sample estimate?',
    options: ['The population mean', 'The sample’s largest value', 'The population’s spread', 'The sample size'], correct: 0,
    explanation: 'The sample mean is a statistic, worked out from the data you collected. It estimates the population mean, the parameter you cannot measure directly.' },
  { id: 'smp-e2', difficulty: 'Easy', text: 'Which sample best represents all the students at a university?',
    options: ['Everyone in one lecture', 'Volunteers from an online poll', 'Your own friends', 'A simple random sample of enrolled students'], correct: 3,
    explanation: 'In a simple random sample every student has the same chance of being chosen. The others pick people by convenience or by who volunteers.' },
  { id: 'smp-e3', difficulty: 'Easy', text: 'As the sample size grows, how much do sample means vary from sample to sample?',
    options: ['More', 'Less', 'The same', 'Not at all once n reaches 30'], correct: 1,
    explanation: 'The standard error of the mean is σ/√n, so larger samples give means that cluster more tightly round the population mean.' },
  { id: 'smp-m1', difficulty: 'Medium', text: 'A population has σ = 12. What is the standard error of the mean for samples of 36?',
    options: ['1/3', '2', '6', '12'], correct: 1,
    explanation: 'Standard error = σ/√n = 12/√36 = 12/6 = 2.' },
  { id: 'smp-m2', difficulty: 'Medium', text: 'To halve the standard error of the mean, how must the sample size change?',
    options: ['Half as large', 'Twice as large', 'Four times as large', '30 more observations'], correct: 2,
    explanation: 'The standard error is σ/√n, so halving it needs √n to double, and that takes four times the sample size.' },
  { id: 'smp-h1', difficulty: 'Hard', text: 'Incomes are strongly right-skewed. What shape do the means of samples of 100 incomes take?',
    options: ['Uniform', 'Left-skewed', 'Right-skewed, like the incomes', 'Roughly normal'], correct: 3,
    explanation: 'By the central limit theorem, means of large samples are roughly normal whatever the population’s shape. 100 is large enough for most skewed data.' },
  { id: 'smp-h2', difficulty: 'Hard', text: 'Samples of 25 come from a population with σ = 10. About what share of their means lie within 4 of μ?',
    options: ['About 50%', 'About 68%', 'About 95%', 'All of them'], correct: 2,
    explanation: 'The standard error is 10/√25 = 2, so 4 is two standard errors, and about 95% of a roughly normal distribution lies within two of its centre.' },
];

/** The recorded Expository session on Sampling (STAT 101). */
export const SAMPLING_TURNS: readonly ReplayTurn[] = [
  { role: 'user', text: 'What is a sampling distribution?' },
  { role: 'assistant', text: 'The distribution of a statistic, such as the sample mean $\\bar{x}$, over every sample of size $n$ you could draw. Each sample gives a slightly different $\\bar{x}$, and the sampling distribution shows how they spread.' },
  { role: 'user', text: 'How far do they spread?' },
  { role: 'assistant', text: 'By the standard error, $\\sigma / \\sqrt{n}$. With $\\sigma = 15$ and $n = 25$ it is $15 / 5 = 3$, so most sample means land within about $6$ of $\\mu$. From lecture 6, slide 11.' },
];
