// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("../Avatar", () => ({ Avatar: () => null }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("@/lib/api", () => ({ getStudents: vi.fn(), fetchPublicProfile: vi.fn() }));

import { fetchPublicProfile, getStudents } from "@/lib/api";
import { resetOwnSchoolNameCache } from "@/lib/useOwnSchoolName";
import { SchoolDirectory } from "./SchoolDirectory";

const me = { user_id: "u1", name: "Me", courses: [], streak: 0 };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetOwnSchoolNameCache();
});

describe("SchoolDirectory", () => {
  it("at a school Sapling doesn't list, says who will show up and that rooms still work", async () => {
    vi.mocked(getStudents).mockResolvedValue({ students: [me] } as never);
    vi.mocked(fetchPublicProfile).mockResolvedValue({ school: "Tufts", school_name: "Tufts" } as never);
    render(<SchoolDirectory />);
    const note = await screen.findByTestId("social-directory-unlisted-school");
    expect(note).toHaveTextContent("Your classmates will show up here");
    expect(note).toHaveTextContent("study rooms and invite links still work");
  });

  it("a listed school lists its students as before", async () => {
    vi.mocked(getStudents).mockResolvedValue({ students: [me, { user_id: "u2", name: "Bo", courses: ["CS101"], streak: 2 }] } as never);
    vi.mocked(fetchPublicProfile).mockResolvedValue({ school: "Boston University", school_name: null } as never);
    render(<SchoolDirectory />);
    expect(await screen.findByText("Bo")).toBeInTheDocument();
    await waitFor(() => expect(fetchPublicProfile).toHaveBeenCalled());
    expect(screen.queryByTestId("social-directory-unlisted-school")).toBeNull();
  });
});
