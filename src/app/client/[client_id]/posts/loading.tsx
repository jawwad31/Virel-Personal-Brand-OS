import { PageHeader } from "@/components/ui/page-header";
import { SkeletonRows } from "@/components/ui/skeleton";

export default function PostsLoading() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Posts"
      />
      <SkeletonRows label="Loading posts" />
    </div>
  );
}
