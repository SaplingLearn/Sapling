import { Suspense } from "react";
import { Calendar } from "@/components/screens/Calendar";
import { CalendarLoading } from "@/components/screens/CalendarSkeleton";

export default function CalendarPage() {
  return (
    <Suspense fallback={<CalendarLoading />}>
      <Calendar />
    </Suspense>
  );
}
