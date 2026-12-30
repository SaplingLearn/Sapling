# Notes: practice questions and worked examples as toggles

**Changed 2026-12-28 (owner: "remove the toggle thing, we dont need that as a
widget anymore"):** only the practice question can be inserted. The Toggle menu
item, its `> ` shortcut and the AI draft's toggles are gone. Toggles already in
notes still open, close and edit as described here.

Owner decision, 2026-12-27: both blocks become the plain toggle every common
notebook app has (Notion, Craft, Coda, Whimsical). A practice question has no
box for writing an attempt; flashcards and quizzes already cover self-testing.

## What was wrong

- Enter in a question or a title added a second question or title.
- The prompts ("Write a question to test yourself.") were real text to delete.
- A new question started closed, so there was no visible place for the answer.
- A divider, a Show Answer button and an indent set the blocks apart from the notes.

## One block, two names

`data-blk="toggle"` and `data-blk="qa"` share one markup: a remove handle, a
`.tg-head` (arrow and `.tg-title`) and a `.tg-body` of ordinary paragraphs,
lists and equations. They differ in two things only:

| | Toggle | Practice question |
|---|---|---|
| Empty prompts | Toggle / Empty toggle | Question / Answer |
| When notes are opened | as it was left | closed, if it has an answer |

A new one of either kind is open, with the caret in its title. The prompts are
drawn by the stylesheet from `data-empty`, so they are never in the notes.

## Keys

| Key | Where | What happens |
|---|---|---|
| `>` then space | an empty line | makes a toggle |
| Enter | title | opens it and goes to its first line; text after the caret goes too |
| Enter | start of a title with text | a new line above the toggle |
| Enter | empty title | back to plain text |
| Enter | empty last line inside | leaves the toggle |
| Backspace | start of the title | back to plain text, content kept |
| Backspace | start of the first line inside | caret to the end of the title |
| Backspace | start of the line after a toggle | caret into the toggle, never merging text into a closed one |
| Delete | end of a title, or of the line before a toggle | does not merge the two |
| Ctrl/Cmd+Enter | anywhere inside | opens or closes it |

Closing a toggle that holds the caret moves the caret to its title.

## Notes already saved

Blocks are stored as HTML, so older ones are rebuilt when the notes load
(`legacyBlocks.ts`). Extra question or title lines left by the Enter bug go to
the top of the content. The old prompt sentences become empty. No other text is
dropped. Generated notes ask for the new markup, and the server adds the arrow.

## Exports

A closed toggle exports in full. Markdown used to copy what was on screen, which
left out every hidden answer: it now writes the title in bold and then the content.
The web page and PDF show both, with no arrow.

## Where it lives

`frontend/src/lib/notes/toggles.ts` holds the behaviour as plain DOM functions
tested in jsdom. What only a browser does (splitting lines, painting) is checked
in the running app.
