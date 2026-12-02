-- Migration: Curated Source Monitoring (Channel 3 — RSS/Atom/HTML Page SHA-256 + Category Tiers A/B/C + Priority + Consecutive Failures)
-- Product: Virel
-- Slice 4: Additive, backward-compatible migration.

alter table public.rss_sources
  add column if not exists source_kind text not null default 'rss',
  add column if not exists category_tier text,
  add column if not exists priority text not null default 'standard',
  add column if not exists check_method text not null default 'feed_item_ids',
  add column if not exists content_sha256 text,
  add column if not exists last_text_snapshot text,
  add column if not exists last_changed_at timestamptz,
  add column if not exists consecutive_failures integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'rss_sources_source_kind_check'
  ) then
    alter table public.rss_sources
      add constraint rss_sources_source_kind_check
      check (source_kind in ('rss', 'atom', 'page'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'rss_sources_category_tier_check'
  ) then
    alter table public.rss_sources
      add constraint rss_sources_category_tier_check
      check (category_tier is null or category_tier in ('A', 'B', 'C'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'rss_sources_priority_check'
  ) then
    alter table public.rss_sources
      add constraint rss_sources_priority_check
      check (priority in ('highest', 'standard', 'low'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'rss_sources_check_method_check'
  ) then
    alter table public.rss_sources
      add constraint rss_sources_check_method_check
      check (check_method in ('feed_item_ids', 'sha256'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'rss_sources_consecutive_failures_check'
  ) then
    alter table public.rss_sources
      add constraint rss_sources_consecutive_failures_check
      check (consecutive_failures >= 0);
  end if;
end $$;

create index if not exists rss_sources_client_tier_active_idx
  on public.rss_sources (client_id, category_tier, active)
  where deleted_at is null;

comment on column public.rss_sources.source_kind is
  'Monitoring kind: rss, atom, or HTML page (monitored via visible-text SHA-256 change detection).';
comment on column public.rss_sources.category_tier is
  'Curated source category tier: A (Official Platform), B (Industry Publication), C (Engineering & Technical).';
comment on column public.rss_sources.consecutive_failures is
  'Count of consecutive failed fetches/parses; resets to 0 on success. A failed fetch is never treated as no change.';
