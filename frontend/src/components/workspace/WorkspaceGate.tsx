"use client";
/**
 * The Library's layout. With flag `library_workspace` on it is the workspace,
 * which draws every page itself; with it off each address is its own page.
 */
import React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { readLastKnownFlags, useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";

import { LibraryLoading } from "../library/LibraryLoading";
import { NotesLoading } from "../notes/NotesLoading";
import { DocumentSkeleton } from "../library/document/DocumentSkeleton";
import { tabAt } from "./workspaceModel";

const FLAG = "library_workspace";

function Loading() {
  const tab = tabAt(usePathname());
  if (tab.view === "library") return <LibraryLoading />;
  return tab.view === "notes" ? <NotesLoading /> : <DocumentSkeleton />;
}

const Workspace = dynamic(() => import("./Workspace").then(m => m.Workspace), { ssr: false, loading: () => <Loading /> });

export function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const { flags, ready } = useFlagMap();
  const { userId, userReady } = useUser();
  /** A student who had it last time waits for the flags, so that the page is
   *  not drawn once without the tabs and then again with them. */
  const expected = React.useMemo(
    () => userReady && !!userId && readLastKnownFlags(userId)?.[FLAG] === "on", [userId, userReady],
  );
  if (!ready) return expected ? <Loading /> : children;
  if (flags[FLAG] !== "on" || !userId) return children;
  return <Workspace key={userId} userId={userId} />;
}
