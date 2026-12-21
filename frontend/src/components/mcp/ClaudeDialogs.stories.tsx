import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { CoursePickerDialog, DisconnectDialog } from "./ClaudeDialogs";

const noop = () => {};
const courses = [
  { id: "c1", code: "CS 330", name: "Introduction to algorithms" },
  { id: "c2", code: "CS 237", name: "Probability in computing" },
  { id: "c3", code: "EC 101", name: "Microeconomics" },
];

const meta = {
  title: "Overlays/ClaudeCoursePicker",
  component: CoursePickerDialog,
  args: { open: true, courses, value: null, onSave: noop, onClose: noop },
  parameters: {
    docs: {
      description: {
        component:
          "The dialogs of the connected Claude card: which courses Claude may use (all, including later ones, or a picked list), and the confirm before Disconnect.",
      },
    },
  },
} satisfies Meta<typeof CoursePickerDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllCourses: Story = {};
export const PickedCourses: Story = { args: { value: ["c1", "c2"] } };
export const ConfirmDisconnect: Story = {
  render: () => <DisconnectDialog open onConfirm={noop} onClose={noop} />,
};
export const DisconnectFailed: Story = {
  render: () => <DisconnectDialog open error="Couldn't disconnect: Try again." onConfirm={noop} onClose={noop} />,
};
