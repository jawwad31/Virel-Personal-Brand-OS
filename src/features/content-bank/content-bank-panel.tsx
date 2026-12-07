"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, BookOpen, CalendarPlus, ChevronDown, FileText, FilePenLine, Lightbulb, Loader2, Mail, Pencil, Plus, RefreshCw, Search, Trash2, TrendingUp, type LucideIcon } from "lucide-react";

import { useBackgroundTasks } from "@/components/shared/background-tasks-provider";
import { Badge } from "@/components/ui/badge";
import { DestructiveConfirmDialog } from "@/components/shared/destructive-confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/action-menu";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedNavigation } from "@/components/ui/segmented-navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  canRoleManageClientSetup, canRoleManageFounderExperiences, canRoleContributeResearch,
  canRoleManageIdeas, canRoleDraftPosts,
  type EffectiveClientRole, type ClientPermission,
} from "@/lib/access/roles";
import { formatUtcDate } from "@/lib/format/date";
import { cannotReason, missingPermissions } from "@/lib/access/permission-copy";

import {
  CONTENT_BANK_CATEGORIES, CONTENT_BANK_CATEGORY_LABELS, CONTENT_BANK_READINESS, USAGE_STATUSES, displayNotes,
  type ContentBankEntry, type SourceUsageRecord,
} from "./schemas";
import { toggleAllowReuseAction, archiveContentBankEntryAction, deleteContentBankExperienceAction, bulkDeleteContentBankEntriesAction, loadContentBankUsageAction } from "./actions";
import { ContentBankEntryForm } from "./content-bank-entry-form";
import { AiResearchOpinionActions } from "./ai-research-opinion-panel";
import { AddToCalendarDialog, type CalendarEntryChoice } from "@/features/calendar/add-to-calendar-dialog";
import { getContentBankPostEligibility } from "./post-eligibility";

const capitalize = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

function Detail({ label, value }: { label: string; value?: string | null }) {
  return value ? <div className="min-w-0">
    <p className="text-caption font-medium text-muted-foreground">{label}</p>
    <p className="whitespace-pre-wrap break-words text-small">{value}</p>
  </div> : null;
}

function UsageHistory({ clientId, entry, autoLoad = false }: { clientId: string; entry: ContentBankEntry; autoLoad?: boolean }) {
  const [history, setHistory] = useState<SourceUsageRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  function load() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await loadContentBankUsageAction(clientId, entry.id, entry.sourceType);
        if (result.ok) setHistory(result.history);
        else setError(result.error);
      } catch { setError("Could not load usage history. Try again."); }
    });
  }
  // Opened from "See usage": fetch straight away instead of asking for a second click.
  useEffect(() => {
    if (!autoLoad) return;
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load only when the history is asked for
  }, [autoLoad]);
  return <div className="flex flex-col gap-2 border-t border-border-grey pt-3">
    <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={load}>
      {isPending ? "Loading..." : history ? "Refresh usage history" : "View usage history"}
    </Button>
    {error ? <p role="alert" className="text-small text-danger-strong">{error}</p> : null}
    {history?.length === 0 ? <p className="text-small text-muted-foreground">No recorded assignments or uses.</p> : null}
    {history?.map((use) => <div key={use.id} className="flex flex-col gap-1 rounded-control border border-border-grey p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="neutral">{use.status}</Badge>
        <span className="text-caption">{use.channel.replaceAll("_", " ")} · {formatUtcDate(use.createdAt)}</span>
      </div>
      <Detail label="Angle" value={use.angle} />
      <Detail label="Takeaway" value={use.takeaway} />
      {use.newsletterId ? <a href={`/client/${clientId}/newsletter?edition=${use.newsletterId}`} className="text-small text-link underline">Open newsletter edition</a>
        : use.postId ? <a href={`/client/${clientId}/posts/${use.postId}/review`} className="text-small text-link underline">Open post</a>
        : use.channel === "newsletter" || use.channel === "calendar_slot" ? <a href={`/client/${clientId}/${use.channel === "newsletter" ? "newsletter" : "calendar"}`} className="text-small text-link underline">Open {use.channel === "newsletter" ? "Newsletter" : "Calendar"}</a>
            : <p className="text-caption text-muted-foreground">No linked output is available.</p>}
      <span className="text-caption text-muted-foreground">Updated {formatUtcDate(use.updatedAt)}</span>
    </div>)}
  </div>;
}

