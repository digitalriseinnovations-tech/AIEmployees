-- T-008: patient_type as a real booking field, per this task's explicit
-- instruction -- not clinical data (no medical history, diagnosis,
-- insurance, or records; see docs/appointment-ai's existing MVP
-- boundaries, unchanged). Nullable: existing rows and any future
-- industry configuration that doesn't use this concept are unaffected.

alter table public.appointments
  add column patient_type text;

alter table public.appointments
  add constraint appointments_patient_type_check
  check (patient_type is null or patient_type in ('new_patient', 'existing_patient'));

comment on column public.appointments.patient_type is
  'Self-reported at booking time: new_patient or existing_patient. Not verified against any medical/records system for MVP -- clinic staff can confirm if needed. Never used to store or infer clinical information.';

create index appointments_business_id_patient_type_idx
  on public.appointments (business_id, patient_type)
  where patient_type is not null;
