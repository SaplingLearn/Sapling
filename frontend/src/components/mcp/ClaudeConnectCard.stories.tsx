import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ClaudeConnectCard } from "./ClaudeConnectCard";
import { SAMPLE_SERVER_URL } from "./__fixtures__/claude";

const noop = () => {};

const meta = {
  title: "Claude/ClaudeConnectCard",
  component: ClaudeConnectCard,
  args: {
    serverUrl: SAMPLE_SERVER_URL,
    onConnect: noop,
    onCopy: noop,
    onToggleSteps: noop,
    onToggleOpen: noop,
  },
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "Settings > Connected accounts before Claude is connected: a header that collapses the card, then what connecting does, Connect, an example of a saved note, and the server URL for Claude Code or another MCP app. Hidden while the mcp_connect flag is off.",
      },
    },
  },
} satisfies Meta<typeof ClaudeConnectCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotConnected: Story = {};
export const StepsOpen: Story = { args: { showSteps: true, copyState: "copied" } };
export const CopyFailed: Story = { args: { copyState: "failed" } };
export const Collapsed: Story = { args: { open: false } };
