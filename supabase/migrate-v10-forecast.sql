-- migrate-v10-forecast.sql — FairShare Anticipatory Mode: forecast needs.
-- An admin can create a need BEFORE a disaster arrives, so NGOs can
-- pre-commit relief. There is NO live forecast API behind this: every
-- forecast need MUST carry a stated basis (predicted_basis), and the UI
-- labels it "Forecast — not yet confirmed" everywhere it appears.
-- Additive and safe to re-run (IF NOT EXISTS). No existing row changes:
-- is_predicted defaults to false, so every current need stays a real,
-- confirmed need.
--
-- LIVE NOTE (do not skip): the "post own need" RLS policy only allows
-- role = 'community' to INSERT into needs, and schema.sql states admins
-- cannot INSERT needs — so an admin forecast insert will 403 live until
-- a policy like this is added (NOT included here — parent decision):
--   create policy "admin forecast needs" on public.needs for insert
--   with check (public.is_admin() and is_predicted = true
--     and status = 'open' and verified = false);
-- Demo mode has no RLS, so the Admin form works there without it.

alter table public.needs
  add column if not exists is_predicted boolean not null default false;

comment on column public.needs.is_predicted is
  'True when an admin created this need before a disaster arrived, from a stated basis — never from a live forecast feed. Forecast needs are labelled "Forecast — not yet confirmed" in the UI.';

alter table public.needs
  add column if not exists predicted_basis text;

comment on column public.needs.predicted_basis is
  'Required when is_predicted is true: the stated basis for the forecast (e.g. "FFWC forecast: Jamuna rising, 10-day outlook" or "Admin estimate from the last flood in this district"). Null for real, confirmed needs.';
