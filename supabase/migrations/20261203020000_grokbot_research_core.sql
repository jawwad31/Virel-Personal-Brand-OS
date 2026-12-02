-- Migration: Grokbot Research Core (Multi-Prompt Manager, 3 Research Lenses, True Provenance, Verification Verdicts & 6 Interactive Opportunity Actions)
-- Product: Virel
-- Slice 3: Additive, backward-compatible migration.

-- 1. Multi-prompt manager per workspace (independently editable, versioned, runnable, schedulable)
create table if not exists public.research_prompts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  prompt_key text not null,
  title text not null,
  body text not null,
  lookback_days integer not null default 7,
  use_profile_context boolean not null default false,
  collector_categories text[] not null default array['A', 'B', 'C']::text[],
  enabled boolean not null default true,
  revision integer not null default 1,
  created_by_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint research_prompts_key_check
    check (prompt_key ~ '^[a-z0-9][a-z0-9_-]{1,79}$'),
  constraint research_prompts_title_check
    check (char_length(btrim(title)) between 2 and 160),
  constraint research_prompts_body_check
    check (char_length(btrim(body)) between 10 and 12000),
  constraint research_prompts_lookback_check
    check (lookback_days between 1 and 30),
  constraint research_prompts_revision_check
    check (revision >= 1)
);

create unique index if not exists research_prompts_client_key_live_idx
  on public.research_prompts (client_id, prompt_key)
  where deleted_at is null;

create index if not exists research_prompts_client_enabled_idx
  on public.research_prompts (client_id, enabled, created_at)
  where deleted_at is null;

drop trigger if exists set_updated_at on public.research_prompts;
create trigger set_updated_at
  before update on public.research_prompts
  for each row
  execute function public.set_updated_at();

alter table public.research_prompts enable row level security;

drop policy if exists research_prompts_select_workspace_access on public.research_prompts;
create policy research_prompts_select_workspace_access
  on public.research_prompts
  for select
  to authenticated
  using (
    deleted_at is null
    and exists (
      select 1
      from public.client_access ca
      where ca.client_id = research_prompts.client_id
        and ca.user_id = auth.uid()
        and ca.invitation_status = 'accepted'
    )
  );

drop policy if exists research_prompts_insert_workspace_admin on public.research_prompts;
create policy research_prompts_insert_workspace_admin
  on public.research_prompts
  for insert
  to authenticated
  with check (
    public.has_client_access(
      client_id,
      array['agency_admin', 'client_admin']
    )
  );

drop policy if exists research_prompts_update_workspace_admin on public.research_prompts;
create policy research_prompts_update_workspace_admin
  on public.research_prompts
  for update
  to authenticated
  using (
    public.has_client_access(
      client_id,
      array['agency_admin', 'client_admin']
    )
  )
  with check (
    public.has_client_access(
      client_id,
      array['agency_admin', 'client_admin']
    )
  );

grant select, insert, update
  on table public.research_prompts
  to authenticated, service_role;

-- Backfill existing single-prompt research_settings into research_prompts idempotently
insert into public.research_prompts (
  client_id,
  prompt_key,
  title,
  body,
  lookback_days,
  use_profile_context,
  enabled,
  revision
)
select
  rs.client_id,
  'workspace-default',
  'Workspace Research Prompt',
  rpv.prompt,
  rpv.lookback_days,
  rpv.use_profile_context,
  true,
  greatest(rs.revision, 1)
from public.research_settings rs
join public.research_prompt_versions rpv
  on rpv.client_id = rs.client_id
 and rpv.revision = rs.revision
where rs.revision > 0
  and not exists (
    select 1
    from public.research_prompts rp
    where rp.client_id = rs.client_id
      and rp.deleted_at is null
  );

-- 2. Additive columns on research_findings for lenses, true provenance, verification verdict, and interactive action status
alter table public.research_findings
  add column if not exists prompt_key text,
  add column if not exists primary_lens text,
  add column if not exists secondary_lenses text[] not null default '{}'::text[],
  add column if not exists provenance text,
  add column if not exists verification_verdict text,
  add column if not exists action_status text not null default 'pending';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'research_findings_primary_lens_check'
  ) then
    alter table public.research_findings
      add constraint research_findings_primary_lens_check
      check (primary_lens is null or primary_lens in ('change', 'implementation', 'strategic'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'research_findings_provenance_check'
  ) then
    alter table public.research_findings
      add constraint research_findings_provenance_check
      check (provenance is null or provenance in ('collector', 'web_monitored', 'web_other', 'x'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'research_findings_verdict_check'
  ) then
    alter table public.research_findings
      add constraint research_findings_verdict_check
      check (
        verification_verdict is null
        or verification_verdict in ('supported', 'qualified', 'unsupported', 'contradicted', 'inaccessible')
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'research_findings_action_status_check'
  ) then
    alter table public.research_findings
      add constraint research_findings_action_status_check
      check (
        action_status in (
          'pending',
          'relevant',
          'rejected',
          'saved',
          'investigate',
          'calendar_candidate',
          'produce_now'
        )
      );
  end if;
end $$;

create index if not exists research_findings_client_action_status_idx
  on public.research_findings (client_id, action_status, created_at desc);

-- 3. Append-only interactive opportunity feedback table
create table if not exists public.research_finding_feedback (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  finding_id uuid not null references public.research_findings(id) on delete cascade,
  action text not null,
  note text,
  actor_user_id uuid references public.profiles(id) on delete set null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  constraint research_finding_feedback_action_check
    check (
      action in (
        'relevant',
        'reject',
        'save',
        'investigate',
        'calendar_candidate',
        'produce_now'
      )
    ),
  constraint research_finding_feedback_note_check
    check (note is null or char_length(note) <= 1000)
);

create unique index if not exists research_finding_feedback_idempotency_idx
  on public.research_finding_feedback (client_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists research_finding_feedback_finding_idx
  on public.research_finding_feedback (client_id, finding_id, created_at desc);

alter table public.research_finding_feedback enable row level security;

drop policy if exists research_finding_feedback_select_workspace_access on public.research_finding_feedback;
create policy research_finding_feedback_select_workspace_access
  on public.research_finding_feedback
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.client_access ca
      where ca.client_id = research_finding_feedback.client_id
        and ca.user_id = auth.uid()
        and ca.invitation_status = 'accepted'
    )
  );

drop policy if exists research_finding_feedback_insert_contributor on public.research_finding_feedback;
create policy research_finding_feedback_insert_contributor
  on public.research_finding_feedback
  for insert
  to authenticated
  with check (
    public.has_client_access(
      client_id,
      array['agency_admin', 'client_admin']
    )
    or exists (
      select 1
      from public.client_access ca
      where ca.client_id = research_finding_feedback.client_id
        and ca.user_id = auth.uid()
        and ca.invitation_status = 'accepted'
        and 'research_contribute' = any(ca.permissions)
    )
  );

-- Append-only: grant select and insert only (revoke update/delete from authenticated users)
revoke update, delete
  on table public.research_finding_feedback
  from authenticated;
grant select, insert
  on table public.research_finding_feedback
  to authenticated, service_role;

comment on table public.research_prompts is
  'Account-scoped named research prompts that can be edited, versioned, enabled/disabled, run individually, or combined into a consolidated briefing.';
comment on table public.research_finding_feedback is
  'Append-only interactive editorial feedback history on research findings (relevant, reject, save, investigate, calendar_candidate, produce_now).';
