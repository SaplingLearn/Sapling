import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { Menu, MenuTrigger, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuRadioGroup, MenuRadioItem, MenuCheckboxItem } from "./Menu";
import { Button } from "./Button";
import { Icon } from "../Icon";

function ActionsMenu({ open }: { open?: boolean }) {
  return (
    <Menu defaultOpen={open}>
      <MenuTrigger asChild>
        <Button>Actions</Button>
      </MenuTrigger>
      <MenuContent label="Course actions">
        <MenuItem><Icon name="pencil" size={14} />Rename</MenuItem>
        <MenuItem><Icon name="up" size={14} />Upload notes</MenuItem>
        <MenuItem disabled><Icon name="star" size={14} />Pin (coming soon)</MenuItem>
        <MenuSeparator />
        <MenuItem className="text-err"><Icon name="x" size={14} />Remove course</MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** A group of rows whose own labels do not say what choosing one DOES:
 *  "Web page / Markdown / PDF" need the word "Download" over them. */
function LabelledGroupMenu() {
  return (
    <Menu defaultOpen>
      <MenuTrigger asChild>
        <Button>Document actions</Button>
      </MenuTrigger>
      <MenuContent label="Document actions" width="w-60">
        <MenuItem><Icon name="up" size={14} />Share</MenuItem>
        <MenuSeparator />
        <MenuLabel>Download</MenuLabel>
        <MenuItem className="justify-between"><span>Web page</span><span className="font-code text-sm text-ink-400">.html</span></MenuItem>
        <MenuItem className="justify-between"><span>Markdown</span><span className="font-code text-sm text-ink-400">.md</span></MenuItem>
        <MenuItem className="justify-between"><span>PDF</span><span className="font-code text-sm text-ink-400">.pdf</span></MenuItem>
      </MenuContent>
    </Menu>
  );
}

function SortMenu() {
  const [sort, setSort] = React.useState("recent");
  return (
    <Menu defaultOpen>
      <MenuTrigger asChild>
        <Button>Sort</Button>
      </MenuTrigger>
      <MenuContent label="Sort by">
        <MenuRadioGroup value={sort} onValueChange={setSort}>
          <MenuRadioItem value="recent" check={<Icon name="check" size={14} />}>Most recent</MenuRadioItem>
          <MenuRadioItem value="name" check={<Icon name="check" size={14} />}>Name</MenuRadioItem>
          <MenuRadioItem value="mastery" check={<Icon name="check" size={14} />}>Mastery</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Several on/off choices: a tick keeps the list open (onSelect prevents the close). */
function FilterMenu() {
  const [shown, setShown] = React.useState<Record<string, boolean>>({ CS101: true, MATH210: true, BIO110: false });
  const all = Object.values(shown).every(Boolean);
  const stay = (e: Event) => e.preventDefault();
  return (
    <Menu defaultOpen>
      <MenuTrigger asChild>
        <Button>Courses</Button>
      </MenuTrigger>
      <MenuContent label="Courses shown">
        <MenuCheckboxItem checked={all} onSelect={stay}
          onCheckedChange={() => setShown((s) => Object.fromEntries(Object.keys(s).map((k) => [k, true])))}>All courses</MenuCheckboxItem>
        <MenuSeparator />
        {Object.keys(shown).map((k) => (
          <MenuCheckboxItem key={k} checked={shown[k]} onSelect={stay} onCheckedChange={(v) => setShown((s) => ({ ...s, [k]: v }))}>{k}</MenuCheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

const meta = {
  title: "UI/Menu",
  component: ActionsMenu,
  decorators: [(Story) => <div className="min-h-75"><Story /></div>],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "A dropdown of actions, one choice, or several on/off choices (Radix DropdownMenu: arrow keys, typeahead, Escape, focus return). Never hand-build `role=\"menu\"`.",
      },
    },
  },
} satisfies Meta<typeof ActionsMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Actions: Story = { args: { open: true } };
export const Closed: Story = { args: { open: false } };
export const RadioChoice: Story = { render: () => <SortMenu /> };
export const CheckboxChoices: Story = { render: () => <FilterMenu /> };
export const LabelledGroup: Story = { render: () => <LabelledGroupMenu /> };
