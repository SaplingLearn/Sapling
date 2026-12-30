// @vitest-environment jsdom
/** The first page on a card and a row: there when the server has one, gone when it fails. */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ documentThumbnailUrl: (id: string) => `/thumb/${id}` }));

import { DOC } from "./document/documentTestKit";
import { CardPage, FormatTile } from "./PagePreview";

const VIEW = { typeLabel: "Lecture Notes", fmt: "PDF", fmtColor: "#B4562C" } as React.ComponentProps<typeof FormatTile>["view"];

function load(img: HTMLElement, width: number, height: number) {
  Object.defineProperties(img, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  fireEvent.load(img);
}

describe("the first page in the Library", () => {
  it("asks for no picture unless the server has one", () => {
    render(<><FormatTile doc={{ ...DOC, has_preview: false }} view={VIEW} /><CardPage doc={{ ...DOC, has_preview: undefined }}>sheet</CardPage></>);
    expect(screen.queryByTestId("library-preview-d1")).toBeNull();
    expect(screen.getByText("PDF")).toBeInTheDocument();
    expect(screen.getByText("sheet")).toBeInTheDocument();
  });

  it("keeps the format readable on the row's page", () => {
    render(<FormatTile doc={DOC} view={VIEW} />);
    const img = screen.getByTestId("library-preview-d1");
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("data-phase", "waiting");
    load(img, 600, 800);
    expect(img).toHaveAttribute("data-phase", "shown");
    expect(screen.getByText("PDF")).toBeInTheDocument();
  });

  it("falls back to exactly the tile without one when the picture fails", () => {
    const { container: plain } = render(<FormatTile doc={{ ...DOC, has_preview: false }} view={VIEW} />);
    const { container } = render(<FormatTile doc={DOC} view={VIEW} />);
    fireEvent.error(screen.getByTestId("library-preview-d1"));
    expect(container.innerHTML).toBe(plain.innerHTML);
  });

  it("falls back to exactly the drawn sheet on a card, and shows a slide whole", () => {
    const { container: plain } = render(<CardPage doc={{ ...DOC, has_preview: false }}>sheet</CardPage>);
    const { container } = render(<CardPage doc={DOC}>sheet</CardPage>);
    load(screen.getByTestId("library-preview-d1"), 1600, 900);
    expect((container.firstElementChild as HTMLElement).style.aspectRatio).toContain("1.77");
    fireEvent.error(screen.getByTestId("library-preview-d1"));
    // An emptied style attribute is the same look.
    expect(container.innerHTML.replace(' style=""', "")).toBe(plain.innerHTML);
  });
});
