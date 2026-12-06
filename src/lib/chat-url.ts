import { defaultUrlTransform } from "react-markdown";

/** Only allow Apple Mail deep links to a single RFC Message-ID, in addition
 * to react-markdown's existing safe URL policy. Never navigate automatically. */
export function chatUrlTransform(url: string, key: string): string {
  if (key === "href" && /^message:\/\/%3c(?:[a-z0-9._~!$&'*+=@-]|%[0-9a-f]{2})+%3e$/i.test(url)) {
    try {
      const id = decodeURIComponent(url.slice("message://".length));
      if (/^<[^<>\s@\x00-\x1f\x7f]+@[^<>\s@\x00-\x1f\x7f]+>$/.test(id)) return url;
    } catch {
      // Invalid percent encoding: fall through to the default deny policy.
    }
  }
  return defaultUrlTransform(url);
}
