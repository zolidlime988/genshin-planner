export function parseAppOrigin(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== value) return null;
    // Vite treats a leading dot as permission for every subdomain.
    if (url.hostname.startsWith(".") || url.hostname.includes("*")) return null;
    return url;
  } catch {
    return null;
  }
}
