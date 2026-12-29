// @vitest-environment jsdom
/** What a click on a Library row does, in and out of the workspace. */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Document as Doc } from "@/lib/types";
import { useRowProps, type RowPropsInput } from "./useRowProps";

const DOC = {
  id: "d1", user_id: "u1", course_id: null, file_name: "Week 3.pdf", category: "slides",
  summary: "Volume.", concept_notes: null, created_at: "2026-12-01T00:00:00Z",
  processed_at: null, has_notes: true,
} as Doc;

function row(over: Partial<RowPropsInput> = {}, doc: Doc = DOC, edit: unknown = null) {
  const calls = { openDoc: vi.fn(), openNotes: vi.fn(), setSelected: vi.fn(), setLoc: vi.fn() };
  const ui = {
    checked: {}, leaving: [], selected: null, selectedFolder: null, dragIds: { current: [] },
    edit, setSelected: calls.setSelected, setSelectedFolder: vi.fn(), closeAllMenus: vi.fn(),
    setLoc: calls.setLoc,
  };
  const { result } = renderHook(() => useRowProps({
    ui, act: {}, documents: [doc], folders: [{ id: "f1", name: "Unit 1" }],
    courseById: new Map(), checkedIds: [], q: "", showCourse: true, isTrash: false,
    sectionRef: { current: null }, workspace: true, ...calls, ...over,
  } as unknown as RowPropsInput));
  return { calls, props: result.current.rowProps(doc, 0), folder: result.current.folderProps("f1", 0) };
}

const click = { stopPropagation: vi.fn() } as never;

describe("a Library row in the workspace", () => {
  it("opens on one click, and does not open a second time on a double click", () => {
    const { calls, props } = row();
    props.onSelect();
    expect(calls.openDoc).toHaveBeenCalledWith(DOC);
    expect(props.onDoubleClick).toBeUndefined();
  });

  it("goes to the notes from the notes mark, which only a file with notes has", () => {
    const { calls, props } = row();
    props.onNotes!(click);
    expect(calls.openNotes).toHaveBeenCalledWith(DOC);
    expect(row({}, { ...DOC, has_notes: false }).props.onNotes).toBeUndefined();
    // A page made in Sapling is its notes: a mark would say nothing.
    expect(row({}, { ...DOC, summary: null }).props.onNotes).toBeUndefined();
  });

  it("opens a folder on one click too", () => {
    const { calls, folder } = row();
    folder.onSelect();
    expect(calls.setLoc).toHaveBeenCalledWith("f:f1");
  });

  it("only selects in the Trash, and while its name is being typed", () => {
    const trash = row({ isTrash: true });
    trash.props.onSelect();
    expect(trash.calls.openDoc).not.toHaveBeenCalled();
    const naming = row({}, DOC, { kind: "doc", id: "d1", draft: "Week" });
    naming.props.onSelect();
    expect(naming.calls.openDoc).not.toHaveBeenCalled();
  });
});

it("outside the workspace, one click selects and a double click opens", () => {
  const { calls, props } = row({ workspace: false });
  props.onSelect();
  expect(calls.setSelected).toHaveBeenCalledWith("d1");
  expect(calls.openDoc).not.toHaveBeenCalled();
  props.onDoubleClick!();
  expect(calls.openDoc).toHaveBeenCalledWith(DOC);
  expect(props.onNotes).toBeUndefined();
});
