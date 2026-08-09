-- T-009: public-facing clinic profile fields.
--
-- The public booking page (/book/{slug}) needs to show a logo, a short
-- description, and a contact phone number -- none of which existed
-- anywhere in the schema before this task. All three are nullable ("if
-- configured", per this task's own requirement) and industry-agnostic in
-- name, matching the same convention already used for resources.title/
-- specialty/bio/photo_url (T-008).
--
-- description/logo_url live on businesses (clinic identity, not tied to a
-- specific site). phone lives on locations, alongside the address that
-- already lives there (locations.sql: "MVP: the product surfaces exactly
-- one active location per business") -- a clinic's public contact number
-- is naturally a property of the place patients would call or visit, the
-- same reasoning that already put address there.
--
-- No clinic-level "business hours" column is added: no such aggregate
-- concept exists anywhere in the schema (hours only exist per-resource, in
-- availability_rules), and inventing a second, independent hours concept
-- that could drift from the real per-practitioner schedules would be a
-- worse outcome than deriving a display-only "business hours" summary
-- from the real availability_rules rows at read time (see
-- lib/appointments/public-booking-queries.ts).

alter table public.businesses
  add column logo_url text,
  add column description text;

comment on column public.businesses.logo_url is
  'Optional public-facing logo URL shown on the clinic''s public booking page. Null if not configured -- no placeholder image is ever substituted.';
comment on column public.businesses.description is
  'Optional short public-facing description shown on the clinic''s public booking page.';

alter table public.locations
  add column phone text;

comment on column public.locations.phone is
  'Optional public-facing contact phone number, shown on the clinic''s public booking page alongside the existing address column.';
