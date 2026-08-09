-- T-008: extends `resources` with generic, industry-agnostic profile
-- fields needed to display a bookable person richly (a clinic
-- practitioner is the first configuration to use them, but nothing here
-- is clinic-specific -- a salon stylist or a consultant would use the
-- exact same columns). Per docs/appointment-ai/02-CORE-ARCHITECTURE.md,
-- clinic-specific COLUMNS (e.g. "doctor_specialty") are exactly what must
-- never be added; these are not that -- "title", "specialty" (a short
-- tagline), "photo_url", and "bio" are all plausible for any bookable
-- person across any industry configuration, matching the same generic
-- naming discipline already used for resource_type ("person"/"asset").
--
-- All nullable: a resource created before this migration, or one that
-- simply doesn't need a public profile (e.g. an "asset" type resource),
-- has no obligation to fill any of them in.
--
-- linked_user_id is added now, forward-compatible, for a future
-- practitioner-restricted workspace view (deferred to a later sprint per
-- this task's own instruction) -- it simply records "this resource
-- corresponds to this specific platform user account," if any. It does
-- NOT introduce a new role or change any RLS policy; a linked user's
-- effective access today is entirely governed by their existing
-- business_memberships role, unchanged.

alter table public.resources
  add column title text,
  add column specialty text,
  add column photo_url text,
  add column bio text,
  add column linked_user_id uuid references auth.users (id) on delete set null;

comment on column public.resources.title is
  'Optional professional title (e.g. "Physiotherapist"). Generic, industry-agnostic -- display copy only, no behavior depends on it.';
comment on column public.resources.specialty is
  'Optional short specialty/tagline (e.g. "Sports injury rehabilitation"). Display copy only.';
comment on column public.resources.photo_url is
  'Optional URL to a professional photo. No upload/storage pipeline is built in this migration -- the column exists so a future upload flow (or a manually-pasted URL) has somewhere to write to.';
comment on column public.resources.bio is
  'Optional short public introduction. Display copy only, plain text.';
comment on column public.resources.linked_user_id is
  'Optional link from this resource to a real platform user account (e.g. the practitioner themselves). ON DELETE SET NULL: if the user account is removed, the resource and its history are unaffected. Does not itself grant or change any permission -- the linked user''s access remains governed entirely by their business_memberships role. No restricted-view logic reads this column yet (deferred to a later sprint).';

create index resources_linked_user_id_idx on public.resources (linked_user_id) where linked_user_id is not null;
