"""What one loop turn CARRIES: the Library files and the screenshots a student
attached to the message, and what each costs the run.

Split out of `services/loop/turn.py` because that file is at its line ceiling
(`code_size_baseline.json`, docs/design/domain-modules.md) and this is a whole
concern rather than scattered lines. The two halves are deliberately symmetric
— read on `__init__` as the student's OWN rows or 404, turned into prompt
blocks when the turn is planned, named on the stored message afterwards — and
reading them side by side is what makes the one real difference obvious:

* a FILE contributes text, which the history keeps, so later turns still see it;
* an IMAGE contributes a content block to the ONE turn that carries it, and
  every turn after reads the image's text record instead
  (`services/tutor_screenshots.py`), because the loop rebuilds its history
  from stored text and pixels are not text.

That is also why only the images touch the run's token ceiling: they are
resent on every request of their turn, at the full input rate.
"""
from __future__ import annotations

from collections.abc import Sequence

from services.tutor_activity import TurnActivity, attached_row, screenshots_row
from services.tutor_attachments import (
    AttachedDocument,
    attached_documents,
    attachment_context,
)
from services.tutor_screenshots import (
    Screenshot,
    attached_screenshots,
    mark_used,
    screenshot_parts,
)


class TurnCarries:
    """What a loop turn carries, as a mixin.

    CLASS-level defaults, the same way `_LoopTurn.attached` is and for its
    reason: `_LoopOpener` overrides `__init__` and never calls the one that
    would set these, but it does run `_plan`, which asks every turn for them.
    Without defaults here an opener raised AttributeError inside `attach` and
    the route answered 502 on every model-opener path — quiz-ask, guide-ask,
    just-ask, the degraded-mode opener and the two-worker handoff. An opener
    carries no screenshots by construction: it is a session's first turn,
    before any composer existed to attach one.

    Tuples, not lists: a mutable class-level default is one object shared by
    every instance that never rebinds it. These are only ever assigned, so a
    list would be safe today and a trap later.
    """

    # What the HOST turn supplies (`services/loop/turn.py::_LoopTurn`).
    # Bare annotations: they declare the contract this mixin leans on without
    # creating an attribute, so a type checker sees it and nothing shadows the
    # host's own value at runtime.
    user_id: str
    assembled: str
    activity: TurnActivity

    #: The Library files this turn carries, each the student's own.
    attached: tuple[AttachedDocument, ...] = ()
    #: The screenshots this turn carries, each the student's own live row.
    shots: tuple[Screenshot, ...] = ()
    #: Their content blocks, set when the turn is planned.
    image_parts: Sequence = ()
    #: What `image_parts` costs on EVERY request of the run (0 with none).
    image_tokens: int = 0

    def load_carried(self, body) -> None:
        """Read what the message named as the student's OWN rows, or 404.

        Both halves, together, because they arrive together and fail the same
        way: an id that is not the student's refuses the turn before anything
        runs. A body with neither field — an action, an answer — carries none.
        """
        self.attached = tuple(
            attached_documents(body.user_id, getattr(body, "document_ids", None))
        )
        self.shots = tuple(
            attached_screenshots(body.user_id, getattr(body, "image_ids", None))
        )
        self.image_parts = []
        self.image_tokens = 0

    @property
    def prompt(self):
        """What this turn sends as its user prompt.

        The assembled text on its own, or — when the student attached
        screenshots — a sequence with the image blocks FIRST and the text
        last, which is the shape an image is sent in and the order it is read
        best in. `assembled` stays the text alone: it is what the evals, the
        continuation and the function-mode seam inspect.

        `assembled` is the host turn's, not this mixin's: the images are what
        this owns, the text is what it rides in front of.
        """
        return [*self.image_parts, self.assembled] if self.image_parts else self.assembled

    def attach_carried(self, message: str, extra_blocks: list[str]) -> None:
        """Put what this turn carries into the prompt, and onto the trail.

        The files contribute a text block. The images contribute content
        blocks (`image_parts`, which `prompt` puts BEFORE the text) plus the
        trusted framing above them — the framing is text, the pictures are
        attached to the prompt rather than written into it.

        `image_tokens` goes to `_prepare_loop_run`, which raises the run's
        token ceiling by it: those blocks are resent on every request of the
        turn, so without the room four of them would exhaust a budget sized
        for text (`agents.loop_limits_for_images`). The files need no such
        room — their text is counted once, like any other block.
        """
        files = attachment_context(self.user_id, self.attached, message)
        if files.block:
            extra_blocks.append(files.block)  # the student's attached files, as data
        shots = screenshot_parts(self.shots)
        self.image_parts, self.image_tokens = shots.parts, shots.tokens
        if shots.block:
            extra_blocks.append(shots.block)
        self.activity.add(attached_row(files.items))
        self.activity.add(screenshots_row(shots.items))

    def mark_carried_sent(self) -> list[str] | None:
        """Stamp the screenshots this turn sent and return their ids for the
        stored message (`messages.image_ids`), or None when it carried none."""
        ids = [s.id for s in self.shots]
        mark_used(ids)
        return ids or None
