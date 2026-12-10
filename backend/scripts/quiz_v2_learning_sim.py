"""Does a quiz v2 session measure what it claims to? (spec §21.4 step 2)

One thousand simulated students with a KNOWN true mastery answer v2 items
through the real evidence mapping and the real BKT arithmetic. Then we ask
the only question that matters before the flag goes on:

    How often does the system call a student mastered when they are not?

That number has to be small, because `is_mastered` is what the graph's 100%,
the Mastered check and a thousand XP all rest on. A student told they have
mastered something they have not will stop practising it, and the product
will have actively made their outcome worse.

**None of the maths is simulated.** A student has a true binary state —
know it or not — that flips to known at some rate as they practise; they
slip when they know it and guess when they do not, at the channel's own S
and G. That is BKT's own generative model. What happens to BELIEF after each
answer is `learning/bkt.py` and `learning/evidence.py`, unchanged: a
simulation that reimplemented the update would be testing the simulation.

**`mc` reaching 0% on both columns is the system working**, not a bug.
§8.4: multiple choice cannot supply a strong observation, so a student who
only ever clicks options never reads as mastered however high the belief
climbs. It is reported rather than hidden, because a reader who did not know
that rule would otherwise think the row was broken.

    python scripts/quiz_v2_learning_sim.py
    python scripts/quiz_v2_learning_sim.py --students 5000 --seed 7

Deterministic for a given seed, so a report in a PR can be reproduced.
"""

from __future__ import annotations

import argparse
import pathlib
import random
import statistics
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from learning import bkt  # noqa: E402
from learning.evidence import Evidence, evidence_weight  # noqa: E402
from learning.params import BKT_L0, CHANNELS  # noqa: E402

#: Spec §21.4: the bar. Above this, the flag does not go on.
FALSE_MASTERY_TARGET = 0.02

#: A student is counted as "did not learn it" when their TRUE state at the
#: end of their practice is still not-known. Classifying by their STARTING
#: state would be the wrong question: every student starts not knowing, and
#: a system that never let anyone reach mastery would score perfectly.
#:
#: This is the correction a first version of this script got wrong. It held
#: true mastery CONSTANT across 36 opportunities and reported 7% false
#: mastery — but BKT's whole model is that practice teaches, so a student who
#: answers 36 questions and never improves contradicts the assumption the
#: arithmetic is built on. The simulation was measuring its own premise.

#: How likely a simulated student is to actually learn from one opportunity.
#: Two populations: `learners` pick up the concept at about the rate BKT
#: assumes, `stuck` students barely move — the ones a false-mastery number
#: is really about, because they are who the system must not wave through.
LEARNER_T = 0.15
STUCK_T = 0.01

#: A session's worth of answers on one concept. Twelve is `standard`.
ITEMS_PER_SESSION = 12

#: How many sessions a simulated student does. Three is a realistic amount
#: of practice before an exam, and it is where false mastery would show.
SESSIONS = 3


def answers_correctly(knows: bool, channel: str, rng: random.Random) -> bool:
    """Whether this student gets this item right.

    The generative model BKT assumes: a student who knows it SLIPS with
    probability S, one who does not GUESSES with probability G. Using the
    channel's own G and S is what makes this a fair test — an `mc` item
    really is guessable a quarter of the time, and a simulation that
    pretended otherwise would flatter the system.
    """
    params = CHANNELS[channel]
    return (
        rng.random() >= float(params["S"]) if knows
        else rng.random() < float(params["G"])
    )


