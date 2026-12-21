import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ConsentView } from "./ClaudeConsent";

const noop = () => {};
const request = { client_name: "Claude", user_display_name: "Andres Lopez", redirect_host: "claude.ai" };

const meta = {
  title: "Claude/ConsentView",
  component: ConsentView,
  args: { state: { kind: "ready", request }, onAllow: noop, onCancel: noop, onNotYou: noop, onRetry: noop, onSignIn: noop },
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The one approval page Claude's sign-in opens (/connect/claude): who is signed in, what Claude can and can't do, one Allow and Cancel. Fine-grained control is in Settings, not here.",
      },
    },
  },
} satisfies Meta<typeof ConsentView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const Allowing: Story = { args: { deciding: "allow" } };
export const DecisionFailed: Story = { args: { decideError: "Too many tries. Wait a minute, then try again." } };
export const Loading: Story = { args: { state: { kind: "loading" } } };
export const SignedOut: Story = { args: { state: { kind: "signed_out" } } };
export const Expired: Story = { args: { state: { kind: "expired" } } };
export const LoadFailed: Story = { args: { state: { kind: "error", message: "Sapling is having trouble right now." } } };
