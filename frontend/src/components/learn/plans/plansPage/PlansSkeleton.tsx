// Plans (board 10) while the plans load: the In progress head and two cards'
// shapes, so the page does not jump when they land.
import { Skeleton } from "@/components/Skeleton";

export function PlansSkeleton() {
  return (
    <div role="status" aria-label="Loading plans" data-testid="plans-loading" className="flex flex-col gap-2.5">
      <Skeleton width={120} height={12} />
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        {[0, 1].map((i) => (
          <div key={i} className="card flex flex-col gap-4 px-5.5 py-5">
            <div className="flex flex-col gap-2">
              <Skeleton width={64} height={12} />
              <Skeleton width="55%" height={24} />
              <Skeleton width="70%" height={12} />
            </div>
            <Skeleton height={6} radius="var(--r-full)" />
            <div className="border-t border-border pt-3.5">
              <Skeleton width={140} height={34} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
