/**
 * Stored notes, made safe to put on the page.
 *
 * A notes body is HTML from two places, neither of which is ours to trust: a
 * model that read an uploaded document, and whatever a client saved. It is
 * written into the editor as markup, so anything in it that can run would run
 * as the signed-in student.
 *
 * Everything the editor's own blocks are made of has to survive, because the
 * next autosave stores what is left: `sanitize.test.ts` round-trips each one.
 */
import DOMPurify from "dompurify";

/**
 * The nodes of a stored notes body, with anything that could run removed.
 * Throws rather than answering with nothing: an empty editor would be saved
 * over the notes, where a failed load leaves them alone.
 */
export function safeNotes(html: string): DocumentFragment {
  const nodes = DOMPurify.sanitize(html, {
    // What the blocks use that DOMPurify does not know to be harmless.
    ADD_ATTR: ["contenteditable", "spellcheck", "selected"],
    // Harmless to a script filter, but not things a note may bring with it: a
    // stylesheet reaches the whole app, and a form posts what is typed in it.
    FORBID_TAGS: ["style", "form", "textarea", "template"],
    // Off because it deletes any attribute holding `]>` or `-->`, which is
    // ordinary LaTeX in a `data-tex`. It guards markup that is parsed again
    // as XML; this is parsed once, as HTML, into the nodes the page is given.
    SAFE_FOR_XML: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!nodes) throw new Error("notes could not be made safe to show");
  return nodes;
}

/** The schemes an equation may link to: the same ones a note's links may. */
const LINK_SCHEMES = ["http", "https", "mailto"];

/**
 * KaTeX's `trust`, for the commands the editor draws equations with.
 *
 * `trust: true` allows all of KaTeX's HTML commands, and an equation is stored
 * text like the rest of the note: a `javascript:` link would run when clicked,
 * and an image would call out to any address on load.
 */
export function trustsTex(ctx: { command: string; protocol?: string }): boolean {
  if (ctx.command === "\\htmlData" || ctx.command === "\\htmlClass") return true;
  return (ctx.command === "\\href" || ctx.command === "\\url")
    && LINK_SCHEMES.includes(ctx.protocol ?? "");
}
