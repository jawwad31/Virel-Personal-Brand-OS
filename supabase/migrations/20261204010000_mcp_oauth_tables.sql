-- Additive OAuth 2.1 + PKCE tables for Virel MCP Server (ChatGPT / MCP clients).
-- Stores SHA-256 hashes only; raw authorization codes and bearer/refresh tokens are never persisted.

create table if not exists public.mcp_oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris jsonb not null default '[]'::jsonb,
  grant_types jsonb not null default '["authorization_code","refresh_token"]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.mcp_oauth_codes (
  code_hash text primary key,
  oauth_client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_client_id uuid not null references public.clients(id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  code_challenge_method text not null default 'S256',
  scope text not null default 'virel:read virel:write',
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mcp_oauth_codes_expires_idx
  on public.mcp_oauth_codes (expires_at);

create table if not exists public.mcp_oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  refresh_token_hash text not null unique,
  oauth_client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_client_id uuid not null references public.clients(id) on delete cascade,
  scope text not null default 'virel:read virel:write',
  expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mcp_oauth_tokens_user_idx
  on public.mcp_oauth_tokens (user_id, workspace_client_id)
  where revoked_at is null;

-- Lock down direct client access; all OAuth token operations run server-side via service_role.
alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_oauth_codes enable row level security;
alter table public.mcp_oauth_tokens enable row level security;

revoke all on table public.mcp_oauth_clients from public, anon, authenticated;
revoke all on table public.mcp_oauth_codes from public, anon, authenticated;
revoke all on table public.mcp_oauth_tokens from public, anon, authenticated;

grant all on table public.mcp_oauth_clients to service_role;
grant all on table public.mcp_oauth_codes to service_role;
grant all on table public.mcp_oauth_tokens to service_role;
