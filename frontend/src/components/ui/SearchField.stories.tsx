import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { SearchField, type SearchFieldProps } from "./SearchField";
import { Button } from "./Button";

type DemoProps = Omit<SearchFieldProps, "value" | "onChange" | "trailing"> & {
  initial?: string;
  withTrailing?: boolean;
};

/** A controlled host, so typing, clearing and Esc work in the story. */
function SearchDemo({ initial = "", withTrailing = false, ...props }: DemoProps) {
  const [value, setValue] = React.useState(initial);
  return (
    <div className="w-[420px] max-w-full">
      <SearchField
        {...props}
        value={value}
        onChange={setValue}
        trailing={
          withTrailing ? (
            <Button variant="ghost" size="sm">
              Sort
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

const meta = {
  title: "UI/SearchField",
  component: SearchDemo,
  args: { label: "Search your study guides", placeholder: "Search your study guides" },
  parameters: {
    docs: {
      description: {
        component:
          "The one search input: use it for every search box, from a toolbar filter to a page-level search. It is named by its `label` (never its placeholder), shows a clear button while there is text, clears on the first Esc and lets the second bubble to the modal or Sheet around it. `onDebouncedChange` is for server searches; `status` announces the result count.",
      },
    },
  },
} satisfies Meta<typeof SearchDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Small: Story = { args: { size: "sm" } };
export const Large: Story = { args: { size: "lg" } };
export const WithText: Story = { args: { initial: "midterm" } };
export const WithShortcut: Story = { args: { shortcut: "/" } };
export const WithTrailingControl: Story = { args: { initial: "photosynthesis", withTrailing: true } };
export const Loading: Story = { args: { initial: "cell", loading: true } };
export const ReadOnly: Story = { args: { initial: "CS 111", inputProps: { readOnly: true } } };

/** `bare`: the host bar draws the border and fill, and its own focus ring. */
export const BareInHostBar: Story = {
  args: { variant: "bare" },
  render: (args) => (
    <div className="flex items-center w-[420px] max-w-full h-11 px-3 rounded-lg border border-border bg-bg-subtle focus-within:border-accent">
      <SearchDemo {...args} />
    </div>
  ),
};
