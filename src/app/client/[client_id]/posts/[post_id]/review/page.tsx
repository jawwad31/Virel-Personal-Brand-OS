import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  FileText,
  Image as ImageIcon,
  Repeat,
  ShieldCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { BeliefShiftDisplay } from "@/components/shared/belief-shift-display";
import { getReviewPost, type ReviewPostStatus } from "@/features/posts/review/queries";
import { CopyPromptButton } from "@/features/posts/review/copy-prompt-button";
import { PostDeleteButton } from "@/features/posts/review/post-delete-button";
import { PostReviewWorkspace } from "@/features/posts/review/post-review-workspace";
import {
  canRoleDraftPosts,
  canRoleManageWorkflowReview,
  canRolePublishPosts,
  canRoleReviewPosts,
} from "@/lib/access/roles";
import { getCurrentUserAccessForClient } from "@/lib/access/client-access";
import { breadcrumbLabel } from "@/lib/format/breadcrumb-label";
import { formatUtcDate } from "@/lib/format/date";
import { getServerUser } from "@/lib/supabase/session";
import type {
  GraphicDesignBrief,
  SchedulingSuggestion,
} from "@/lib/ai/playbooks/contracts";
import {
  QA_WARNING_LABELS,
  type QaWarningCode,
} from "@/lib/ai/playbooks/qa-warnings";

const STATUS_LABELS: Record<ReviewPostStatus, string> = {
  review: "Needs review",
  needs_edit: "Edits requested",
  approved: "Approved",
  published: "Published",
  rejected: "Rejected",
};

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

const SOURCE_LABELS: Record<string, string> = {
  founder_experience: "Experience",
  trend_card: "TrendCard",
  trend_reaction: "Trend Reaction",
};

function QaWarningsBanner({ codes }: { codes: QaWarningCode[] }) {
  if (codes.length === 0) return null;

  return (
    <div className="rounded-card border border-warning/40 bg-warning/10 p-4">
      <div className="flex items-center gap-2">
        <AlertTriangle
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-warning-strong"
        />
        <h2 className="text-small font-semibold text-warning-strong">
          AI review flagged {codes.length}{" "}
          {codes.length === 1 ? "thing" : "things"} to check
        </h2>
      </div>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-9 text-small text-near-black">
        {codes.map((code) => (
          <li key={code}>{QA_WARNING_LABELS[code]}</li>
        ))}
      </ul>
      <p className="mt-2 pl-9 text-caption text-muted-foreground">
        These are advisory. Read the draft and decide before approving.
      </p>
    </div>
  );
}

function BuyerBeliefShiftCard({ value }: { value: string | null }) {
  if (!value) return null;

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-soft-white p-5">
      <div className="flex items-center gap-2">
        <Repeat aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
        <h3 className="text-small font-semibold text-secondary-dark">
          Buyer belief shift
        </h3>
      </div>
      <BeliefShiftDisplay value={value} />
    </div>
  );
}

function splitSentences(value: string): string[] {
  return value
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function ProofNotesCard({ value }: { value: string | null }) {
  if (!value) return null;

  const sentences = splitSentences(value);

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-white p-5">
      <div className="flex items-center gap-2">
        <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-success-strong" />
        <h3 className="text-small font-semibold text-near-black">Proof notes</h3>
      </div>
      <div className="flex flex-col gap-2">
        {sentences.map((sentence, index) => (
          <p
            key={index}
            className="whitespace-pre-line break-words text-small leading-relaxed text-near-black"
          >
            {sentence}
          </p>
        ))}
      </div>
    </div>
  );
}

