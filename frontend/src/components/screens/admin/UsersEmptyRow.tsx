"use client";
import React from "react";

/** Admin → Users' only row when the list is empty: a failed load says so and
 *  offers a retry; otherwise it is "no match" for a query, or no users at all. */
export function UsersEmptyRow({ failed, query, onRetry }: { failed: boolean; query: string; onRetry: () => void }) {
  return (
    <tr className="border-t border-t-border">
      <td colSpan={6} className="py-6 px-4 text-center text-text-muted" data-testid="admin-users-empty">
        {failed ? (
          <>
            Couldn&apos;t load users.{" "}
            <button type="button" className="btn btn--sm btn--link" data-testid="admin-users-retry" onClick={onRetry}>
              Try again
            </button>
          </>
        ) : query ? `No users match "${query}".` : "No users to show."}
      </td>
    </tr>
  );
}
