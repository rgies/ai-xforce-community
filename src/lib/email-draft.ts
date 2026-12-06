export type EmailDraft = { to: string; subject: string; body: string };

export function parseEmailDraft(raw: string): EmailDraft | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { to, subject, body } = value as Record<string, unknown>;
    if (typeof to !== "string" || typeof subject !== "string" || typeof body !== "string" ||
        to.length > 254 || !subject.trim() || subject.length > 998 || !body.trim() ||
        /[\x00-\x1f\x7f]/.test(to + subject) || /\x00/.test(body) ||
        (to.trim() !== "" && !/^[a-z0-9.!#$%&'*+/=?^_~|-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to.trim()))) return null;
    return { to: to.trim(), subject, body };
  } catch { return null; }
}

export function emailDraftMailto(draft: EmailDraft): { href: string; bodyIncluded: boolean } | null {
  try {
    const address = encodeURIComponent(draft.to).replace(/%40/g, "@");
    const base = "mailto:" + address + "?subject=" + encodeURIComponent(draft.subject);
    const full = base + "&body=" + encodeURIComponent(draft.body.replace(/\r\n|\r|\n/g, "\r\n"));
    return full.length <= 8000 ? { href: full, bodyIncluded: true } : { href: base, bodyIncluded: false };
  } catch { return null; }
}
