import { PageHeader } from "@/components/ui/page-header";
import { SkeletonRows } from "@/components/ui/skeleton";

export default function CalendarLoading() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Calendar"
      />
      <SkeletonRows rows={5} label="Loading calendar" />
    </div>
  );
}
