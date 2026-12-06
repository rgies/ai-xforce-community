/**
 * Installationsspezifische öffentliche Adresse. Sie darf weder aus einer fremden
 * Host-Header-Angabe abgeleitet noch als Kundendomain im Produkt festgelegt werden.
 */
export function getPortalBaseUrl(): string {
  const value = process.env.BETTER_AUTH_URL;
  if (!value) throw new Error("BETTER_AUTH_URL muss für jede Installation gesetzt sein.");
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error("BETTER_AUTH_URL ist keine gültige URL."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (url.protocol === "http:" && local)) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("BETTER_AUTH_URL muss eine HTTPS-Origin ohne Pfad sein (HTTP nur localhost).");
  }
  return url.origin;
}
