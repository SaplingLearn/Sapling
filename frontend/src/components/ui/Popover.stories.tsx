import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { Popover, PopoverTrigger, PopoverContent, PopoverClose } from "./Popover";
import { Button } from "./Button";
import { Icon } from "../Icon";

function EventCard({ open, side = "right" }: { open?: boolean; side?: "right" | "bottom" }) {
  return (
    <Popover defaultOpen={open}>
      <PopoverTrigger asChild>
        <Button>Midterm 2</Button>
      </PopoverTrigger>
      <PopoverContent label="Midterm 2" side={side} align="start">
        <div className="flex items-start gap-3">
          <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-xs bg-c-sky" />
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-lg font-semibold leading-6">Midterm 2</h2>
            <p className="m-0 text-sm text-text-dim">Friday, March 20 · In 9 days</p>
          </div>
          <PopoverClose asChild>
            <Button variant="ghost" size="sm" className="size-8 p-0 justify-center" aria-label="Close"><Icon name="close" size={15} /></Button>
          </PopoverClose>
        </div>
        <p className="m-0 text-md">CS 112 · Exam</p>
      </PopoverContent>
    </Popover>
  );
}

const meta = {
  title: "UI/Popover",
  component: EventCard,
  decorators: [(Story) => <div className="min-h-60"><Story /></div>],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "A small card that opens beside the thing it is about, like a calendar event's details. It is Radix's Popover: not modal, Escape or a press outside closes it, it flips to stay on screen and grows out of its anchor. For a menu of actions use `Menu`; for a panel over the page use `Sheet`; for a decision that blocks the page use `Dialog`.",
      },
    },
  },
} satisfies Meta<typeof EventCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = { args: { open: true } };
export const Below: Story = { args: { open: true, side: "bottom" } };
export const Closed: Story = { args: { open: false } };
