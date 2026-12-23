import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { GradescopeCard } from "./GradescopeCard";

const noop = () => {};
const CONNECTED = {
  has_credentials: true, auth_mode: "cookies" as const, last_synced_at: "2026-12-12T16:00:00Z",
  state: "connected" as const, connected: true, needs_reauth: false, last_sync_error: null,
};

const meta = {
  title: "Settings/GradescopeCard",
  component: GradescopeCard,
  args: {
    loading: false,
    status: CONNECTED,
    linked: [
      { id: "c1", label: "CS 330 · Introduction to algorithms", color: "var(--c-sky)", linked: true },
      { id: "c2", label: "CS 237 · Probability in computing", color: "var(--sap-400)", linked: true },
      { id: "c3", label: "EC 101 · Microeconomics", color: "var(--ink-400)", linked: false },
    ],
    syncing: false,
    syncSummary: "",
    syncedAgo: "2 hr ago",
    open: true,
    onToggleOpen: noop,
    onConnect: noop,
    onReconnect: noop,
    onDisconnect: noop,
    onSync: noop,
  },
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "Gradescope on Settings > Connected accounts, in the shared connection card: its state in the header, what it does, the linked courses, and Sync now, Reconnect and Disconnect.",
      },
    },
  },
} satisfies Meta<typeof GradescopeCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {};
export const Synced: Story = { args: { syncSummary: "2 courses synced." } };
export const NotConnected: Story = {
  args: { status: { has_credentials: false, auth_mode: null, last_synced_at: null, state: "disconnected" as const }, linked: null, syncedAgo: null },
};
export const NeedsReconnect: Story = {
  args: { status: { ...CONNECTED, state: "needs_reauth" as const, needs_reauth: true, connected: false, last_sync_error: "auth_failed" as const } },
};
export const Checking: Story = { args: { loading: true, status: null, linked: null } };
export const Collapsed: Story = { args: { open: false } };
