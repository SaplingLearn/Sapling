"use client";

/**
 * What a student at a school Sapling doesn't list sees where classmates would
 * be: the directory (who shows up there and when, and that rooms and invite
 * links still work), and under an empty friends list (that friends come
 * through study rooms: a friend request needs no listed school).
 */
import React from "react";
import { EmptyState } from "@/components/ui";

export const UNLISTED_SCHOOL_TITLE = "Your classmates will show up here";
/** Under "No friends yet": friends don't need a listed school, only the directory does. */
export const UNLISTED_SCHOOL_FRIENDS =
  "You can still add friends: classmates you study with in a room can send and accept friend requests. Share a room's invite code to bring them in.";
export const UNLISTED_SCHOOL_BODY =
  "Students show up here once your school is on Sapling. Until then, study rooms and invite links still work: create a room and share its code with your classmates.";

export function UnlistedSchoolNote({ testid, compact = false }: { testid: string; compact?: boolean }) {
  if (compact) {
    return (
      <p className="m-0 text-sm text-text-muted" data-testid={testid}>
        {UNLISTED_SCHOOL_FRIENDS}
      </p>
    );
  }
  return <EmptyState testid={testid} icon="users" title={UNLISTED_SCHOOL_TITLE} body={UNLISTED_SCHOOL_BODY} />;
}