function splitRiskLines(value: string): string[] {
  const byNewline = value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (byNewline.length > 1) return byNewline;

  return value
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function RiskNotesCard({ value }: { value: string | null }) {
  if (!value) return null;

  const lines = splitRiskLines(value);

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-white p-5">
      <div className="flex items-center gap-2">
        <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-danger-strong" />
        <h3 className="text-small font-semibold text-near-black">Risk notes</h3>
      </div>
      <ul className="flex flex-col gap-2">
        {lines.map((line, index) => (
          <li key={index} className="flex items-start gap-2 text-small text-near-black">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-strong"
            />
            <span className="break-words">{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GraphicDesignBriefCard({
  brief,
}: {
  brief?: GraphicDesignBrief | null;
}) {
  if (!brief) return null;

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
          <h3 className="text-small font-semibold text-near-black">
            Image prompt
          </h3>
        </div>
        <CopyPromptButton text={brief.prompt} label="Copy prompt" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">{brief.visualType}</Badge>
        <Badge variant="neutral">{brief.dimensions}</Badge>
      </div>
      <div className="rounded-control border border-border-grey bg-soft-white p-3">
        <p className="mb-1 text-caption font-medium text-muted-foreground">
          Ready-to-paste image prompt
        </p>
        <p className="whitespace-pre-wrap break-words text-small leading-relaxed text-near-black">
          {brief.prompt}
        </p>
      </div>
      <details className="group">
        <summary className="cursor-pointer text-caption font-medium text-secondary-dark">
          Visual direction breakdown
        </summary>
        <dl className="mt-2 flex flex-col gap-2 text-caption text-muted-foreground">
          <div>
            <dt className="font-medium text-near-black">Scene</dt>
            <dd>{brief.scene}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Background</dt>
            <dd>{brief.background}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Typography</dt>
            <dd>{brief.typography}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Palette</dt>
            <dd>{brief.palette}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Elements</dt>
            <dd>
              <ul className="mt-1 list-disc pl-4">
                {brief.elements.map((el, i) => (
                  <li key={i}>{el}</li>
                ))}
              </ul>
            </dd>
          </div>
        </dl>
      </details>
    </div>
  );
}

function SchedulingGoldenHourCard({
  suggestion,
}: {
  suggestion?: SchedulingSuggestion | null;
}) {
  if (!suggestion) return null;

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-soft-white p-5">
      <div className="flex items-center gap-2">
        <CalendarClock aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
        <h3 className="text-small font-semibold text-near-black">
          Posting window
        </h3>
      </div>
      <p className="text-small font-medium text-near-black">
        {suggestion.bestWindow}
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-caption text-muted-foreground">
        {suggestion.goldenHourPlan.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ul>
    </div>
  );
}

export const metadata: Metadata = { title: "Review post" };

export default async function PostReviewPage({
  params,
}: {
  params: Promise<{ client_id: string; post_id: string }>;
}) {
  const { client_id: clientId, post_id: postId } = await params;
  const { user } = await getServerUser();

  if (!user) {
    redirect("/login");
  }

  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (!access) {
    return (
      <div className="rounded-card border border-border-grey bg-white p-6 text-small text-danger-strong">
        You do not have access to this client.
      </div>
    );
  }

  const postResult = await getReviewPost(clientId, postId);

  if (!postResult.ok) {
    return (
      <div className="flex flex-col gap-6">
        <Link
          href={`/client/${clientId}/posts`}
          className="inline-flex items-center gap-1.5 text-small text-muted-foreground hover:text-near-black focus-visible:outline-none"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Posts
        </Link>
        <EmptyState
          icon={FileText}
          title="This post is not available"
          description="It may have been deleted, or you might not have access to it."
        />
      </div>
    );
  }

  const { post, client } = postResult;
  const canReview = canRoleReviewPosts(access.role, access.permissions);
  const canRedraft = canRoleDraftPosts(access.role, access.permissions);
  const canPublish = canRolePublishPosts(access.role, access.permissions);
  const version = post.draftVersion ?? 1;
  const canDelete = canRoleManageWorkflowReview(access.role);
  const displayName = client.founderName ?? client.name;

  const belowPreview =
    post.schedulingSuggestion || post.buyerBeliefShift ? (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <SchedulingGoldenHourCard suggestion={post.schedulingSuggestion} />
        <BuyerBeliefShiftCard value={post.buyerBeliefShift} />
      </div>
    ) : null;

  const rightRailAfterHooks = (
    <>
      <GraphicDesignBriefCard brief={post.graphicDesignBrief} />
      {post.riskNotes || post.proofNotes ? (
        <div id="review-notes" tabIndex={-1} className="flex scroll-mt-20 flex-col gap-4">
          <RiskNotesCard value={post.riskNotes} />
          <ProofNotesCard value={post.proofNotes} />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={[
          { label: "Posts", href: `/client/${clientId}/posts` },
          { label: breadcrumbLabel(post.hook ?? post.finalPost, "Untitled post") },
        ]}
        action={
          canDelete ? (
            <PostDeleteButton clientId={clientId} post={post} redirectToPosts />
          ) : undefined
        }
      />

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant={STATUS_BADGE_VARIANT[post.status]}>
            {STATUS_LABELS[post.status] ?? post.status}
          </Badge>
          <span className="text-small text-muted-foreground">
            Version {version}
            {post.lastEditedByName ? ` · Edited by ${post.lastEditedByName}` : ""}
            {post.status === "approved" && post.approvedAt
              ? ` · Approved${post.approvedByName ? ` by ${post.approvedByName}` : ""}, ${formatUtcDate(post.approvedAt)}`
              : post.status === "review" || post.status === "needs_edit"
                ? " · Not approved"
                : ""}
            {post.status === "published" && post.publishedAt
              ? ` · Published ${formatUtcDate(post.publishedAt)}`
              : ""}
          </span>
        </div>

        {post.draftVersion && post.approvedDraftVersion && post.draftVersion !== post.approvedDraftVersion ? (
          <div className="flex items-center gap-2 rounded-control border border-warning/30 bg-warning/10 px-3 py-2 text-caption font-medium text-warning-strong">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Draft updated after approval. Renewed review is required before publishing.</span>
          </div>
        ) : null}

        {post.idea ? (
          <p className="max-w-3xl break-words text-small text-muted-foreground">
            <span className="font-medium text-near-black">
              {SOURCE_LABELS[post.idea.sourceType] ?? post.idea.sourceType}
            </span>{" "}
            &middot; {post.idea.angle}
          </p>
        ) : null}
      </div>

      <PostReviewWorkspace
        key={`${post.id}:${version}:${post.status}`}
        clientId={clientId}
        postId={post.id}
        initialFinalPost={post.finalPost}
        status={post.status}
        version={version}
        createdAt={post.createdAt}
        displayName={displayName}
        canReview={canReview}
        canRedraft={canRedraft}
        canPublish={canPublish}
        hookOptions={post.hookOptions}
        qaBanner={<QaWarningsBanner codes={post.qaWarnings} />}
        belowPreview={belowPreview}
        rightRailAfterHooks={rightRailAfterHooks}
        editNote={post.editNote ?? null}
        linkedinUrl={post.linkedinUrl ?? null}
        hasNotes={Boolean(post.proofNotes || post.riskNotes)}
      />
    </div>
  );
}
