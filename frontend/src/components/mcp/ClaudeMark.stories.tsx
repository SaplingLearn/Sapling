import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ClaudeMark } from "./ClaudeMark";

const meta = {
  title: "Claude/ClaudeMark",
  component: ClaudeMark,
  parameters: {
    docs: {
      description: {
        component:
          "The mark for Claude on the consent page and the Notes review bar: a generic assistant icon drawn for Sapling, never Anthropic's logo, which needs permission first. Swap the asset here and every surface follows.",
      },
    },
  },
} satisfies Meta<typeof ClaudeMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Small: Story = { args: { size: "sm" } };
export const ExtraLarge: Story = { args: { size: "xl" } };
