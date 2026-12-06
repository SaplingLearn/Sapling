import { expect, it } from "vitest";
import { courseLinks, planRadial, splitEdges } from "@/lib/graph/radialLayout";
import { DASHBOARD_TOUR_GRAPH, DASHBOARD_TOUR_LAYOUT } from "./studyExample";

it("lays out the four reference clusters and their links", () => {
  const { nodes, edges } = DASHBOARD_TOUR_GRAPH;
  const { concept, anchors } = splitEdges(nodes, edges);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const roots = nodes.filter(node => node.is_subject_root);
  const plan = planRadial(nodes, concept, 1280, 800, 1, DASHBOARD_TOUR_LAYOUT);

  expect(roots).toHaveLength(4);
  expect(anchors).toHaveLength(40);
  expect(concept).toHaveLength(33);
  expect(concept.every(edge => byId.get(edge.source)?.course_id === byId.get(edge.target)?.course_id)).toBe(true);
  expect(DASHBOARD_TOUR_LAYOUT.seats.size).toBe(40);
  for (const [id, position] of DASHBOARD_TOUR_LAYOUT.seats) {
    const seat = plan.orbit.get(id)!;
    expect(Math.cos(seat.angle) * seat.radius).toBeCloseTo(position.x);
    expect(Math.sin(seat.angle) * seat.radius).toBeCloseTo(position.y);
  }
  expect(courseLinks(plan).map(link => link.target).sort()).toEqual([...DASHBOARD_TOUR_LAYOUT.spokes].sort());
  for (const [id, point] of DASHBOARD_TOUR_LAYOUT.centers) {
    expect(plan.centers.get(id)).toEqual({ x: 640 + point.x, y: 400 + point.y });
  }
});