def run_student(
    transfer: float,
    channel: str,
    rng: random.Random,
    *,
    sessions: int = SESSIONS,
    items: int = ITEMS_PER_SESSION,
) -> tuple[float, bool, bool]:
    """One student's practice.

    Returns (final p_known, what the system decided, whether they really
    knew it at the end).

    The student has a true binary state — know it or not — that can flip to
    known at `transfer` per opportunity, which is BKT's own model of
    learning. Every belief update is the REAL `bkt.update` over a real
    `Evidence`; the only simulated thing is whether each answer was right.
    """
    p = BKT_L0
    strong = 0
    knows = False
    for _ in range(sessions):
        for _ in range(items):
            correct = answers_correctly(knows, channel, rng)
            evidence = Evidence(node_id="n1", channel=channel, correct=correct)
            p = bkt.update(p, channel, correct, weight=evidence_weight(evidence))
            if correct and CHANNELS[channel]["strong"]:
                strong += 1
            # Learning happens AFTER the opportunity, so an answer is always
            # evidence about the state the student was in when they gave it.
            if not knows and rng.random() < transfer:
                knows = True
    return p, bkt.is_mastered(p, strong), knows


def simulate(students: int, seed: int) -> dict:
    """The report (spec §21.4 step 2).

    Half the population learns at about BKT's assumed rate; half is stuck.
    Each student is then judged on what was TRUE of them at the end, not on
    which population they came from — a stuck student who happened to learn
    anyway is a student who knows it, and calling them mastered is correct.
    """
    rng = random.Random(seed)
    report: dict = {"students": students, "seed": seed, "channels": {}}

    for channel in ("mc", "mc_reasoned", "free_response"):
        said_mastered_but_did_not_know = 0
        did_not_know = 0
        said_mastered_and_knew = 0
        knew = 0
        errors: list[float] = []

        for n in range(students):
            transfer = LEARNER_T if n % 2 == 0 else STUCK_T
            p, mastered, really = run_student(transfer, channel, rng)
            if really:
                knew += 1
                said_mastered_and_knew += int(mastered)
            else:
                did_not_know += 1
                said_mastered_but_did_not_know += int(mastered)
            errors.append(abs(p - (1.0 if really else 0.0)))

        report["channels"][channel] = {
            # The number §21.4 names: of the students who did NOT learn it,
            # how many were told they had mastered it.
            "false_mastery": said_mastered_but_did_not_know / max(1, did_not_know),
            # Reported beside it, because a system that never says mastered
            # has a false rate of zero and is useless.
            "true_mastery": said_mastered_and_knew / max(1, knew),
            "mean_p_error": statistics.fmean(errors),
            "did_not_know": did_not_know,
            "knew": knew,
        }
    return report


def render(report: dict) -> str:
    lines = [
        f"quiz v2 learning simulation — {report['students']} students, "
        f"seed {report['seed']}",
        "",
        f"{'channel':<16}{'false mastery':>15}{'true mastery':>15}{'mean p error':>15}",
        "-" * 61,
    ]
    for channel, row in report["channels"].items():
        lines.append(
            f"{channel:<16}{row['false_mastery']:>14.2%}"
            f"{row['true_mastery']:>15.2%}{row['mean_p_error']:>15.3f}"
        )
    lines += [
        "",
        f"target: false mastery below {FALSE_MASTERY_TARGET:.0%} on every "
        "channel (§21.4 step 2)",
        "`mc` at 0%/0% is §8.4: multiple choice alone can never reach "
        "mastered, however high the belief climbs.",
    ]

    failures = [
        channel for channel, row in report["channels"].items()
        if row["false_mastery"] > FALSE_MASTERY_TARGET
    ]
    lines.append(
        "RESULT: pass" if not failures
        else f"RESULT: FAIL — over target on {', '.join(failures)}"
    )
    return "\n".join(lines)


def passes(report: dict) -> bool:
    return all(
        row["false_mastery"] <= FALSE_MASTERY_TARGET
        for row in report["channels"].values()
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--students", type=int, default=1000)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()

    report = simulate(args.students, args.seed)
    print(render(report))
    # Non-zero when the bar is missed, so a CI step or a release script can
    # use it as a gate rather than something a person has to read.
    return 0 if passes(report) else 1


if __name__ == "__main__":
    raise SystemExit(main())
