import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { Button } from "@/components/ui";
import { ConnectionCard, ConnectionDetails, ConnectionFooter } from "./ConnectionCard";

const ITEMS = [
  { title: "Adds your deadlines", body: "Exams and assignments as calendar events" },
  { title: "Plans study blocks", body: "Time to review before each exam" },
  { title: "Stays in sync", body: "Moved dates update on your calendar" },
];

function Demo({ startOpen = true, side = false }: { startOpen?: boolean; side?: boolean }) {
  const [open, setOpen] = React.useState(startOpen);
  return (
    <ConnectionCard
      idBase={`demo-${startOpen ? "open" : "closed"}-${side ? "side" : "plain"}`}
      name="Google Calendar"
      status={{ label: "Not connected", tone: "off" }}
      quickAction={<Button size="sm">Connect</Button>}
      open={open}
      onToggleOpen={() => setOpen(!open)}
    >
      <ConnectionDetails
        blurb="Puts your deadlines and study time on your calendar, so you see them next to everything else."
        items={ITEMS}
        side={side ? <p className="m-0 text-sm text-text-muted">An optional side panel, such as linked courses.</p> : undefined}
      />
      <ConnectionFooter note="You pick which calendar Sapling writes to.">
        <Button size="sm">Connect Google Calendar</Button>
      </ConnectionFooter>
    </ConnectionCard>
  );
}

const meta = {
  title: "Settings/ConnectionCard",
  component: Demo,
  decorators: [(Story) => <div className="w-220"><Story /></div>],
  parameters: {
    docs: {
      description: {
        component:
          "The card for one connected account on Settings > Connected accounts (Claude, Gradescope, Google Calendar): a header with the name, a status chip, an optional meta line, a quick action shown only while collapsed and Collapse / Expand; a body with a blurb, a check-list and an optional side panel; and an inset footer with a note and actions.",
      },
    },
  },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};
export const WithSidePanel: Story = { args: { side: true } };
export const Collapsed: Story = { args: { startOpen: false } };
