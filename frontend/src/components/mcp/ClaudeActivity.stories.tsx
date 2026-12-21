import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ClaudeActivity } from "./ClaudeConnectedCard";

const NOW = Date.parse("2026-12-12T18:00:00Z");

const meta = {
  title: "Claude/ClaudeActivity",
  component: ClaudeActivity,
  args: {
    nowMs: NOW,
    weekCounts: { notes: 3, files: 1, deadlines: 1, bug_reports: 1 },
    activity: [
      { kind: "note", title: "Dynamic programming recap", course_code: "CS 330", created_at: "2026-12-12T17:56:00Z", href: "/notetaker?note=dp" },
      { kind: "file", title: "Lecture 14 slides.pdf", course_code: "CS 330", created_at: "2026-12-12T17:00:00Z", href: "/library" },
      { kind: "deadline", title: "Problem set 6, due Tue, Dec 16", course_code: "CS 330", created_at: "2026-12-11T15:00:00Z", href: "/calendar" },
      { kind: "note", title: "Conditional probability examples", course_code: "CS 237", created_at: "2026-12-11T12:00:00Z", href: "/notetaker?note=cp" },
      { kind: "bug_report", title: "quiz will not start after an upload", course_code: "CS 237", created_at: "2026-12-10T12:00:00Z", href: null },
    ],
  },
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "What Claude did lately on the connected Claude card's page: one row per item it saved or reported, newest first, with this week's counts.",
      },
    },
  },
} satisfies Meta<typeof ClaudeActivity>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithActivity: Story = {};
export const Empty: Story = { args: { activity: [], weekCounts: { notes: 0, files: 0, deadlines: 0, bug_reports: 0 } } };
