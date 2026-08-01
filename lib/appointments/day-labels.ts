/**
 * Shared, non-"use client" constant. Originally defined inside
 * availability-form.tsx and re-exported from there -- found via live
 * browser testing (T-007.1) that a plain value exported from a "use
 * client" module breaks when imported into a Server Component (Next's
 * RSC client-boundary serialization does not preserve it as a plain
 * array; accessing it server-side throws "DAY_LABELS.map is not a
 * function"). Moved here so both the Server Component page and the
 * client form component import the same plain module.
 */
export const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
