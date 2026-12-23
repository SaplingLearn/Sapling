import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { GoogleCalendarCard } from "./GoogleCalendarCard";

const noop = () => {};

const meta = {
  title: "Settings/GoogleCalendarCard",
  component: GoogleCalendarCard,
  args: { state: "not_connected", open: true, onToggleOpen: noop, onConnect: noop },
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "Google Calendar on Settings > Connected accounts, in the shared connection card: what it does and Connect, which starts the same consent flow as the Calendar page.",
      },
    },
  },
} satisfies Meta<typeof GoogleCalendarCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotConnected: Story = {};
export const Connected: Story = { args: { state: "connected" } };
export const Collapsed: Story = { args: { open: false } };
export const Checking: Story = { args: { state: "loading" } };