type TypeTab = "all" | "experience" | "trend" | "resource";

function entryType(entry: ContentBankEntry): Exclude<TypeTab, "all"> {
  return entry.sourceType === "content_resource" ? "resource" : entry.entryType === "trend_reaction" ? "trend" : "experience";
}

const TYPE_LABELS: Record<Exclude<TypeTab, "all">, string> = { experience: "Experience", trend: "AI Research", resource: "Resource" };
const TYPE_ICONS: Record<Exclude<TypeTab, "all">, LucideIcon> = { experience: Lightbulb, trend: TrendingUp, resource: FileText };

/** Readiness choices: archived entries stay out of the list unless asked for. */
const READINESS_VIEWS = [
  { value: "active", label: "Draft and ready" },
  { value: "all", label: "Everything, including archived" },
  ...CONTENT_BANK_READINESS.map((value) => ({ value, label: value === "archived" ? "Archived only" : `${value[0].toUpperCase()}${value.slice(1)} only` })),
];

export function ContentBankPanel({ clientId, role, permissions, entries }: {
  clientId: string; role: EffectiveClientRole; permissions: ClientPermission[]; entries: ContentBankEntry[];
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();
  const [selectedType, setSelectedType] = useState<TypeTab>("all");
  const [selectedReadiness, setSelectedReadiness] = useState("active");
  const [selectedUsage, setSelectedUsage] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [usageKey, setUsageKey] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ContentBankEntry | null>(null);
  const [editor, setEditor] = useState<ContentBankEntry | "new" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContentBankEntry | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [calendarEntry, setCalendarEntry] = useState<CalendarEntryChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isAdmin = canRoleManageClientSetup(role);
  const canManageExperiences = canRoleManageFounderExperiences(role, permissions);
  const canManageReactions = canRoleContributeResearch(role, permissions);
  const canManageIdeas = canRoleManageIdeas(role, permissions);
  const canDraftPosts = canRoleDraftPosts(role, permissions);
  const canCreatePost = canManageIdeas && canDraftPosts;
  const canUseNewsletter = canCreatePost;
  // One-line reasons for disabled controls. Capability gaps are disabled with a reason;
  // resource management is admin-only, so it is hidden for everyone else.
  const createPostMissing = missingPermissions(role, permissions, ["ideas_manage", "posts_draft"]);
  const createPostReason = cannotReason("create posts", createPostMissing);
  const calendarReason = canManageIdeas ? null : cannotReason("add entries to the calendar", ["ideas_manage"]);
  const newsletterReason = canUseNewsletter ? null : cannotReason("use entries in a newsletter", createPostMissing);
  function canEdit(entry: ContentBankEntry) {
    return entry.sourceType === "content_resource" ? isAdmin
      : entry.entryType === "trend_reaction" ? canManageReactions : canManageExperiences;
  }
  const query = searchQuery.trim().toLowerCase();
  // Everything except the type tab, so each tab can show how many entries it holds.
  const matchingEntries = entries.filter((entry) => {
    if (selectedReadiness === "active" ? entry.readiness === "archived"
      : selectedReadiness !== "all" && entry.readiness !== selectedReadiness) return false;
    if (selectedUsage !== "all" && entry.usageStatus !== selectedUsage) return false;
    if (selectedCategory !== "all" && entry.category !== selectedCategory) return false;
    return !query || [entry.title, entry.rawNotes, entry.takeaway, entry.whatHappened,
      entry.whatWasLearned, entry.whatChanged, entry.whyItMatters, entry.description,
      entry.problemSolved, entry.targetUseCase, entry.keyword].some((value) => value?.toLowerCase().includes(query));
  });
  const filteredEntries = selectedType === "all" ? matchingEntries : matchingEntries.filter((entry) => entryType(entry) === selectedType);
  const typeCount = (type: Exclude<TypeTab, "all">) => matchingEntries.filter((entry) => entryType(entry) === type).length;
  const canCapture = canManageExperiences || isAdmin;
  const captureReason = canCapture ? null : cannotReason("add entries", ["founder_experience_manage"]);
  const filtersChanged = selectedReadiness !== "active" || selectedUsage !== "all" || selectedCategory !== "all";

  function clearFilters() {
    setSelectedReadiness("active"); setSelectedUsage("all"); setSelectedCategory("all");
    setSearchQuery(""); setSelectedType("all");
  }

  function toggleDetails(key: string, showUsage = false) {
    setUsageKey(showUsage ? key : null);
    setExpandedKey(!showUsage && expandedKey === key ? null : key);
  }

  function toggleReuse(entry: ContentBankEntry) {
    setError(null); setSuccess(null);
    startTransition(async () => {
      try {
        const result = await toggleAllowReuseAction(clientId, entry.id, entry.sourceType, !entry.allowReuse);
        if (result.error) setError(result.error);
        else { setSuccess(result.success); router.refresh(); }
      } catch { setError("Could not update this entry. Refresh and try again."); }
    });
  }

  function openEditor(entry: ContentBankEntry) {
    setEditor(entry); setError(null); setSuccess(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const visibleKeys = filteredEntries.map((entry) => `${entry.sourceType}:${entry.id}`);
  const selectedVisibleCount = visibleKeys.filter((k) => selectedKeys.has(k)).length;
  const allVisibleSelected = visibleKeys.length > 0 && selectedVisibleCount === visibleKeys.length;
  const selectedEntries = entries.filter((entry) =>
    selectedKeys.has(`${entry.sourceType}:${entry.id}`),
  );

  function toggleSelectKey(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const key of visibleKeys) next.delete(key);
      } else {
        for (const key of visibleKeys) next.add(key);
      }
      return next;
    });
  }

  function quickDeleteEntry(entry: ContentBankEntry) {
    if (!isAdmin || deletingKey || bulkDeleting) return;
    const key = `${entry.sourceType}:${entry.id}`;
    setDeletingKey(key);
    setError(null);
    setSuccess(null);
    startTask({
      id: `delete-cb-${entry.id}`,
      title: "Deleting entry",
      detail: entry.title.slice(0, 60),
      run: async () => {
        try {
          const result = await deleteContentBankExperienceAction(
            clientId,
            entry.id,
            entry.sourceType,
          );
          if (!result.ok) {
            const msg = result.error ?? "Failed to delete entry.";
            setError(msg);
            throw new Error(msg);
          }
          setSelectedKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
          setSuccess("Entry deleted.");
          router.refresh();
          return { detail: `Deleted "${entry.title.slice(0, 48)}"` };
        } finally {
          setDeletingKey(null);
        }
      },
    });
  }

  function handleBulkDelete() {
    if (!isAdmin || bulkDeleting || selectedEntries.length === 0) return;
    const items = selectedEntries.map((entry) => ({
      id: entry.id,
      sourceType: entry.sourceType,
    }));
    const total = items.length;
    setBulkDeleting(true);
    setError(null);
    setSuccess(null);
    startTask({
      id: `bulk-delete-cb-${total}`,
      title: `Deleting ${total} Content Bank ${total === 1 ? "entry" : "entries"}`,
      detail: "Removing selected items…",
      run: async () => {
        try {
          const result = await bulkDeleteContentBankEntriesAction(clientId, items);
          if (!result.ok) {
            const msg = result.error ?? "Failed to delete selected entries.";
            setError(msg);
            throw new Error(msg);
          }
          setSelectedKeys(new Set());
          if (result.error) setError(result.error);
          if (result.deletedCount > 0) {
            setSuccess(
              `Deleted ${result.deletedCount} ${result.deletedCount === 1 ? "entry" : "entries"}.`,
            );
          }
          router.refresh();
          return {
            detail: `Deleted ${result.deletedCount} of ${total} ${total === 1 ? "entry" : "entries"}`,
          };
        } finally {
          setBulkDeleting(false);
        }
      },
    });
  }

  return <div className="flex flex-col gap-4">
    <PageHeader
      title="Content Bank"
      action={<div className="flex flex-wrap items-center gap-3">
        <span className="relative w-full sm:w-[260px]">
          <Search aria-hidden="true" className="absolute left-3 top-[11px] h-4 w-4 text-muted-foreground sm:top-[7px]" />
          <Input aria-label="Search entries" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search entries" className="h-[38px] w-full pl-9 sm:h-[30px]" />
        </span>
        {entries.length > 0 ? <Button type="button" variant="brand" disabled={isPending || editor !== null || !canCapture} onClick={() => { setEditor("new"); setError(null); setSuccess(null); }}>
          <Plus className="h-4 w-4" /> New entry
        </Button> : null}
      </div>}
    />
    {error ? <p role="alert" className="text-small text-danger-strong">{error}</p> : null}
    {success ? <p role="status" className="text-small text-success-strong">{success}</p> : null}
    {captureReason ? <p className="text-small text-muted-foreground">{captureReason}</p> : null}
    {createPostReason ? <p className="text-small text-muted-foreground">{createPostReason}</p> : null}
    {editor ? <ContentBankEntryForm key={editor === "new" ? "new" : `${editor.sourceType}:${editor.id}`}
      clientId={clientId} entry={editor === "new" ? undefined : editor}
      canManageExperiences={canManageExperiences} canManageResources={isAdmin}
      onCancel={() => setEditor(null)} onSaved={() => { setEditor(null); setError(null); setSuccess("Entry saved."); router.refresh(); }}
    /> : null}
    <SegmentedNavigation
      items={[
        { id: "all" as TypeTab, label: "All", count: matchingEntries.length },
        { id: "experience" as TypeTab, label: "Experiences", count: typeCount("experience") },
        { id: "trend" as TypeTab, label: "AI Research", count: typeCount("trend") },
        { id: "resource" as TypeTab, label: "Resources", count: typeCount("resource") },
      ]}
      activeId={selectedType}
      onChange={setSelectedType}
    />
    {entries.length > 0 ? <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
      <Select aria-label="Category" value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} className="col-span-2 sm:w-auto">
        <option value="all">All categories</option>
        {CONTENT_BANK_CATEGORIES.map((value) => <option key={value} value={value}>{CONTENT_BANK_CATEGORY_LABELS[value]}</option>)}
      </Select>
      <Select aria-label="Show" value={selectedReadiness} onChange={(event) => setSelectedReadiness(event.target.value)} className="sm:w-auto">
        {READINESS_VIEWS.map((view) => <option key={view.value} value={view.value}>{view.label}</option>)}
      </Select>
      <Select aria-label="Usage" value={selectedUsage} onChange={(event) => setSelectedUsage(event.target.value)} className="sm:w-auto">
        <option value="all">All usage</option>
        {USAGE_STATUSES.map((value) => <option key={value} value={value}>{capitalize(value)}</option>)}
      </Select>
      {filtersChanged || searchQuery || selectedType !== "all" ? <Button type="button" variant="ghost" onClick={clearFilters} className="justify-self-start">Clear filters</Button> : null}
      <p role="status" className="justify-self-end text-caption text-muted-foreground sm:ml-auto">
        {filteredEntries.length} {filteredEntries.length === 1 ? "entry" : "entries"}
      </p>
    </div> : null}
    {entries.length === 0 ? <EmptyState icon={BookOpen} title="No entries yet"
      description="Entries are the source material for posts. Add an experience, a trend reaction or a resource."
      action={<Button type="button" variant="brand" disabled={isPending || editor !== null || !canCapture} onClick={() => { setEditor("new"); setError(null); setSuccess(null); }}>
        <Plus className="h-4 w-4" /> New entry
      </Button>} />
      : filteredEntries.length === 0 ? <EmptyState icon={BookOpen} title="No matching entries" description="Nothing matches this search and these filters. Archived entries are hidden unless you choose to show them."
        action={<Button type="button" variant="outline" onClick={clearFilters}>Clear filters</Button>} />
      : <div className="flex flex-col gap-2">
        {isAdmin ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-soft-white px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-caption font-medium text-near-black">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                disabled={bulkDeleting}
                className="h-4 w-4 rounded border-border-grey accent-link"
              />
              <span>
                {allVisibleSelected
                  ? `All ${filteredEntries.length} visible selected`
                  : `Select all visible (${filteredEntries.length})`}
              </span>
            </label>
            {selectedEntries.length > 0 ? (
              <div className="flex items-center gap-2">
                <span className="text-caption font-medium text-muted-foreground">
                  {selectedEntries.length} selected
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={bulkDeleting}
                  onClick={() => setSelectedKeys(new Set())}
                >
                  Clear
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bulkDeleting}
                  onClick={handleBulkDelete}
                  className="border-danger/40 text-danger-strong hover:bg-danger/10"
                >
                  {bulkDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Delete selected ({selectedEntries.length})
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <ul className="overflow-hidden rounded-card border border-border-subtle bg-white shadow-xs">
        {filteredEntries.map((entry) => {
          const key = `${entry.sourceType}:${entry.id}`;
          const isSelected = selectedKeys.has(key);
          const isDeletingThis = deletingKey === key;
          const type = entryType(entry);
          const TypeIcon = TYPE_ICONS[type];
          const isResource = entry.sourceType === "content_resource";
          const editable = canEdit(entry);
          const available = entry.readiness === "ready" && (!isResource || entry.active);
          const expanded = expandedKey === key;
          const postEligibility = getContentBankPostEligibility(entry);
          const calendarEligibility = getContentBankPostEligibility(entry, "calendar");
          const createPostHref = `/client/${clientId}/posts/new?sourceType=${encodeURIComponent(entry.sourceType)}&sourceId=${encodeURIComponent(entry.id)}`;
          const calendarChoice: CalendarEntryChoice = {
            sourceId: entry.id,
            sourceType: entry.sourceType,
            title: entry.title,
            typeLabel: isResource ? "Resource" : entry.entryType === "trend_reaction" ? "AI Research" : "Experience",
            reuseLabel: entry.allowReuse ? "Reusable" : "Single-use",
          };
          const busy = isPending || editor !== null || bulkDeleting || isDeletingThis;
          // Resource management is admin-only: those items are hidden for everyone else.
          const resourceHidden = isResource && !isAdmin;
          const editReason = editable ? null : cannotReason("change this entry", [entry.entryType === "trend_reaction" ? "research_contribute" : "founder_experience_manage"]);
          const showAiResearchBar = type === "trend" && editable && entry.readiness !== "archived";
          const menuItems: ActionMenuItem[] = [
            ...(calendarEligibility.eligible ? [{ label: "Add to Calendar", icon: CalendarPlus, onSelect: () => setCalendarEntry(calendarChoice), disabledReason: calendarReason }] : []),
            { label: expanded ? "Hide details" : "View details", icon: ChevronDown, onSelect: () => toggleDetails(key) },
            ...(!resourceHidden && !busy ? [{ label: "Edit", icon: Pencil, disabledReason: editReason, onSelect: () => openEditor(entry) }] : []),
            ...(!resourceHidden && !busy ? [{ label: entry.allowReuse ? "Make single-use" : "Make reusable", icon: RefreshCw, disabledReason: editReason, onSelect: () => toggleReuse(entry) }] : []),
            ...(available ? [{ label: "Use in newsletter", icon: Mail, disabledReason: newsletterReason, onSelect: () => router.push(`/client/${clientId}/newsletter?new=true&sources=${entry.id}`) }] : []),
            ...(!resourceHidden && entry.readiness !== "archived" && !busy ? [{ label: "Archive", icon: Archive, disabledReason: editReason, onSelect: () => setArchiveTarget(entry) }] : []),
            ...(isAdmin && !busy ? [{ label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleteTarget(entry) }] : []),
          ];
          const unavailable = [
            canCreatePost && !postEligibility.eligible ? `Create post unavailable: ${postEligibility.message}` : null,
            canManageIdeas && !calendarEligibility.eligible && (!canCreatePost || calendarEligibility.message !== postEligibility.message) ? `Add to Calendar unavailable: ${calendarEligibility.message}` : null,
          ].filter(Boolean);
          const showCreatePost = !canCreatePost || postEligibility.eligible;
          return <li key={key} className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3 border-t border-border-subtle px-4 py-3 first:border-t-0 sm:items-center sm:px-5 ${isSelected ? "bg-accent-primary-soft/40" : ""}`}>
            <div className="flex items-center gap-2.5 pt-0.5 sm:pt-0">
              {isAdmin ? (
                <input
                  type="checkbox"
                  aria-label={`Select ${entry.title}`}
                  checked={isSelected}
                  disabled={bulkDeleting || isDeletingThis}
                  onChange={() => toggleSelectKey(key)}
                  className="h-4 w-4 rounded border-border-grey accent-link"
                />
              ) : null}
              <div aria-hidden="true" className="hidden h-8 w-8 items-center justify-center rounded-lg bg-accent-primary-soft text-link sm:flex">
                <TypeIcon className="h-4 w-4" />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <button type="button" aria-expanded={expanded} onClick={() => toggleDetails(key)} className="rounded-control text-left text-small font-medium text-near-black hover:underline">
                <span className="break-words">{entry.title}</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-caption text-muted-foreground">
                  {TYPE_LABELS[type]} · {CONTENT_BANK_CATEGORY_LABELS[entry.category]}
                </span>
                <Badge variant={entry.allowReuse ? "accent-purple" : "neutral"}>{entry.allowReuse ? "Reusable" : "Single-use"}</Badge>
                <Badge variant={entry.usageStatus === "published" ? "success" : "neutral"}>{capitalize(entry.usageStatus)}</Badge>
                {entry.readiness !== "ready" ? <Badge variant="outline">{capitalize(entry.readiness)}</Badge> : null}
                {isResource && !entry.active ? <Badge variant="neutral">Inactive</Badge> : null}
              </div>
              {unavailable.length > 0 ? <p className="text-caption text-muted-foreground">
                {unavailable.join(" ")}
                {entry.usageStatus !== "unused" ? <>{" "}<button type="button" onClick={() => toggleDetails(key, true)} aria-label={`See usage of ${entry.title}`} className="rounded-control text-link underline">See usage</button></> : null}
              </p> : null}
            </div>
            <div className={`flex items-center justify-end gap-2 ${showCreatePost ? "col-span-full sm:col-span-1" : ""}`}>
              {!canCreatePost ? <Button type="button" variant="outline" size="sm" disabled>
                <FilePenLine className="h-4 w-4" /> Create post
              </Button> : postEligibility.eligible ? <Link href={createPostHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <FilePenLine className="h-4 w-4" /> Create post
              </Link> : null}
              {isAdmin && !showAiResearchBar ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Delete ${entry.title}`}
                  onClick={() => quickDeleteEntry(entry)}
                  className="border-danger/30 text-danger-strong hover:bg-danger/10"
                >
                  {isDeletingThis ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              ) : null}
              <ActionMenu label={`More actions for ${entry.title}`} items={menuItems} />
            </div>
            {showAiResearchBar ? (
              <AiResearchOpinionActions
                clientId={clientId}
                entryId={entry.id}
                title={entry.title}
                readiness={entry.readiness}
                hasOpinion={Boolean(entry.whatWasLearned && entry.whatWasLearned.trim().length > 0)}
                onDelete={isAdmin ? () => quickDeleteEntry(entry) : undefined}
                deleting={isDeletingThis}
              />
            ) : null}
            {expanded ? <div className="col-span-full flex flex-col gap-3 rounded-control bg-surface-sunken p-4">
              {calendarEligibility.eligible || available || (!resourceHidden && !busy) ? <div className="flex flex-wrap items-center gap-2">
                {calendarEligibility.eligible ? <Button type="button" variant="outline" size="sm" disabled={Boolean(calendarReason)} onClick={() => setCalendarEntry(calendarChoice)}>
                  <CalendarPlus className="h-4 w-4" /> Add to Calendar
                </Button> : null}
                {available ? <Button type="button" variant="outline" size="sm" disabled={Boolean(newsletterReason)} onClick={() => router.push(`/client/${clientId}/newsletter?new=true&sources=${entry.id}`)}>
                  <Mail className="h-4 w-4" /> Use in newsletter
                </Button> : null}
                {!resourceHidden && !busy ? <Button type="button" variant="outline" size="sm" disabled={Boolean(editReason)} onClick={() => openEditor(entry)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button> : null}
                {[calendarEligibility.eligible ? calendarReason : null, available ? newsletterReason : null, !resourceHidden ? editReason : null]
                  .filter(Boolean).map((reason) => <p key={reason} className="w-full text-caption text-muted-foreground">{reason}</p>)}
              </div> : null}
              <Detail label={isResource ? "Problem solved" : "Takeaway"} value={isResource ? entry.problemSolved : entry.takeaway} />
              {isResource ? <div className="flex flex-wrap gap-2">
                <Badge variant={entry.commentGateApproved ? "success" : "neutral"}>{entry.commentGateApproved ? "Comment CTA approved" : "Comment CTA not approved"}</Badge>
                {entry.keyword ? <Badge variant="outline">Keyword: {entry.keyword}</Badge> : null}
              </div> : null}
              <Detail label="Raw notes" value={displayNotes(entry.rawNotes)} />
              {isResource ? <>
                <Detail label="Resource type" value={entry.resourceType} />
                <Detail label="Resource description" value={entry.description} />
                <Detail label="Target use case" value={entry.targetUseCase} />
                <Detail label="Delivery URL" value={entry.deliveryUrl} />
                {entry.deliveryUrl && /^https?:\/\//i.test(entry.deliveryUrl) ? <a href={entry.deliveryUrl} target="_blank" rel="noreferrer" className="text-small text-link underline">Open delivery link</a> : null}
                <Detail label="Manual delivery instructions" value={entry.deliveryInstructions} />
              </> : <>
                <Detail label="What happened / proof" value={entry.whatHappened} />
                <Detail label={entry.entryType === "trend_reaction" ? "Your opinion / take" : "What was learned"} value={entry.whatWasLearned} />
                <Detail label="What changed" value={entry.whatChanged} />
                <Detail label="Why it matters" value={entry.whyItMatters} />
                <Detail label="Reaction type" value={entry.reactionType} />
                {entry.sourceTrendCardId || entry.sourceResearchFindingId || entry.sourceArticleId ? <a href={`/client/${clientId}/research${entry.sourceArticleId ? "?tab=rss" : ""}`} className="text-small text-link underline">Open Research</a> : null}
              </>}
              <p className="text-caption text-muted-foreground">Created {formatUtcDate(entry.createdAt)} · Updated {formatUtcDate(entry.updatedAt)} · {entry.usageCount} recorded successful uses</p>
              <UsageHistory clientId={clientId} entry={entry} autoLoad={usageKey === key} />
            </div> : null}
          </li>;
        })}
      </ul>
      </div>}
    <AddToCalendarDialog clientId={clientId} entry={calendarEntry} onClose={() => setCalendarEntry(null)} />
    <DestructiveConfirmDialog
      open={archiveTarget !== null}
      onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}
      recordType="Content Bank Entry"
      recordTitle={archiveTarget?.title ?? ""}
      dialogTitle="Archive this entry?"
      description={`Mark "${archiveTarget?.title ?? ""}" archived? Its record and usage history will be retained.`}
      confirmLabel="Archive"
      pendingLabel="Archiving..."
      onConfirm={async () => {
        if (!archiveTarget) return { ok: false, error: "No entry selected." };
        setError(null); setSuccess(null);
        try {
          const result = await archiveContentBankEntryAction(clientId, archiveTarget.id, archiveTarget.sourceType);
          if (result.error) return { ok: false, error: result.error };
          setSuccess(result.success);
          return { ok: true };
        } catch { return { ok: false, error: "Could not update this entry. Refresh and try again." }; }
      }}
      onSuccess={() => { setArchiveTarget(null); router.refresh(); }}
    />
    <DestructiveConfirmDialog
      open={deleteTarget !== null}
      onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
      recordType={
        deleteTarget?.sourceType === "content_resource"
          ? "Lead Magnet / Resource"
          : deleteTarget?.entryType === "trend_reaction"
            ? "AI Research Entry"
            : "Content Bank Entry"
      }
      recordTitle={deleteTarget?.title ?? ""}
      description="This deletes the entry from Content Bank and cancels any un-drafted calendar slots linked to it. Published posts remain intact."
      onConfirm={async () => {
        if (!deleteTarget) return { ok: false, error: "No entry selected." };
        const result = await deleteContentBankExperienceAction(
          clientId,
          deleteTarget.id,
          deleteTarget.sourceType,
        );
        return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Failed to delete entry." };
      }}
      onSuccess={() => { setDeleteTarget(null); setSuccess("Entry deleted."); router.refresh(); }}
    />
  </div>;
}
