import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import {
  ClaudeNoteKeptLine,
  ClaudeNoteReviewBar,
  ClaudeNotesBanner,
  FromClaudeChip,
  NotesSourceToggle,
  type NoteSourceFilter,
} from "./NotesFromClaude";

const noop = () => {};

const meta = {
  title: "Claude/ClaudeNoteReviewBar",
  component: ClaudeNoteReviewBar,
  args: { savedWhen: "4m ago", onKeep: noop, onRemove: noop },
  decorators: [(Story) => <div className="w-165"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "Reviewing notes Claude saved in the notetaker: the bar on a note that waits for review (Keep, or Remove into the trash), the kept line, the list's banner and filter, and the From Claude chip on a row.",
      },
    },
  },
} satisfies Meta<typeof ClaudeNoteReviewBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WaitingForReview: Story = {};
export const Busy: Story = { args: { busy: true } };
export const Kept: Story = { render: () => <ClaudeNoteKeptLine when="4m ago" /> };
export const ListBanner: Story = { render: () => <ClaudeNotesBanner count={2} onKeepAll={noop} /> };
export const RowChip: Story = { render: () => <FromClaudeChip /> };
function ToggleDemo() {
  const [value, setValue] = React.useState<NoteSourceFilter>("all");
  return <NotesSourceToggle value={value} onChange={setValue} />;
}
export const SourceFilter: Story = { render: () => <ToggleDemo /> };
