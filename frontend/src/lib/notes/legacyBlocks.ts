/**
 * Bring a saved document's blocks up to the current markup.
 *
 * Blocks are stored as the HTML they were inserted with, so notes saved before
 * the 2026-12-22 redesign still carry its predecessor's controls: an Edit/Done
 * gate that keeps the table uneditable, `+ Row` / `+ Column` buttons nothing
 * handles any more, and a `.blk-x` remove button with no styles. CSS cannot
 * fix an attribute or a dead action. Current markup passes through unchanged.
 */
import { REMOVE_HANDLE, TABLE_BAR } from "./blocks";
import { syncTableBarState } from "./tableKeys";

export function normalizeLegacyBlocks(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".blk-x").forEach(x => { x.outerHTML = REMOVE_HANDLE; });

  root.querySelectorAll<HTMLElement>('.blk[data-blk="table"]').forEach(blk => {
    blk.removeAttribute("data-edit");
    blk.querySelector("table")?.removeAttribute("contenteditable");
    blk.querySelector(".tbl-edit")?.remove();
    if (!blk.querySelector('.tbl-bar [data-act="rowabove"]')) {
      blk.querySelector(".tbl-bar")?.remove();
      blk.insertAdjacentHTML("beforeend", TABLE_BAR);
    }
    syncTableBarState(blk);
  });
}
