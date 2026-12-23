import { Suspense } from "react";
import { Admin } from "@/components/screens/Admin";
import { AdminConsoleSkeleton } from "@/components/screens/admin/AdminSkeletons";

// The console reads `?section=` (which section is open), so it sits under a
// Suspense boundary, as a page that reads the URL's query must.
export default function AdminPage() {
  return (
    <Suspense fallback={<AdminConsoleSkeleton />}>
      <Admin />
    </Suspense>
  );
}
