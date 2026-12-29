import React from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { openPdf, type PdfPages } from "@/lib/pdf/openPdf";
import { NOTES_CONCEPTS, notesPdf } from "@/lib/pdf/__fixtures__/makePdf";

import { ReadingScene } from "./ReadingScene";

interface DemoProps {
  concepts: string[];
  planted: string[];
  /** How long the server takes to name the concepts. */
  readingMs: number;
  /** False shows a file with no pages, as a Word document is. */
  pages: boolean;
  /** A PDF to read instead of the sample. */
  url?: string;
}

function Demo({ concepts, planted, readingMs, pages, url }: DemoProps) {
  const [pdf, setPdf] = React.useState<PdfPages | null>(null);
  const [found, setFound] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    let open: PdfPages | null = null;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const named = () => { timer = setTimeout(() => setFound(concepts), readingMs); };
    if (!pages) {
      named();
      return () => clearTimeout(timer);
    }
    void (async () => {
      const file = await openPdf(url ? await (await fetch(url)).arrayBuffer() : notesPdf());
      if (gone) { file.close(); return; }
      open = file;
      setPdf(file);
      named();
    })();
    return () => { gone = true; clearTimeout(timer); open?.close(); };
  }, [concepts, readingMs, pages, url]);
  return (
    <div className="flex w-240 max-w-[calc(100vw-3rem)] flex-col">
      <ReadingScene
        pdf={pdf}
        course={{ id: "c1", label: "CS 131", color: "var(--c-teal)" }}
        planted={planted}
        found={found}
        active={!found}
        testid="scene"
      />
    </div>
  );
}

const meta = {
  title: "Upload/ReadingScene",
  component: Demo,
  args: { concepts: NOTES_CONCEPTS, planted: [], readingMs: 6000, pages: true },
  // Drawn on a canvas: scripts/design-system/build.mjs has no markup to copy.
  tags: ["canvas-only"],
  parameters: {
    docs: {
      description: {
        component:
          "Shown while the server reads a file: an upload, or a document being read again. The file's pages turn, then each concept's words are marked and travel to the course's tree. Pass `pdf={null}` for a file with no pages to show, and the tree stands alone.",
      },
    },
  },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reading: Story = {};
/** Two concepts are already on the tree: their words go to the leaves they have. */
export const ReadAgain: Story = { args: { planted: ["Graph traversal", "Heaps", "Shortest paths"], readingMs: 1500 } };
export const NoPages: Story = { args: { pages: false, readingMs: 1500 } };
