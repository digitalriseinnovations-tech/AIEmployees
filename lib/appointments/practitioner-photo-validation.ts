// Pure, I/O-free validation for practitioner photo uploads -- deliberately
// separate from lib/appointments/actions/resources-internal.ts so it's
// directly unit-testable without a real Supabase project. Matches the
// storage bucket's own limits (supabase/migrations/20260902090001_create_practitioner_photos_bucket.sql)
// exactly, so a file that passes here is guaranteed to pass the bucket's
// own file_size_limit/allowed_mime_types too.

export const MAX_PRACTITIONER_PHOTO_BYTES = 5 * 1024 * 1024; // 5MB

type MagicByteRule = { mime: string; ext: string; check: (bytes: Uint8Array) => boolean };

// Sniffs real file signatures rather than trusting the browser-supplied
// File.type (easily spoofed) -- no new dependency, just the first few
// bytes of each format's well-known magic number.
const MAGIC_BYTE_RULES: MagicByteRule[] = [
  { mime: "image/jpeg", ext: "jpg", check: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: "image/png",
    ext: "png",
    check: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a,
  },
  {
    mime: "image/webp",
    ext: "webp",
    // "RIFF" .... "WEBP"
    check: (b) =>
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
];

export type PhotoValidationResult =
  | { ok: true; mime: string; ext: string }
  | { ok: false; reason: "too_large" | "unsupported_type" };

export function validatePractitionerPhotoBytes(bytes: Uint8Array): PhotoValidationResult {
  if (bytes.byteLength === 0) return { ok: false, reason: "unsupported_type" };
  if (bytes.byteLength > MAX_PRACTITIONER_PHOTO_BYTES) return { ok: false, reason: "too_large" };

  const match = MAGIC_BYTE_RULES.find((rule) => rule.check(bytes));
  if (!match) return { ok: false, reason: "unsupported_type" };

  return { ok: true, mime: match.mime, ext: match.ext };
}

const PUBLIC_URL_MARKER = "/object/public/practitioner-photos/";

/** Reverses getPublicUrl() so an old photo's storage path can be deleted on replace/remove. Returns null for anything not actually one of our own storage URLs (e.g. a pre-upload-pipeline pasted external URL) -- nothing to delete from our bucket in that case. */
export function extractPractitionerPhotoStoragePath(publicUrl: string): string | null {
  const idx = publicUrl.indexOf(PUBLIC_URL_MARKER);
  if (idx === -1) return null;
  const path = publicUrl.slice(idx + PUBLIC_URL_MARKER.length);
  return path.length > 0 ? path : null;
}
