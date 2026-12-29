/** What people type, made safe to look up: CMS stores names without accents, and Postgres refuses control characters. */
export const typed = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
