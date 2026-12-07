import { GuideReaderSkeleton } from "@/components/studyGuide/reader/GuideReaderSkeleton";

// A guide's first paint, on a full load and on every navigation to it: the
// reader's top bar over the article and rail in outline.
export default function StudyGuideReaderLoading() {
  return <GuideReaderSkeleton />;
}
