"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Clock, AlertCircle, CheckCircle2 } from "lucide-react";
import {
  BulkDeleteControls,
  useBulkSelection,
} from "@/components/shared/bulk-delete-controls";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatUtcDate } from "@/lib/format/date";
import { postTitle } from "@/features/posts/needs-you-panel";
import { cn } from "@/lib/utils";
import type { ReviewPost, ReviewPostStatus } from "@/features/posts/review/queries";
import { SegmentedNavigation } from "@/components/ui/segmented-navigation";
import type { EffectiveClientRole } from "@/lib/access/roles";
import { PostDeleteButton } from "@/features/posts/review/post-delete-button";

type TabId = "needs_review" | "approved" | "rejected" | "published";

const STATUS_LABELS: Record<ReviewPostStatus, string> = {
  review: "Needs review",
  needs_edit: "Edits requested",
  approved: "Approved",
  published: "Published",
  rejected: "Rejected",
};

const TAB_IDS: TabId[] = ["needs_review", "approved", "rejected", "published"];

const STATUS_BADGE_VARIANT: Record<
  ReviewPostStatus,
  "neutral" | "success" | "warning" | "danger" | "outline"
> = {
  review: "neutral",
  needs_edit: "warning",
  approved: "success",
  published: "success",
  rejected: "danger",
};

export function PostsView({
  clientId,
  posts,
  role,
  initialStatus,
  onStatusChange,
}: {
  clientId: string;
  posts: ReviewPost[];
  role: EffectiveClientRole;
  initialStatus?: string;
  onStatusChange?: (status: string) => void;
}) {
  const isAdmin = role === "client_admin";
  const [activeTab, setActiveTab] = useState<TabId>(TAB_IDS.find((id) => id === initialStatus) ?? "needs_review");

  const needsReviewPosts = posts.filter(
    (p) => p.status === "review" || p.status === "needs_edit"
  );
  const approvedPosts = posts.filter((p) => p.status === "approved");
  const rejectedPosts = posts.filter((p) => p.status === "rejected");
  const publishedPosts = posts.filter((p) => p.status === "published");

  const segmentedItems = [
    { id: "needs_review" as TabId, label: "Needs review", count: needsReviewPosts.length },
    { id: "approved" as TabId, label: "Approved", count: approvedPosts.length },
    { id: "rejected" as TabId, label: "Rejected", count: rejectedPosts.length },
    { id: "published" as TabId, label: "Published", count: publishedPosts.length },
  ];

  const getFilteredPosts = () => {
    switch (activeTab) {
      case "needs_review":
        return needsReviewPosts;
      case "approved":
        return approvedPosts;
      case "rejected":
        return rejectedPosts;
      case "published":
        return publishedPosts;
      default:
        return [];
    }
  };

  const currentPosts = getFilteredPosts();
  const selection = useBulkSelection(currentPosts.map((post) => post.id));

  const getEmptyState = () => {
    switch (activeTab) {
      case "needs_review":
        return {
          title: "No posts need review.",
          description: "All drafted posts have been processed.",
          icon: CheckCircle2,
        };
      case "approved":
        return {
          title: "No approved posts yet.",
          description: "Approved posts ready for manual publishing will appear here.",
          icon: BookOpen,
        };
      case "rejected":
        return {
          title: "No rejected posts.",
          description: "Posts that didn't meet criteria will appear here.",
          icon: AlertCircle,
        };
      case "published":
        return {
          title: "No posts have been published.",
          description: "Track your manually published history here.",
          icon: Clock,
        };
    }
  };

  const emptyState = getEmptyState();

  return (
    <div className="flex flex-col gap-4">
      <SegmentedNavigation
        items={segmentedItems}
        activeId={activeTab}
        onChange={(nextTab) => {
          selection.cancel();
          setActiveTab(nextTab);
          onStatusChange?.(nextTab);
          window.history.replaceState(null, "", `?view=all&status=${nextTab}`);
        }}
        className="self-start"
      />

      {isAdmin && currentPosts.length > 0 ? (
        <BulkDeleteControls
          clientId={clientId}
          entityType="post"
          recordLabel="Post"
          pluralLabel="Posts"
          visibleCount={currentPosts.length}
          selection={selection}
        />
      ) : null}

      {currentPosts.length === 0 ? (
        <EmptyState
          icon={emptyState.icon}
          title={emptyState.title}
          description={emptyState.description}
        />
      ) : (
        <ul className="overflow-hidden rounded-card border border-border-subtle bg-white shadow-xs">
          {currentPosts.map((post) => {
            const href = `/client/${clientId}/posts/${post.id}/review`;
            const title = postTitle(post);
            // The first line is the title; preview what follows it.
            const rest = post.finalPost.trim().split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();

            return (
              <li
                key={post.id}
                className={cn(
                  "flex flex-col gap-2 border-t border-border-subtle px-4 py-3 first:border-t-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:px-5",
                  selection.isSelected(post.id) && "bg-accent-primary-soft",
                )}
              >
                <div className="flex min-w-0 items-start gap-3">
                  {isAdmin && selection.isSelectionMode ? (
                    <input
                      type="checkbox"
                      checked={selection.isSelected(post.id)}
                      onChange={(event) =>
                        selection.toggle(
                          post.id,
                          (event.nativeEvent as MouseEvent).shiftKey,
                        )
                      }
                      className="mt-1 h-4 w-4 shrink-0 accent-cyan-700"
                      aria-label={`Select Post created ${formatUtcDate(post.createdAt)}`}
                    />
                  ) : null}
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link href={href} className="break-words text-small font-medium text-near-black hover:underline">
                      {title}
                    </Link>
                    {rest ? <p className="line-clamp-2 break-words text-small text-muted-foreground">{rest}</p> : null}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                      <Badge variant={STATUS_BADGE_VARIANT[post.status]}>
                        {STATUS_LABELS[post.status] ?? post.status}
                      </Badge>
                      <span>Created {formatUtcDate(post.createdAt)}</span>
                      {post.publishedAt ? <span>Published {formatUtcDate(post.publishedAt)}</span> : null}
                    </div>
                    {post.idea ? <p className="line-clamp-1 break-words text-caption text-muted-foreground">Angle: {post.idea.angle}</p> : null}
                    {post.editNote && post.status === "needs_edit" ? (
                      <p className="break-words text-caption text-warning-strong">Edit note: {post.editNote}</p>
                    ) : null}
                  </div>
                </div>

                {!selection.isSelectionMode ? (
                  <div className="flex shrink-0 items-center justify-end gap-2">
                    <Link href={href} aria-label={`Review post: ${title}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Review
                    </Link>
                    {isAdmin && (
                      <PostDeleteButton clientId={clientId} post={post} />
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
