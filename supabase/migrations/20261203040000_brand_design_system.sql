-- Migration: Brand Visual & Design System fields on clients
-- Product: Virel
-- Additive, backward-compatible migration for Step 7 Graphic Design Brief branding.

alter table public.clients
  add column if not exists visual_design_system jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'clients_visual_design_system_object_check'
  ) then
    alter table public.clients
      add constraint clients_visual_design_system_object_check
      check (jsonb_typeof(visual_design_system) = 'object');
  end if;
end $$;

comment on column public.clients.visual_design_system is
  'Personal brand visual design tokens (colorPalette, backgroundTheme, typography, visualAesthetic, avoidVisuals) injected into Step 7 Graphic Design Brief prompts.';
