import { notFound } from "next/navigation";
import UploadPreview from "./UploadPreview";

// Dev-only sandbox for the Library's upload progress: the real dialog
// (components/library/UploadWhereModal.tsx) played against a scripted upload,
// so the bars and the growing tree can be watched without a file or a
// backend. No sign-in, nothing saved. 404s in production builds.
export default function UploadPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UploadPreview />;
}
