-- Migration: Visual Reference Library (image-based design DNA for Graphic Design Brief prompts)
-- Product: Virel
-- Slice 2: Additive, backward-compatible migration.

create table if not exists public.visual_references (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  title text not null,
  filename text not null,
  mime_type text not null,
  file_size_bytes integer not null,
  content_hash text not null,
  storage_path text,
  owner_note text,
  layout_archetype text not null default 'editorial_illustration',
  style_profile_json jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_by_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint visual_references_title_check
    check (char_length(btrim(title)) between 1 and 200),
  constraint visual_references_mime_check
    check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  constraint visual_references_size_check
    check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  constraint visual_references_archetype_check
    check (
      layout_archetype in (
        'split_comparison',
        'system_diagram',
        'annotated_ui',
        'bold_stat_callout',
        'editorial_illustration',
        'carousel_sequence',
        'other'
      )
    ),
  constraint visual_references_style_object_check
    check (jsonb_typeof(style_profile_json) = 'object')
);

create index if not exists visual_references_client_active_idx
  on public.visual_references (client_id, active, created_at desc)
  where deleted_at is null;

drop trigger if exists set_updated_at on public.visual_references;
create trigger set_updated_at
  before update on public.visual_references
  for each row
  execute function public.set_updated_at();

alter table public.visual_references enable row level security;

drop policy if exists visual_references_select_workspace_access on public.visual_references;
create policy visual_references_select_workspace_access
  on public.visual_references
  for select
  to authenticated
  using (
    deleted_at is null
    and exists (
      select 1
      from public.client_access ca
      where ca.client_id = visual_references.client_id
        and ca.user_id = auth.uid()
        and ca.invitation_status = 'accepted'
    )
  );

drop policy if exists visual_references_insert_workspace_admin on public.visual_references;
create policy visual_references_insert_workspace_admin
  on public.visual_references
  for insert
  to authenticated
  with check (
    public.has_client_access(
      client_id,
      array['agency_admin', 'client_admin']
    )
  );

drop policy if exists visual_references_update_workspace_admin on public.visual_references;
create policy visual_references_update_workspace_admin
  on public.visual_references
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
  on table public.visual_references
  to authenticated, service_role;

-- Create private storage bucket when Supabase storage schema is present.
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'visual-references',
    'visual-references',
    false,
    10485760,
    array['image/png', 'image/jpeg', 'image/webp']
  )
  on conflict (id) do nothing;
exception
  when undefined_table or invalid_schema_name then
    null;
end $$;

comment on table public.visual_references is
  'Account-scoped visual reference images and extracted design style cards used to guide Graphic Design Brief prompts.';
