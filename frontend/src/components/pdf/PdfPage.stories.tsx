import React from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { openPdf, type PageBox, type PdfPages } from "@/lib/pdf/openPdf";
import { notesPdf } from "@/lib/pdf/__fixtures__/makePdf";

import { PdfPage } from "./PdfPage";

function Page({ page, width, words }: { page: number; width: number; words?: string }) {
  const [pdf, setPdf] = React.useState<PdfPages | null>(null);
  const [boxes, setBoxes] = React.useState<PageBox[]>();
  React.useEffect(() => {
    let open: PdfPages | null = null;
    let gone = false;
    void openPdf(notesPdf()).then(async p => {
      if (gone) { p.close(); return; }
      open = p;
      setPdf(p);
      if (words) setBoxes((await p.find(words))?.boxes);
    });
    return () => { gone = true; open?.close(); };
  }, [words]);
  return pdf && (
    <PdfPage
      pdf={pdf} page={page} width={width} boxes={boxes}
      label={`Page ${page} of ${pdf.pageCount}`} className="rounded-sm border border-border shadow-md"
    />
  );
}

const meta = {
  title: "PDF/PdfPage",
  component: Page,
  // Drawn on a canvas: scripts/design-system/build.mjs has no markup to copy.
  tags: ["canvas-only"],
  parameters: {
    docs: {
      description: {
        component:
          "One page of a PDF the student can already see: the document page, the reading graphic. Pass `boxes` from `pdf.find()` to put a highlighter over words. Not for a list of thumbnails: those are images from the server.",
      },
    },
  },
} satisfies Meta<typeof Page>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = { args: { page: 1, width: 480 } };
export const Highlighted: Story = { args: { page: 3, width: 480, words: "Spanning trees" } };
