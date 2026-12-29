"""Computer Engineering seed pack.

Five real BU courses, read off the catalog in November 2026: the four-credit
technical core (CAS MA 225, CAS CH 131, QST SI 480) stacked with the two
two-credit courses a BU CompE actually carries alongside them (ENG EK 131,
COM CO 540). That five-course shape is why ``MajorPack.courses`` allows five.

Student profile: fluent with vectors, partial derivatives and a breadboard —
EK 131's hardware bench is where this student is happiest. Solid but slowing
in MA 225 once integration leaves Cartesian coordinates, genuinely struggling
with CH 131 thermodynamics and electrochemistry, strong on the partner-facing
half of the MiSIP practicum and weak on measuring its impact, and comfortable
with SI 480 business models while financial statements stay opaque.

Note on COM CO 540: the catalog body is only "Topics vary each semester", so
the content here follows the Fall 2026 A1 section topic, Media Innovation &
Social Impact Practicum (MiSIP).
"""
from __future__ import annotations

from services.account_seed.schema import MajorPack

from .ch131 import CH131
from .co540 import CO540
from .ek131 import EK131
from .ma225 import MA225
from .si480 import SI480

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="computer_engineering",
    label="Computer Engineering",
    blurb=(
        "A computer engineering sophomore carrying five courses, two of them two-credit: calculus, hands-on engineering, chemistry, a COM core and a venture course."
    ),
    year="Sophomore",
    courses=[MA225, EK131, CH131, CO540, SI480],
    total_xp=1420,
    streak_days=7,
)
