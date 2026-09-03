-- T-013: further extends `resources` with the remaining generic,
-- industry-agnostic profile fields needed for a fuller practitioner
-- profile -- qualifications/credentials, languages, and areas of focus.
-- Same discipline as T-008 (20260802090000_extend_resources_for_practitioner_profile.sql):
-- all nullable, all display copy only, no behavior depends on them, and
-- nothing here is clinic-specific (a salon stylist's "areas of focus"
-- column works exactly the same way as a dentist's).
--
-- Arrays rather than a single text field, matching the reference UI's
-- multi-tag presentation (e.g. "Preventive Care", "Cosmetic Dentistry" as
-- separate chips) -- a single delimited string would force fragile
-- client-side parsing for no benefit. The existing singular `specialty`
-- column (T-008: a short one-line tagline) is intentionally left
-- untouched; it is not superseded or migrated into `areas_of_focus` here,
-- since doing so would silently reinterpret existing data without a
-- product decision to do so. It simply goes unused by the new profile UI.

alter table public.resources
  add column qualifications text[],
  add column languages text[],
  add column areas_of_focus text[];

comment on column public.resources.qualifications is
  'Optional list of credentials/qualifications (e.g. "BDS - University of Toronto"). Display copy only, no behavior depends on it. Null or empty means none configured -- never fabricated.';
comment on column public.resources.languages is
  'Optional list of languages this practitioner can serve patients in. Display copy only.';
comment on column public.resources.areas_of_focus is
  'Optional list of focus areas/specialties shown as tags (e.g. "Preventive Care"). Display copy only -- distinct from the existing singular `specialty` tagline column, which is unrelated and untouched by this migration.';
