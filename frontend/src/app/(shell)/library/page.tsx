import { Library } from "@/components/library/Library";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string | string[] }>;
}) {
  const { course } = await searchParams;
  const initialCourseId = typeof course === "string" && course && course !== "none" ? course : undefined;
  return <Library key={initialCourseId} initialCourseId={initialCourseId} />;
}
