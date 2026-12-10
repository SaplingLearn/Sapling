/**
 * The seeded concept the study-guide journey answers about, and the one
 * database read it checks afterwards.
 */
import { expect } from "@playwright/test";

import { queryRaw } from "./db";

// db/seed_local_rich.py: "Recursion" for rich-user-active on CS101, seeded at
// mastery 0.25 (tier "struggling") with NO seeded mastery events.
export const NODE_ID = "rich-node-cs-recursion";

/** The abstract course id the concept hangs off (db/seed_local_rich.py). */
export const COURSE_ID_CS = "rich-course-cs101";

/** `graph_nodes.mastery_score` for one node, as a number. */
export async function masteryOf(nodeId = NODE_ID): Promise<number> {
  const rows = await queryRaw("SELECT mastery_score FROM graph_nodes WHERE id = $1", [nodeId]);
  expect(rows, `graph_nodes row for ${nodeId}`).toHaveLength(1);
  return Number(rows[0].mastery_score);
}
