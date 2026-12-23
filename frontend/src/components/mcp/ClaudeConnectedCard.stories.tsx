import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ClaudeConnectedBanner, ClaudeConnectedCard } from "./ClaudeConnectedCard";

const noop = () => {};
const NOW = Date.parse("2026-12-12T18:00:00Z");

const meta = {
  title: "Claude/ClaudeConnectedCard",
  component: ClaudeConnectedCard,
  args: {
    connection: {
      id: "conn1",
      client_name: "Claude",
      created_at: "2026-12-12T15:00:00Z",
      last_used_at: "2026-12-12T17:56:00Z",
      scopes: { notes: true, files: true, deadlines: true, bugs: true },
      course_ids: null,
    },
    coursesLabel: "All courses, including ones you add later",
    nowMs: NOW,
    onToggle: noop,
    onChooseCourses: noop,
    onDisconnect: noop,
    onToggleOpen: noop,
  },
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "Settings > Connected accounts once Claude is connected: the connection's summary and Disconnect, a switch per thing Claude may write, and which courses it may use. The switches save at once and roll back if the save fails.",
      },
    },
  },
} satisfies Meta<typeof ClaudeConnectedCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllOn: Story = {};
export const JustConnected: Story = {
  render: (args) => (
    <div className="flex flex-col gap-6">
      <ClaudeConnectedBanner />
      <ClaudeConnectedCard {...args} connection={{ ...args.connection, last_used_at: null }} />
    </div>
  ),
};
export const SomeOff: Story = {
  args: {
    connection: {
      id: "conn1",
      client_name: "Claude",
      created_at: "2026-12-01T15:00:00Z",
      last_used_at: "2026-12-11T09:00:00Z",
      scopes: { notes: true, files: false, deadlines: true, bugs: false },
      course_ids: ["c1", "c2"],
    },
    coursesLabel: "Only CS 330, CS 237",
  },
};
export const Collapsed: Story = { args: { open: false } };
