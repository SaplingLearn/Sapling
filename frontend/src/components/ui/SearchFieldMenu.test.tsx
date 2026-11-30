// @vitest-environment jsdom
/** SearchFieldMenu from the keyboard (Study Guides picks with the mouse in GuidesHome.test.tsx). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SearchFieldMenu } from "./SearchFieldMenu";

const SORTS = [
  { value: "recent", label: "Most recent" },
  { value: "oldest", label: "Oldest" },
  { value: "class", label: "Class" },
];

const item = (key: string) => screen.getByTestId(`guides-sort-${key}`);
const button = () => screen.getByTestId("guides-sort");

async function opened(onChange = vi.fn()) {
  const user = userEvent.setup();
  render(
    <>
      <SearchFieldMenu label="Sort" testid="guides-sort" value="recent" options={SORTS} onChange={onChange} />
      <button type="button">After the menu</button>
    </>,
  );
  await user.click(button());
  return { user, onChange };
}

afterEach(cleanup);

describe("SearchFieldMenu", () => {
  it("shows its label and the current choice, and is named by both", () => {
    render(<SearchFieldMenu label="Sort" testid="guides-sort" value="oldest" options={SORTS} onChange={() => {}} />);
    expect(button()).toHaveTextContent(/^SortOldest$/);
    expect(button()).toHaveAccessibleName("Sort: Oldest");
  });
});

describe("the menu from the keyboard", () => {
  it("opens on its first item, moves with Down and Up, and picks with Enter", async () => {
    const { user, onChange } = await opened();
    expect(item("recent")).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(item("class")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(item("oldest")).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("oldest");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });

  it("closes on Escape without choosing, and gives the focus back", async () => {
    const { user, onChange } = await opened();
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes on a press outside", async () => {
    const { user, onChange } = await opened();
    await user.click(screen.getByRole("button", { name: "After the menu" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
