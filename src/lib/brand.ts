export const DEFAULT_BRAND_LABEL = "AI WORKFORCE";

/** Optionale Installationskennung über der Wortmarke (Runtime, kein Build-Wert). */
export function brandLabel(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.PORTAL_BRAND_LABEL?.trim();
  return value && value.length <= 60 && !/[\u0000-\u001f]/.test(value) ? value : DEFAULT_BRAND_LABEL;
}
