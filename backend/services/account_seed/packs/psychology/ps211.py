"""Psychology major seed pack: CAS PS 211 — Introduction to Experimental Design."""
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
# CAS PS 211 — Introduction to Experimental Design
# ---------------------------------------------------------------------------

PS211 = Course(
    code="CAS PS 211",
    name="Introduction to Experimental Design",
    department="Psychological and Brain Sciences",
    nickname="Exp Design (Stats)",
    color="#3E7CB1",
    concepts=[
        Concept(name="Scales of Measurement", mastery=0.96,
                description="Nominal, ordinal, interval and ratio scales and which statistics each allows."),
        Concept(name="Descriptive Statistics", mastery=0.79,
                description="Mean, median, mode, range, variance and standard deviation; skew and its "
                            "effect on the mean."),
        Concept(name="Normal Distribution and z-Scores", mastery=0.58,
                description="Standardizing scores with z = (X - mean) / SD, the 68-95-99.7 rule, and "
                            "finding percentiles from the unit normal table."),
        Concept(name="Hypothesis Testing", mastery=0.47,
                description="Null and alternative hypotheses, alpha, p-values, critical regions and the "
                            "logic of rejecting H0."),
        Concept(name="Sampling Distributions", mastery=0.42,
                description="Distribution of sample means, the central limit theorem, and the standard "
                            "error sigma / sqrt(n)."),
        Concept(name="Type I and Type II Errors", mastery=0.35,
                description="False positives (alpha) vs misses (beta) and how the two trade off."),
        Concept(name="Independent-Samples t-Test", mastery=0.24,
                description="Comparing two group means with pooled variance; df = n1 + n2 - 2; Cohen's d "
                            "as effect size."),
        Concept(name="Correlation and Regression", mastery=0.13,
                description="Pearson's r, r-squared as variance explained, and the least-squares line "
                            "Y-hat = a + bX."),
        Concept(name="Statistical Power", mastery=0.06,
                description="Power = 1 - beta; how sample size, effect size and alpha change it."),
        Concept(name="One-Way ANOVA", mastery=0.02,
                description="Comparing three or more means with the F ratio of between- to within-group "
                            "variance, and post hoc tests."),
    ],
    edges=[
        Edge(source="Scales of Measurement", target="Descriptive Statistics", relationship="prerequisite", strength=0.7),
        Edge(source="Descriptive Statistics", target="Normal Distribution and z-Scores", relationship="prerequisite", strength=0.85),
        Edge(source="Normal Distribution and z-Scores", target="Sampling Distributions", relationship="prerequisite", strength=0.85),
        Edge(source="Sampling Distributions", target="Hypothesis Testing", relationship="prerequisite", strength=0.9),
        Edge(source="Type I and Type II Errors", target="Hypothesis Testing", relationship="part_of", strength=0.8),
        Edge(source="Hypothesis Testing", target="Independent-Samples t-Test", relationship="prerequisite", strength=0.9),
        Edge(source="Independent-Samples t-Test", target="One-Way ANOVA", relationship="builds_on", strength=0.8),
        Edge(source="Type I and Type II Errors", target="Statistical Power", relationship="prerequisite", strength=0.85),
        Edge(source="Descriptive Statistics", target="Correlation and Regression", relationship="prerequisite", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="Descriptive Statistics", delta=0.12, reason="Full marks on SPSS Lab 1"),
        MasteryEvent(concept="Sampling Distributions", delta=-0.1, reason="Confused SD with standard error on quiz"),
        MasteryEvent(concept="Independent-Samples t-Test", delta=-0.05, reason="Wrong degrees of freedom on SPSS Lab 3"),
        MasteryEvent(concept="Type I and Type II Errors", delta=0.08, reason="Tutor session on alpha and beta"),
    ],
    categories=[
        Category(name="Exams", weight=0.50),
        Category(name="SPSS Labs", weight=0.30),
        Category(name="Research Proposal", weight=0.20),
    ],
    assignments=[
        Assignment(title="SPSS Lab 1: Frequency Distributions and Descriptives", category="SPSS Labs",
                   type="homework", due_in_days=-57, points_possible=20, points_earned=19),
        Assignment(title="SPSS Lab 2: z-Scores and Percentiles", category="SPSS Labs",
                   type="homework", due_in_days=-43, points_possible=20, points_earned=16),
        Assignment(title="Research Proposal Draft: Hypothesis and Design", category="Research Proposal",
                   type="project", due_in_days=-32, points_possible=30, points_earned=24),
        Assignment(title="Midterm Exam", category="Exams", type="exam",
                   due_in_days=-21, points_possible=100, points_earned=68, is_midterm=True),
        Assignment(title="SPSS Lab 3: Independent-Samples t-Test", category="SPSS Labs",
                   type="homework", due_in_days=-8, points_possible=20, points_earned=14),
        Assignment(title="SPSS Lab 4: Correlation and Regression", category="SPSS Labs",
                   type="homework", due_in_days=9, points_possible=20),
        Assignment(title="Final Research Proposal", category="Research Proposal",
                   type="project", due_in_days=28, points_possible=70),
        Assignment(title="Final Exam", category="Exams", type="exam",
                   due_in_days=42, points_possible=100),
    ],
    notes=[
        Note(
            title="SD vs standard error (finally)",
            tags=["stats", "midterm", "confusing"],
            concepts=["Sampling Distributions", "Descriptive Statistics", "Normal Distribution and z-Scores"],
            body=(
                "## Two different spreads, two different distributions\n\n"
                "- **Standard deviation (SD, sigma or s)**: how spread out *individual scores* are "
                "around the mean of ONE sample or population.\n"
                "- **Standard error (SE = sigma / sqrt(n))**: how spread out *sample means* are around "
                "mu, if you took sample after sample of size n.\n\n"
                "### Central limit theorem\n"
                "The distribution of sample means:\n"
                "1. has mean = mu\n"
                "2. has SD = sigma / sqrt(n) (that IS the standard error)\n"
                "3. approaches normal as n gets big (n >= 30 rule of thumb), even if the population "
                "isn't normal\n\n"
                "### Worked example from section\n"
                "IQ: mu = 100, sigma = 15. Sample of n = 25 -> SE = 15/5 = 3.\n"
                "Probability a sample mean > 106: z = (106 - 100)/3 = 2.00 -> p = .0228.\n"
                "For ONE person scoring > 106, z = 6/15 = 0.40 -> p = .3446. Totally different!\n\n"
                "**Bigger n -> smaller SE -> sample means hug mu more tightly.**"
            ),
        ),
        Note(
            title="Research proposal brainstorm",
            tags=["proposal", "project"],
            concepts=["Hypothesis Testing", "Independent-Samples t-Test", "Statistical Power"],
            body=(
                "## Idea: does phone presence hurt working memory?\n"
                "Based on Ward et al. (2017) \"Brain Drain\" paper: just having your phone on the desk "
                "lowered working memory capacity.\n\n"
                "**IV:** phone location (on desk, face down vs in another room) - between subjects\n"
                "**DV:** operation span (OSPAN) score\n"
                "**H0:** mu_desk = mu_other room\n"
                "**H1:** mu_desk < mu_other room (one-tailed? TA said justify it or use two-tailed)\n\n"
                "### Design notes\n"
                "- Random assignment to condition (NOT just letting people choose)\n"
                "- Control: same room, same instructions, phones silenced in both conditions\n"
                "- Analysis: independent-samples t-test, alpha = .05, df = n1 + n2 - 2\n\n"
                "### Power - need to figure this out\n"
                "Feedback on draft: \"How many participants do you need?\" Ward's effect was roughly "
                "d = 0.4. Need to look up a power table or use G*Power for 80% power. I think it's "
                "around 100 per group for one-tailed, which is a lot for SONA."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ps211-syllabus.pdf",
            category="syllabus",
            summary=(
                "PS 211 syllabus: descriptive and inferential statistics for psychology with weekly SPSS "
                "labs, a semester-long research proposal and two exams."
            ),
            concept_notes=[
                ConceptNote(name="Descriptive Statistics", description="Weeks 1-3, with SPSS Lab 1."),
                ConceptNote(name="Hypothesis Testing", description="Core logic introduced before the midterm."),
                ConceptNote(name="Independent-Samples t-Test", description="First inferential test, SPSS Lab 3."),
                ConceptNote(name="One-Way ANOVA", description="Final unit of the semester."),
            ],
            extracted_text=(
                "PS 211 INTRODUCTION TO EXPERIMENTAL DESIGN IN PSYCHOLOGY\n"
                "Prerequisite: PS 101. Lecture Tu/Th 12:30-1:45; lab sections meet weekly in the SPSS "
                "computer lab.\n\n"
                "DESCRIPTION\n"
                "An introduction to the logic of experimental design and the statistics psychologists "
                "use to evaluate data. Topics: scales of measurement, frequency distributions, measures "
                "of central tendency and variability, z-scores and the normal distribution, sampling "
                "distributions, hypothesis testing, t-tests, correlation and regression, and one-way "
                "analysis of variance. Students design an original study and write an APA-style "
                "research proposal.\n\n"
                "GRADING\n"
                "Midterm 20% | Final 30% | SPSS labs 30% | Research proposal 20% (draft 30 points, "
                "final 70 points)\n\n"
                "CALCULATORS AND TABLES\n"
                "Bring a scientific calculator to every exam. Unit normal, t and F tables are provided. "
                "Exams require you to show the formula, the numbers substituted, and a sentence stating "
                "the conclusion in APA format, e.g. t(38) = 2.41, p < .05.\n\n"
                "LAB POLICY\n"
                "Labs are due the following week before your section meets. Submit the SPSS output and "
                "the written interpretation; output alone earns no credit. Missed labs can be made up "
                "within one week with documentation."
            ),
        ),
        Document(
            file_name="ps211-lecture-hypothesis-testing.pdf",
            category="lecture_notes",
            summary=(
                "Lecture notes on the four steps of hypothesis testing, alpha and critical regions, "
                "one- vs two-tailed tests, and Type I and Type II errors."
            ),
            concept_notes=[
                ConceptNote(name="Hypothesis Testing", description="The four-step procedure with a z-test example."),
                ConceptNote(name="Type I and Type II Errors", description="The 2x2 decision table and the meaning of alpha and beta."),
                ConceptNote(name="Statistical Power", description="Power previewed as the probability of correctly rejecting H0."),
                ConceptNote(name="Sampling Distributions", description="Critical regions are defined on the distribution of sample means."),
            ],
            extracted_text=(
                "LECTURE 8 - HYPOTHESIS TESTING\n\n"
                "Step 1. State the hypotheses. H0: the treatment has no effect (mu = 80). H1: the "
                "treatment has an effect (mu not equal to 80).\n"
                "Step 2. Set the criterion. With alpha = .05 two-tailed, the critical region is z > 1.96 "
                "or z < -1.96.\n"
                "Step 3. Collect data and compute the test statistic. z = (M - mu) / SE, where "
                "SE = sigma / sqrt(n).\n"
                "Step 4. Decide. If z falls in the critical region, reject H0.\n\n"
                "Example: A sample of n = 16 students who used a new study app scored M = 86 on a test "
                "with mu = 80, sigma = 12. SE = 12 / 4 = 3. z = (86 - 80) / 3 = 2.00. Since 2.00 > 1.96, "
                "reject H0: the app had a significant effect, z = 2.00, p < .05.\n\n"
                "Errors in hypothesis testing:\n"
                "                 H0 true            H0 false\n"
                "Reject H0        Type I (alpha)     Correct (power)\n"
                "Retain H0        Correct            Type II (beta)\n\n"
                "Lowering alpha to .01 makes a Type I error less likely but a Type II error more likely. "
                "A p-value is the probability of data this extreme IF H0 is true. It is NOT the "
                "probability that H0 is true.\n\n"
                "One-tailed tests put the entire alpha in one tail (critical z = 1.65) and must be "
                "justified before seeing the data."
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Sampling Distributions", front="Formula for the standard error of the mean", back="SE = sigma / sqrt(n)."),
        Flashcard(concept="Type I and Type II Errors", front="Type I error", back="Rejecting H0 when it is actually true (a false positive); probability = alpha."),
        Flashcard(concept="Type I and Type II Errors", front="Type II error", back="Failing to reject H0 when it is false (a miss); probability = beta."),
        Flashcard(concept="Independent-Samples t-Test", front="df for an independent-samples t-test", back="n1 + n2 - 2."),
        Flashcard(concept="Normal Distribution and z-Scores", front="Critical z for alpha = .05, two-tailed", back="+/- 1.96."),
        Flashcard(concept="Correlation and Regression", front="What does r-squared tell you?", back="The proportion of variance in Y explained by its linear relationship with X."),
        Flashcard(concept="Scales of Measurement", front="Which scale of measurement has a true zero?", back="Ratio (e.g. reaction time in ms)."),
        Flashcard(concept="Hypothesis Testing", front="What is a p-value?", back="The probability of obtaining results at least this extreme if the null hypothesis is true."),
    ],
    card_sets=[
        CardSet(name="Final Exam review", concepts=["Correlation and Regression", "Independent-Samples t-Test", "Type I and Type II Errors", "Sampling Distributions", "Hypothesis Testing"],
                exam="Final Exam", days_ago=2),
    ],
    units=[
        Unit(name="Describing data", concepts=["Scales of Measurement", "Descriptive Statistics", "Normal Distribution and z-Scores"]),
        Unit(name="Statistical inference", concepts=["Sampling Distributions", "Hypothesis Testing", "Type I and Type II Errors", "Statistical Power"]),
        Unit(name="Comparing groups and variables", concepts=["Independent-Samples t-Test", "One-Way ANOVA", "Correlation and Regression"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        exam_concepts=["Scales of Measurement", "Descriptive Statistics", "Normal Distribution and z-Scores", "Sampling Distributions", "Hypothesis Testing", "Type I and Type II Errors"],
        overview=(
            "The midterm covers descriptive statistics through the logic of hypothesis testing with "
            "z-scores. Every computation question also asks for an interpretation sentence, so practice "
            "writing the APA-style conclusion along with the number."
        ),
        topics=[
            StudyGuideTopic(
                name="z-scores and the normal distribution",
                importance="Percentile and probability questions from the unit normal table are about a quarter of the exam.",
                concepts=["Converting raw scores to z and back", "Using the unit normal table for proportions",
                          "The 68-95-99.7 rule", "Percentile ranks"],
            ),
            StudyGuideTopic(
                name="Sampling distributions",
                importance="I lost the most points here on the quiz and it underlies every test after the midterm.",
                concepts=["Standard deviation vs standard error", "Central limit theorem",
                          "z for a sample mean uses SE, not sigma"],
            ),
            StudyGuideTopic(
                name="Logic of hypothesis testing",
                importance="Expect a full four-step hypothesis test as the main free-response problem.",
                concepts=["Stating H0 and H1", "Alpha and critical regions",
                          "Type I vs Type II errors", "What a p-value does and does not mean"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Descriptive Statistics", difficulty="easy", days_ago=50, correct=[0, 1, 2, 3],
            questions=[
                QuizQuestion(
                    question="In a strongly positively skewed distribution, which is typically largest?",
                    options=["Mean", "Median", "Mode", "They are all equal"],
                    correct_answer="Mean",
                    explanation="Extreme high scores pull the mean toward the tail."),
                QuizQuestion(
                    question="Which measure of central tendency is most appropriate for nominal data?",
                    options=["Mode", "Mean", "Median", "Standard deviation"],
                    correct_answer="Mode",
                    explanation="Nominal categories have no order, so only the mode makes sense."),
                QuizQuestion(
                    question="If every score in a data set is increased by 5 points, the standard deviation:",
                    options=["Stays the same", "Increases by 5", "Increases by 25", "Doubles"],
                    correct_answer="Stays the same",
                    explanation="Adding a constant shifts every score equally, so the spread is unchanged."),
                QuizQuestion(
                    question="Why does the sample variance divide by n - 1 instead of n?",
                    options=["To correct the tendency of samples to underestimate population variability",
                             "To make the arithmetic easier", "Because one score is always an outlier",
                             "To convert variance into standard deviation"],
                    correct_answer="To correct the tendency of samples to underestimate population variability",
                    explanation="Using n - 1 (degrees of freedom) gives an unbiased estimate of the population variance."),
            ],
        ),
        QuizAttempt(
            concept="Sampling Distributions", difficulty="medium", days_ago=29, correct=[2, 3],
            questions=[
                QuizQuestion(
                    question="A population has mu = 100 and sigma = 15. What is the standard error for samples of n = 25?",
                    options=["3", "15", "0.6", "5"],
                    correct_answer="3",
                    explanation="SE = 15 / sqrt(25) = 15 / 5 = 3."),
                QuizQuestion(
                    question="Using the same population, what is the z-score for a sample mean of 106 (n = 25)?",
                    options=["2.00", "0.40", "6.00", "1.06"],
                    correct_answer="2.00",
                    explanation="z = (106 - 100) / 3 = 2.00. Using sigma instead of SE gives the wrong 0.40."),
                QuizQuestion(
                    question="As sample size increases, the standard error:",
                    options=["Decreases", "Increases", "Stays the same", "Equals the population SD"],
                    correct_answer="Decreases",
                    explanation="SE = sigma / sqrt(n), so larger n gives a smaller SE."),
                QuizQuestion(
                    question="The central limit theorem says the distribution of sample means approaches normal when:",
                    options=["The sample size is large", "The population is normal only",
                             "The standard deviation is small", "The mean equals the median"],
                    correct_answer="The sample size is large",
                    explanation="For large n (about 30 or more) the sampling distribution is approximately normal regardless of population shape."),
            ],
        ),
        QuizAttempt(
            concept="Independent-Samples t-Test", difficulty="hard", days_ago=8, state="abandoned", correct=[1],
            questions=[
                QuizQuestion(
                    question="A study compares 20 participants in a control group with 20 in a treatment group. The df for an independent-samples t-test is:",
                    options=["38", "39", "19", "40"],
                    correct_answer="38",
                    explanation="df = n1 + n2 - 2 = 20 + 20 - 2 = 38."),
                QuizQuestion(
                    question="Which assumption does the pooled-variance t-test make?",
                    options=["Homogeneity of variance", "Equal means in both populations",
                             "Sample sizes larger than 100", "A correlation between groups"],
                    correct_answer="Homogeneity of variance",
                    explanation="Pooling assumes both populations share the same variance (check with Levene's test)."),
                QuizQuestion(
                    question="Group means differ by 6 points and the pooled SD is 12. Cohen's d is:",
                    options=["0.50", "2.00", "0.20", "6.00"],
                    correct_answer="0.50",
                    explanation="d = mean difference / pooled SD = 6 / 12 = 0.50, a medium effect."),
                QuizQuestion(
                    question="With everything else equal, increasing the sample size in each group will:",
                    options=["Make it more likely to reject H0 for a real effect", "Increase Cohen's d",
                             "Increase the standard error", "Increase alpha"],
                    correct_answer="Make it more likely to reject H0 for a real effect",
                    explanation="Larger n shrinks the standard error and raises power; d is unaffected."),
            ],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Alpha, beta and power",
        topic="Type I and Type II Errors",
        mode="socratic",
        summary_bullets=[
            "A Type I error rejects a true null; its probability is alpha.",
            "A Type II error misses a real effect; its probability is beta, and power = 1 - beta.",
            "Lowering alpha trades fewer false positives for more misses unless n increases.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "I always mix up Type I and Type II errors. Is there a way to actually remember which is which?")),
            ChatMessage(role="assistant", content=(
                "Let's anchor it to a concrete case. Picture a COVID test where the null hypothesis is "
                "'this person is not infected.' If the test says positive but the person is healthy, "
                "did we wrongly reject the null or wrongly keep it?")),
            ChatMessage(role="user", content="We rejected it when it was true. So that's a false positive."),
            ChatMessage(role="assistant", content=(
                "Right, and that is a Type I error, with probability alpha. A trick: Type I is the first "
                "mistake a hasty researcher makes, claiming an effect that is not there. Now, what would "
                "a Type II error be in the COVID example?")),
            ChatMessage(role="user", content=(
                "The test says negative but the person actually has it. So a miss. And that's beta?")),
            ChatMessage(role="assistant", content=(
                "Exactly. Power is 1 - beta, the chance of catching an effect that really exists. Here is "
                "the trade-off that shows up on exams: if you drop alpha from .05 to .01 without changing "
                "anything else, you make false positives rarer, but your critical region shrinks, so "
                "beta goes up and power goes down. The usual fix is a bigger sample, which is exactly the "
                "question your proposal feedback asked about.")),
        ],
    ),
)
