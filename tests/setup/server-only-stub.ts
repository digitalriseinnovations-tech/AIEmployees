// Vitest runs modules in a plain Node environment, not Next.js's
// "react-server" condition -- importing the real `server-only` package
// directly throws ("This module cannot be imported from a Client
// Component module"), even though every actual caller here IS
// server-only. vitest.config.ts aliases `server-only` to this no-op stub
// for tests only; the real package (and its real guard) is still what
// ships in the Next.js build.
export {};
