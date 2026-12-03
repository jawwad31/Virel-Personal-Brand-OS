-- Additive structured fields for Company Messaging, Ideal Client (ICP + Pain Points), and Offer.
-- Preserves all existing columns non-destructively.

alter table public.clients
  add column if not exists business_messaging text,
  add column if not exists structured_icp jsonb not null default '{}'::jsonb,
  add column if not exists structured_offer jsonb not null default '{}'::jsonb;
