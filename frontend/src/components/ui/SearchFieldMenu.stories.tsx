import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { SearchField } from "./SearchField";
import { SearchFieldDivider, SearchFieldMenu } from "./SearchFieldMenu";

const SORTS = [
  { value: "recent", label: "Most recent" },
  { value: "oldest", label: "Oldest" },
  { value: "class", label: "Class" },
];
const TYPES = [
  { value: "all", label: "All types" },
  { value: "notes", label: "Lecture notes" },
  { value: "syllabus", label: "Syllabus" },
];

function MenusDemo({ size = "md", filter = false }: { size?: "sm" | "md" | "lg"; filter?: boolean }) {
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState("recent");
  const [type, setType] = React.useState("all");
  return (
    <div className="w-[560px] max-w-full">
      <SearchField
        size={size}
        label="Search documents"
        placeholder="Search titles and concepts"
        value={q}
        onChange={setQ}
        trailing={
          <>
            <SearchFieldMenu label="Sort" size={size} value={sort} options={SORTS} onChange={setSort} />
            {filter && (
              <>
                <SearchFieldDivider />
                <SearchFieldMenu label="Type" size={size} value={type} options={TYPES} onChange={setType} />
              </>
            )}
          </>
        }
      />
    </div>
  );
}

const meta = {
  title: "UI/SearchFieldMenu",
  component: MenusDemo,
  parameters: {
    docs: {
      description: {
        component:
          "A sort or filter choice inside a SearchField, passed as its `trailing`: use it for any single-choice dropdown that orders or narrows the results the field searches. Chip rows, on/off toggles, view switches and actions stay outside the field.",
      },
    },
  },
} satisfies Meta<typeof MenusDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sort: Story = {};
export const SortAndFilter: Story = { args: { filter: true } };
export const Small: Story = { args: { size: "sm", filter: true } };
export const Large: Story = { args: { size: "lg" } };
