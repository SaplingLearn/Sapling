"""Computer Engineering seed pack: ENG EK 131 — Introduction to Engineering: Hands On."""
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
# ENG EK 131 — Introduction to Engineering: Hands On
# ---------------------------------------------------------------------------

EK131 = Course(
    code="ENG EK 131",
    name="Introduction to Engineering: Hands On",
    department="Engineering Core",
    credits=2,
    nickname="Hands On",
    color="#0EA5E9",
    concepts=[
        Concept(name="3D Visualization and CAD", mastery=0.96,
                description="Reading and producing solid models: sketch-then-extrude workflow, datum "
                            "planes, revolves and fillets, and exporting a watertight mesh for printing."),
        Concept(name="Breadboarding and Circuit Wiring", mastery=0.84,
                description="Laying a circuit out on a solderless breadboard: which holes are tied "
                            "together, the power rails, and translating a schematic into wired hardware."),
        Concept(name="Shop Safety and Hand Tools", mastery=0.8,
                description="Eye protection, securing work, and the correct use of the drill press, band "
                            "saw, files and calipers before any machine is switched on."),
        Concept(name="Prototyping and Fabrication", mastery=0.68,
                description="Turning a model into a physical part with the laser cutter and 3D printer, "
                            "and choosing stock, material and process for the job at hand."),
        Concept(name="Instrumentation and Measurement", mastery=0.6,
                description="Using a digital multimeter and calipers correctly: voltage in parallel, "
                            "current in series, zeroing an instrument, and recording units and precision."),
        Concept(name="Structural Design and Load Paths", mastery=0.5,
                description="Tracing how a load travels from where it is applied to where it is reacted, "
                            "and the stiffness difference between a triangulated frame and a square one."),
        Concept(name="Design Documentation", mastery=0.36,
                description="Keeping a dated engineering notebook: labelled sketches, dimensions, the "
                            "reason for each change, and test results another student could reproduce."),
        Concept(name="Tolerances and Fit", mastery=0.24,
                description="Nominal size versus tolerance band, clearance against interference (press) "
                            "fits, and allowing for the shrinkage a printed or cut part actually shows."),
        Concept(name="Team Design Process", mastery=0.14,
                description="Dividing a device into subsystems, agreeing on interfaces early, and running "
                            "a design review that produces decisions rather than status updates."),
        Concept(name="Subsystem Integration", mastery=0.05,
                description="Assembling independently built substructures into one functional device, "
                            "where mismatched interfaces and stacked tolerances surface for the first "
                            "time."),
    ],
    edges=[
        Edge(source="3D Visualization and CAD", target="Prototyping and Fabrication",
             relationship="prerequisite", strength=0.85),
        Edge(source="Shop Safety and Hand Tools", target="Prototyping and Fabrication",
             relationship="prerequisite", strength=0.9),
        Edge(source="Breadboarding and Circuit Wiring", target="Instrumentation and Measurement",
             relationship="prerequisite", strength=0.8),
        Edge(source="3D Visualization and CAD", target="Tolerances and Fit",
             relationship="prerequisite", strength=0.7),
        Edge(source="Prototyping and Fabrication", target="Subsystem Integration",
             relationship="prerequisite", strength=0.8),
        Edge(source="Structural Design and Load Paths", target="Subsystem Integration",
             relationship="builds_on", strength=0.75),
        Edge(source="Tolerances and Fit", target="Subsystem Integration",
             relationship="prerequisite", strength=0.65),
        Edge(source="Design Documentation", target="Team Design Process",
             relationship="related", strength=0.6),
    ],
    mastery_events=[
        MasteryEvent(concept="3D Visualization and CAD", delta=0.1, reason="CAD check-off passed first try"),
        MasteryEvent(concept="Instrumentation and Measurement", delta=0.08,
                     reason="Multimeter lab written up cleanly"),
        MasteryEvent(concept="Tolerances and Fit", delta=-0.07, reason="Press-fit hole printed undersized"),
    ],
    categories=[
        Category(name="Studio Check-offs", weight=0.4),
        Category(name="Design Notebook", weight=0.2),
        Category(name="Final Device", weight=0.4),
    ],
    assignments=[
        Assignment(title="Check-off 1: CAD Model of the Base Plate", category="Studio Check-offs",
                   type="project", due_in_days=-47, points_possible=20, points_earned=20),
        Assignment(title="Check-off 2: Wire and Test an LED Driver Circuit", category="Studio Check-offs",
                   type="project", due_in_days=-33, points_possible=20, points_earned=19),
        Assignment(title="Notebook Review 1", category="Design Notebook", type="homework",
                   due_in_days=-26, points_possible=15, points_earned=11),
        Assignment(title="Midterm Design Review", category="Studio Check-offs", type="exam",
                   due_in_days=-12, points_possible=50, points_earned=44, is_midterm=True),
        Assignment(title="Check-off 3: 3D-Printed Bracket with a Press Fit", category="Studio Check-offs",
                   type="project", due_in_days=9, points_possible=20),
        Assignment(title="Notebook Review 2", category="Design Notebook", type="homework",
                   due_in_days=23, points_possible=15),
        Assignment(title="Final Device: Integration and Demo", category="Final Device", type="project",
                   due_in_days=37, points_possible=100),
    ],
    notes=[
        Note(
            title="Breadboard rails, and why my LED circuit didn't light",
            tags=["breadboard", "circuits", "checkoff2"],
            concepts=["Breadboarding and Circuit Wiring", "Instrumentation and Measurement"],
            body=(
                "Lost twenty minutes of studio on a circuit that was wired exactly right except for one "
                "thing. Writing down the layout so I stop guessing.\n\n"
                "## What is connected to what\n"
                "- The long strips along the top and bottom edges are the POWER RAILS. Each rail is one "
                "continuous node running the length of the board.\n"
                "- In the middle, groups of five holes on the same side of the center channel are tied "
                "together. The channel itself breaks the connection, which is the whole point — a DIP "
                "chip straddles it so each pin lands on its own node.\n"
                "- Nothing crosses the channel on its own. If you want it crossed, you wire it.\n\n"
                "## My actual bug\n"
                "The rails on this board are SPLIT in the middle — there is a tiny break in the red and "
                "blue lines halfway along. I had the supply on the left half and the LED on the right "
                "half, so the right half of the rail was floating. The fix is a jumper bridging the two "
                "halves, which is why every finished board in the room had those two short wires.\n\n"
                "## Sizing the series resistor\n"
                "An LED needs a resistor or it draws current until it dies.\n"
                "```\n"
                "R = (V_supply - V_forward) / I_target\n"
                "R = (5 V - 2 V) / 0.020 A = 150 ohms\n"
                "```\n"
                "Red LEDs drop about 2 V; blue and white are closer to 3 V, so the same 150 ohms gives a "
                "dimmer result there. Nearest standard value above the computed one is the safe pick.\n\n"
                "## Multimeter, from the TA\n"
                "Voltage is measured ACROSS a component, so the meter goes in parallel. Current goes "
                "THROUGH it, so the meter goes in series and the circuit has to be broken to insert it. "
                "Leaving the leads in the current jacks and then probing a voltage is how you blow the "
                "meter's fuse — the jacks are a near short."
            ),
        ),
        Note(
            title="Press fits, clearance, and printer shrinkage",
            tags=["tolerances", "3d printing", "checkoff3"],
            concepts=["Tolerances and Fit", "Prototyping and Fabrication"],
            body=(
                "Check-off 3 printed fine and then would not go together. The CAD was right; my "
                "understanding of what the printer would do with it was wrong.\n\n"
                "## Two kinds of fit\n"
                "- **Clearance fit** — hole bigger than shaft, parts slide. Use for anything that moves "
                "or that has to be assembled by hand.\n"
                "- **Interference (press) fit** — shaft slightly BIGGER than the hole, held by friction. "
                "Use for a bearing or a dowel pin that must not move.\n\n"
                "The mistake was modelling a 6.00 mm hole for a 6.00 mm rod and expecting it to slide. "
                "Same number means no fit at all.\n\n"
                "## What the printer actually does\n"
                "Holes come out UNDERSIZED on this printer, by roughly 0.2 mm on diameter. Two reasons "
                "the TA gave: the plastic shrinks as it cools, and the nozzle cuts the corner slightly on "
                "a concave curve, so the inside of a hole creeps inward.\n\n"
                "Working numbers from the test coupon I printed:\n"
                "```\n"
                "modelled 6.0 mm  ->  measured 5.79 mm\n"
                "modelled 6.2 mm  ->  measured 6.02 mm   slides, slight friction\n"
                "modelled 6.4 mm  ->  measured 6.21 mm   free sliding fit\n"
                "```\n"
                "So: for a sliding fit on a 6 mm rod, model 6.3-6.4 mm. For a press fit, model about "
                "6.1 mm and expect to need the arbor press.\n\n"
                "## Reading a tolerance\n"
                "`10.0 +/- 0.1 mm` means anything from 9.9 to 10.1 mm is an acceptable part. The notebook "
                "should record the measured value, not the modelled one — that is the half I keep losing "
                "notebook points on."
            ),
        ),
    ],
    documents=[
        Document(
            file_name="ek131-syllabus.pdf",
            category="syllabus",
            summary="Syllabus for ENG EK 131 Introduction to Engineering: Hands On — a two-credit studio "
                    "of weekly check-offs, an engineering notebook, and a team-built final device.",
            concept_notes=[
                ConceptNote(name="Shop Safety and Hand Tools",
                            description="Week 1 and a prerequisite for every later studio."),
                ConceptNote(name="3D Visualization and CAD", description="Weeks 2-3, before any printing."),
                ConceptNote(name="Breadboarding and Circuit Wiring",
                            description="Weeks 5-6, the electrical half of the course."),
                ConceptNote(name="Subsystem Integration",
                            description="Weeks 12-14, where the team substructures become one device."),
            ],
            extracted_text=(
                "ENG EK 131 Introduction to Engineering: Hands On\n"
                "Boston University College of Engineering — 2 units\n"
                "Section A1, EPC 102, Mondays 10:10-11:55.\n\n"
                "Course Description: This course introduces freshmen to a set of design-oriented "
                "engineering skills through a hands-on experience using engineering tools (software and "
                "hardware) for design and prototyping. Students will be exposed to a number of mechanical "
                "and electrical engineering tools applicable to 3D visualization, building structures, "
                "designing and wiring circuits, prototyping and instrumentation. Students will work "
                "individually and in teams to build substructures that can be integrated into a "
                "functional device (final product).\n\n"
                "Format: this is a studio course. There is no lecture and no written final exam. Each "
                "session is spent at the bench, and credit for a skill is earned by demonstrating it to a "
                "staff member at a check-off.\n\n"
                "Grading\n"
                "  Studio check-offs       40%\n"
                "  Engineering notebook    20%\n"
                "  Final device and demo   40%\n\n"
                "Safety: closed-toe shoes and eye protection are required in the shop at all times. A "
                "student who has not completed the week 1 safety check-off may not operate any machine.\n\n"
                "Notebook policy: entries are dated, written in ink, and made as the work happens rather "
                "than afterwards. A good entry lets another student repeat what you did and get the same "
                "result. Measured values are recorded alongside the intended ones.\n\n"
                "Schedule\n"
                "  1      Shop safety, hand tools, calipers; safety check-off\n"
                "  2-3    Solid modelling: sketch, extrude, revolve, fillet; exporting for print\n"
                "  4      Laser cutter and 3D printer workflow; CHECK-OFF 1\n"
                "  5-6    Schematics, breadboards, resistors and LEDs; CHECK-OFF 2\n"
                "  7      Multimeters and measurement practice; notebook review\n"
                "  8      MIDTERM DESIGN REVIEW: subsystem proposal and interface drawing\n"
                "  9-10   Structures, load paths and triangulation\n"
                "  11     Tolerances, clearance and press fits; CHECK-OFF 3\n"
                "  12-14  Team integration of substructures; final device demo\n"
            ),
        ),
        Document(
            file_name="ek131-studio5-circuit-handout.pdf",
            category="lecture_notes",
            summary="Studio handout for the breadboard session: board topology, reading a schematic, "
                    "sizing an LED series resistor, and safe multimeter technique.",
            concept_notes=[
                ConceptNote(name="Breadboarding and Circuit Wiring",
                            description="Board topology and schematic-to-hardware translation."),
                ConceptNote(name="Instrumentation and Measurement",
                            description="Meter in parallel for volts, in series for amps."),
            ],
            extracted_text=(
                "EK 131 Studio 5: Circuits on a Solderless Breadboard\n\n"
                "Board topology. The two long strips at each edge are power rails, each a single "
                "electrical node. On many boards, including the ones in EPC 102, each rail is split at "
                "the midpoint: check for the break in the printed line and bridge it with a jumper if "
                "you need the whole length. In the field of the board, groups of five holes on the same "
                "side of the center channel are connected together. The channel breaks the connection so "
                "that a dual-in-line package can straddle it with each pin on its own node.\n\n"
                "From schematic to board. A schematic shows connectivity, not position. Two points joined "
                "by a line in the schematic must end up on the same node of the board; where you place "
                "them is up to you. Build the power connections first, then work left to right through "
                "the signal path.\n\n"
                "Sizing a series resistor. An LED is a diode: above its forward voltage, current rises "
                "very steeply, so it must never be connected directly across a supply. Choose the "
                "resistor from the voltage left over after the LED's drop:\n"
                "  R = (V_supply - V_forward) / I_target\n"
                "For a red LED on 5 V at 20 mA: R = (5 - 2)/0.020 = 150 ohms. Round up to the nearest "
                "standard value. Typical forward drops: red about 2.0 V, green about 2.2 V, blue and "
                "white about 3.0 V.\n\n"
                "Resistor color code. The first two bands are digits, the third is the number of zeros. "
                "Brown-black-red is 1, 0, then two zeros: 1000 ohms, or 1 k. The fourth band is "
                "tolerance: gold is 5 percent.\n\n"
                "Multimeter technique. Voltage is a difference between two points, so the meter goes in "
                "PARALLEL, across the component. Current flows through, so the meter goes in SERIES and "
                "you must break the circuit to insert it. The current jacks are close to a short circuit: "
                "probing a voltage with the leads still in them blows the meter's fuse. Return the leads "
                "to the voltage jacks as soon as a current measurement is finished.\n"
            ),
        ),
    ],
    flashcards=[
        Flashcard(concept="Breadboarding and Circuit Wiring", front="On a solderless breadboard, which holes are connected?",
                  back="Groups of five holes on the same side of the center channel share a node; the "
                       "edge rails are each one long node. Nothing crosses the channel unless you wire it."),
        Flashcard(concept="Breadboarding and Circuit Wiring", front="Series resistor for an LED",
                  back="R = (V_supply - V_forward) / I_target. Red LED on 5 V at 20 mA: "
                       "(5 - 2)/0.020 = 150 ohms."),
        Flashcard(concept="Instrumentation and Measurement", front="Measuring voltage vs current with a multimeter",
                  back="Voltage: meter in PARALLEL, across the component. Current: meter in SERIES, "
                       "circuit broken to insert it."),
        Flashcard(concept="Breadboarding and Circuit Wiring", front="Resistor bands brown-black-red",
                  back="1, 0, then two zeros = 1000 ohms (1 k). First two bands are digits, the third is "
                       "the multiplier."),
        Flashcard(concept="Tolerances and Fit", front="Clearance fit vs interference (press) fit",
                  back="Clearance: hole larger than shaft, parts slide. Interference: shaft slightly "
                       "larger than the hole, held by friction."),
        Flashcard(concept="Prototyping and Fabrication", front="Why do printed holes come out undersized?",
                  back="The plastic shrinks as it cools and the nozzle cuts inside corners, so model a "
                       "hole roughly 0.2-0.4 mm oversize for a sliding fit."),
        Flashcard(concept="Tolerances and Fit", front="What does 10.0 +/- 0.1 mm mean?",
                  back="Any part measuring between 9.9 and 10.1 mm is acceptable. 10.0 is the nominal "
                       "size; 0.1 is the tolerance band."),
        Flashcard(concept="Structural Design and Load Paths", front="Why triangulate a frame?",
                  back="A triangle cannot change shape without changing a member's length, so a "
                       "triangulated frame carries load axially instead of bending at the joints."),
        Flashcard(concept="Structural Design and Load Paths", front="What is a load path?",
                  back="The route a force takes from where it is applied to where it is reacted. Every "
                       "member on that route carries load; members off it are carrying nothing."),
    ],
    card_sets=[
        CardSet(name="Press-fit check-off prep", concepts=["Tolerances and Fit", "Prototyping and Fabrication", "Structural Design and Load Paths", "Instrumentation and Measurement", "Breadboarding and Circuit Wiring"],
                exam="Check-off 3: 3D-Printed Bracket with a Press Fit", days_ago=2),
    ],
    units=[
        Unit(name="Design and making", concepts=["3D Visualization and CAD", "Shop Safety and Hand Tools", "Prototyping and Fabrication", "Tolerances and Fit"]),
        Unit(name="Circuits and measurement", concepts=["Breadboarding and Circuit Wiring", "Instrumentation and Measurement"]),
        Unit(name="Systems and teams", concepts=["Structural Design and Load Paths", "Subsystem Integration", "Team Design Process", "Design Documentation"]),
    ],
    study_guide=StudyGuide(
        goal="review", depth="deep",
        overview=(
            "The Midterm Design Review is not a written exam — it is a fifteen-minute bench presentation "
            "of your subsystem to the staff. You bring the CAD model, a dimensioned interface drawing, a "
            "working breadboard demonstration of its electrical half, and the notebook pages that show "
            "how you got there. Points come off for interfaces that are not dimensioned and for notebook "
            "entries written after the fact."
        ),
        topics=[
            StudyGuideTopic(
                name="The CAD model and its interfaces",
                importance="The heaviest single item. Every face where your subsystem meets someone "
                           "else's must carry a dimension and a tolerance, not just a shape.",
                concepts=["3D Visualization and CAD", "Tolerances and Fit"],
            ),
            StudyGuideTopic(
                name="Live circuit demonstration",
                importance="You wire it at the bench while they watch. Know your board's rail splits and "
                           "be able to justify the series resistor value out loud.",
                concepts=["Breadboarding and Circuit Wiring", "Instrumentation and Measurement"],
            ),
            StudyGuideTopic(
                name="Load path of the structure",
                importance="Expect to be asked where the force goes. Trace it from the applied load to "
                           "the mounting points, naming the members that carry it.",
                concepts=["Structural Design and Load Paths"],
            ),
            StudyGuideTopic(
                name="Notebook evidence",
                importance="Dated entries, measured values beside intended ones, and a written reason for "
                           "each design change. This is where the easy points were lost last review.",
                concepts=["Design Documentation", "Team Design Process"],
            ),
        ],
    ),
    quizzes=[
        QuizAttempt(
            concept="Breadboarding and Circuit Wiring", difficulty="easy", days_ago=19,
            questions=[
                QuizQuestion(
                    question="On a standard solderless breadboard, which holes are electrically connected "
                             "to each other?",
                    options=["Groups of five holes on the same side of the center channel",
                             "All holes in a line straight across the center channel",
                             "Every hole in the same row across the entire board",
                             "Only the two outer power rails"],
                    correct_answer="Groups of five holes on the same side of the center channel",
                    explanation="The center channel breaks the connection so a DIP package can straddle "
                                "it with every pin on its own node; the five-hole groups either side are "
                                "the terminal strips.",
                ),
                QuizQuestion(
                    question="A red LED with a 2 V forward drop is run from a 5 V supply at 20 mA. What "
                             "series resistor is required?",
                    options=["150 ohms", "250 ohms", "100 ohms", "350 ohms"],
                    correct_answer="150 ohms",
                    explanation="The resistor drops the leftover voltage: (5 - 2) V / 0.020 A = 150 ohms.",
                ),
                QuizQuestion(
                    question="A resistor is banded brown, black, red. What is its nominal resistance?",
                    options=["1 kilohm", "10 kilohms", "100 ohms", "12 ohms"],
                    correct_answer="1 kilohm",
                    explanation="Brown is 1 and black is 0, giving 10; red as the multiplier adds two "
                                "zeros, so 1000 ohms.",
                ),
                QuizQuestion(
                    question="To measure the current flowing through a component, how must the multimeter "
                             "be connected?",
                    options=["In series with the component, breaking the circuit to insert it",
                             "In parallel with the component",
                             "Across the power supply terminals",
                             "Between ground and the component's case"],
                    correct_answer="In series with the component, breaking the circuit to insert it",
                    explanation="Current must flow through the meter to be measured. Voltage, being a "
                                "difference between two points, is the one measured in parallel.",
                ),
            ],
            correct=[0, 1, 2, 3],
        ),
        QuizAttempt(
            concept="Tolerances and Fit", difficulty="medium", days_ago=4, state="abandoned",
            questions=[
                QuizQuestion(
                    question="In an interference (press) fit, how do the shaft and hole compare?",
                    options=["The shaft is slightly larger than the hole",
                             "The shaft is slightly smaller than the hole",
                             "They are exactly the same size",
                             "Either, because adhesive does the holding"],
                    correct_answer="The shaft is slightly larger than the hole",
                    explanation="The oversize is what creates the friction that holds the parts; the "
                                "assembly needs a press or a thermal trick to go together.",
                ),
                QuizQuestion(
                    question="Why do holes printed on an FDM 3D printer usually measure undersized?",
                    options=["The plastic shrinks as it cools and the nozzle cuts inside corners",
                             "The slicer deliberately adds a safety margin to every hole",
                             "Infill material expands into the opening",
                             "The build plate is not level"],
                    correct_answer="The plastic shrinks as it cools and the nozzle cuts inside corners",
                    explanation="Both effects pull material inward on a concave curve, so a modelled "
                                "hole comes out a few tenths of a millimetre small.",
                ),
                QuizQuestion(
                    question="A printed bracket must slide freely over a 6.0 mm rod. Which modelled hole "
                             "diameter is the best starting point?",
                    options=["6.3 mm", "6.0 mm", "5.8 mm", "7.5 mm"],
                    correct_answer="6.3 mm",
                    explanation="Allowing roughly 0.2-0.3 mm for shrinkage lands near 6.0 mm actual, "
                                "which slides. Modelling 6.0 mm prints tight and 5.8 mm will not go on.",
                ),
                QuizQuestion(
                    question="A drawing calls out 10.0 +/- 0.1 mm. Which parts are acceptable?",
                    options=["Any measuring between 9.9 and 10.1 mm",
                             "Only those measuring exactly 10.0 mm",
                             "Any measuring between 10.0 and 10.1 mm",
                             "Any measuring between 9.0 and 11.0 mm"],
                    correct_answer="Any measuring between 9.9 and 10.1 mm",
                    explanation="The tolerance is a symmetric band about the nominal size, so it runs one "
                                "tenth of a millimetre either side of 10.0.",
                ),
            ],
            correct=[0, 3],
        ),
    ],
    session=TutorSession(
        days_ago=1, ended=True,
        name="Where does the load actually go?",
        topic="Structural Design and Load Paths",
        mode="socratic",
        summary_bullets=[
            "Traced the load from the demo mass through the arm to the two base mounting points.",
            "Found the square bay that was bending at the joints, and triangulated it with one member.",
            "Noticed that two members were on no load path at all and could be deleted.",
        ],
        messages=[
            ChatMessage(role="user", content=(
                "My team's frame holds the 2 kg demo mass but it sags a lot and wobbles. We were going to "
                "just print everything thicker. Is that the right fix?"
            )),
            ChatMessage(role="assistant", content=(
                "Maybe, but thicker everywhere is expensive in print time and mass, and it treats every "
                "member as equally guilty. Before changing anything: start at the mass and tell me which "
                "members the force passes through on its way to the base mounting points."
            )),
            ChatMessage(role="user", content=(
                "It hangs off the end of the arm, so the arm, then the vertical post, then into the base "
                "plate at the two bolts. The two diagonal pieces at the back aren't really in the way of "
                "that."
            )),
            ChatMessage(role="assistant", content=(
                "Then those two diagonals are carrying nothing, and thickening them buys you nothing. "
                "Now look at the arm-to-post joint. Is that corner part of a triangle, or part of a "
                "four-sided bay?"
            )),
            ChatMessage(role="user", content=(
                "It's a square bay. Four members, four corners. So it can collapse into a parallelogram — "
                "that's probably the wobble."
            )),
            ChatMessage(role="assistant", content=(
                "That is exactly the wobble. A four-bar shape changes form with no member changing "
                "length, so all the resistance has to come from the stiffness of the joints themselves, "
                "which on printed parts is very little. What single part would stop the shape changing?"
            )),
            ChatMessage(role="user", content=(
                "A diagonal across that bay — then it would have to stretch or compress for the shape to "
                "move. So one brace in the right place instead of thickening six members."
            )),
            ChatMessage(role="assistant", content=(
                "Right, and now the load path runs axially through that brace instead of bending the "
                "joints, which is the stiffest thing a slender member can do. For the review, bring the "
                "before-and-after sag measurement — a number from the calipers will make the argument for "
                "you faster than the drawing will."
            )),
        ],
    ),
)
