import { describe, expect, it } from "vitest";
import {
  validatePractitionerPhotoBytes,
  extractPractitionerPhotoStoragePath,
  MAX_PRACTITIONER_PHOTO_BYTES,
} from "@/lib/appointments/practitioner-photo-validation";

const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0, 0, 0,
]);
const GIF_HEADER = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe("validatePractitionerPhotoBytes", () => {
  it("accepts a real JPEG signature", () => {
    expect(validatePractitionerPhotoBytes(JPEG_HEADER)).toEqual({ ok: true, mime: "image/jpeg", ext: "jpg" });
  });

  it("accepts a real PNG signature", () => {
    expect(validatePractitionerPhotoBytes(PNG_HEADER)).toEqual({ ok: true, mime: "image/png", ext: "png" });
  });

  it("accepts a real WebP signature", () => {
    expect(validatePractitionerPhotoBytes(WEBP_HEADER)).toEqual({ ok: true, mime: "image/webp", ext: "webp" });
  });

  it("rejects a file whose actual bytes are not one of the allowed image formats, even with a plausible-looking name", () => {
    expect(validatePractitionerPhotoBytes(GIF_HEADER)).toEqual({ ok: false, reason: "unsupported_type" });
  });

  it("rejects a file disguised with a JPEG-like extension but non-image bytes (a spoofed File.type would not catch this)", () => {
    const fakeBytes = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    expect(validatePractitionerPhotoBytes(fakeBytes)).toEqual({ ok: false, reason: "unsupported_type" });
  });

  it("rejects an empty file", () => {
    expect(validatePractitionerPhotoBytes(new Uint8Array(0))).toEqual({ ok: false, reason: "unsupported_type" });
  });

  it("rejects a file over the 5MB limit even with a valid signature", () => {
    const oversized = new Uint8Array(MAX_PRACTITIONER_PHOTO_BYTES + 1);
    oversized.set(JPEG_HEADER);
    expect(validatePractitionerPhotoBytes(oversized)).toEqual({ ok: false, reason: "too_large" });
  });

  it("accepts a file right at the size limit", () => {
    const atLimit = new Uint8Array(MAX_PRACTITIONER_PHOTO_BYTES);
    atLimit.set(JPEG_HEADER);
    expect(validatePractitionerPhotoBytes(atLimit).ok).toBe(true);
  });
});

describe("extractPractitionerPhotoStoragePath", () => {
  it("extracts the storage path from a real getPublicUrl()-shaped URL", () => {
    const url = "https://rdyocbshohlmkxtmauri.supabase.co/storage/v1/object/public/practitioner-photos/biz-1/res-1/abc.jpg";
    expect(extractPractitionerPhotoStoragePath(url)).toBe("biz-1/res-1/abc.jpg");
  });

  it("returns null for a pre-upload-pipeline pasted external URL that isn't one of our own storage objects", () => {
    expect(extractPractitionerPhotoStoragePath("https://example.com/some-photo.jpg")).toBeNull();
  });

  it("returns null for an empty string", () => {
    expect(extractPractitionerPhotoStoragePath("")).toBeNull();
  });
});
