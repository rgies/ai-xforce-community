/** Autonomiestufen der AI-Workforce (Autonomy Gate). Stufe 2 gilt, wenn weder Aufgabe noch Personalakte eine Stufe setzen. */
export const DEFAULT_AUTONOMY = 2;
export const AUTONOMY_LEVELS = [
  { level: 1, name: "Beobachten", description: "Liest nur. Änderungen im System und Wirkung nach außen sind gesperrt." },
  { level: 2, name: "Vorbereiten", description: "Liest frei, fragt vor Änderungen im System. Wirkung nach außen ist gesperrt." },
  { level: 3, name: "Ausführen mit Freigabe", description: "Liest frei, fragt vor jeder Änderung im System und vor jeder Wirkung nach außen." },
  { level: 4, name: "Freigabe bei Außenwirkung", description: "Arbeitet im System frei, fragt vor jeder Wirkung nach außen, etwa E-Mail oder LinkedIn." },
  { level: 5, name: "Vollautonom", description: "Handelt ohne Rückfrage, auch nach außen." },
] as const;
export const validAutonomy = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;
export const autonomyName = (level: number) => AUTONOMY_LEVELS.find(l => l.level === level)?.name ?? "";
export const autonomyLabel = (level: number) => "Stufe " + level + " · " + autonomyName(level);
