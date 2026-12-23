import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { StatusDot } from "./StatusDot";

const meta = {
  title: "UI/StatusDot",
  component: StatusDot,
  args: { tone: "ok", children: "Connected" },
  argTypes: {
    tone: { control: "inline-radio", options: ["ok", "off", "attention"] },
    size: { control: "inline-radio", options: ["sm", "md"] },
  },
  parameters: {
    docs: {
      description: {
        component:
          "A state shown as a small colored dot and a word, for connected accounts and their links: green for connected or linked, gray for not connected, red for something that needs the student (sign in again, sync failed). The word carries the meaning; the dot is decorative.",
      },
    },
  },
} satisfies Meta<typeof StatusDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {};
export const NotConnected: Story = { args: { tone: "off", children: "Not connected" } };
export const NeedsAttention: Story = { args: { tone: "attention", children: "Sign in again" } };
export const SmallInAList: Story = { args: { size: "sm", children: "Linked" } };
