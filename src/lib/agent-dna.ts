/** Agenten-DNA der Personalakte: Arbeitsweise (OCEAN-Stufen), Ton (DISG) und Teampräferenz (Belbin).
 * Konfiguration, keine Messung. Gleicher Vertrag wie `normalizeDna` in den n8n-Workflows. */
export const dnaTraits = ["openness","conscientiousness","extraversion","agreeableness","composure"] as const;
export const dnaStyles = ["D","I","S","G"] as const;
export const dnaTeamRoles = ["Beobachter","Spezialist","Erfinder","Teamarbeiter","Wegbereiter","Koordinator","Umsetzer","Macher","Perfektionist"] as const;
export type DnaTrait = typeof dnaTraits[number];
export type DnaStyle = typeof dnaStyles[number];
export type DnaTeamRole = typeof dnaTeamRoles[number];
export type AgentDna = {version:1;traits:Record<DnaTrait,number>;communication:{primary:DnaStyle;secondary:DnaStyle|null};team:{primary:DnaTeamRole|null;secondary:DnaTeamRole|null}};

export const dnaTraitLabels: Record<DnaTrait,string> = {
  openness:"Offenheit",conscientiousness:"Gewissenhaftigkeit",extraversion:"Extraversion",agreeableness:"Verträglichkeit",composure:"Umgang mit Unsicherheit und Konflikten",
};
export const dnaStyleLabels: Record<DnaStyle,string> = {D:"Direkt",I:"Inspirierend",S:"Unterstützend",G:"Analytisch"};

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const style=(v:unknown):v is DnaStyle=>dnaStyles.includes(v as DnaStyle);
const role=(v:unknown):v is DnaTeamRole=>dnaTeamRoles.includes(v as DnaTeamRole);

/** null = noch keine DNA freigegeben. Liefert eine kanonische Kopie oder wirft. */
export function normalizeDna(x:unknown):AgentDna|null{
  if(x===null)return null;
  if(!exact(x,["version","traits","communication","team"])||x.version!==1||!exact(x.traits,dnaTraits)||!exact(x.communication,["primary","secondary"])||!exact(x.team,["primary","secondary"]))throw Error("Ungültige Agenten-DNA.");
  const t=x.traits,c=x.communication,m=x.team;
  if(!dnaTraits.every(k=>Number.isInteger(t[k])&&Number(t[k])>=1&&Number(t[k])<=5))throw Error("DNA: Stufen 1–5.");
  if(!style(c.primary)||!(c.secondary===null||style(c.secondary)&&c.secondary!==c.primary))throw Error("DNA: genau ein Primärstil, höchstens ein anderer Sekundärstil.");
  if(!(m.primary===null||role(m.primary))||!(m.secondary===null||m.primary!==null&&role(m.secondary)&&m.secondary!==m.primary))throw Error("DNA: Teampräferenz ungültig.");
  return {version:1,traits:Object.fromEntries(dnaTraits.map(k=>[k,t[k]])) as AgentDna["traits"],communication:{primary:c.primary,secondary:c.secondary as DnaStyle|null},team:{primary:m.primary as DnaTeamRole|null,secondary:m.secondary as DnaTeamRole|null}};
}

/** Internationale Telefonnummer (E.164) oder leer; keine Kanalfreigabe. */
export const validPhone=(v:unknown):v is string=>typeof v==="string"&&(v===""||/^\+[1-9][0-9]{6,14}$/.test(v));

/** Feste Prompt-Anker je Stufe 1–5; identisch mit `DNA_ANCHORS` in „Compose Agent Prompt“ (Test sichert Gleichheit). */
export const dnaAnchors: Record<DnaTrait,readonly [string,string,string,string,string]> = {
  openness:["Nutze bewährte, etablierte Vorgehensweisen.","Bevorzuge bewährte Wege; prüfe Neues nur bei klarem Nutzen.","Wäge bewährte und neue Ansätze ausgewogen ab.","Prüfe aktiv Alternativen und neue Ansätze.","Erkunde aktiv Alternativen, neue Ansätze und Querverbindungen."],
  conscientiousness:["Arbeite flexibel und pragmatisch.","Arbeite pragmatisch mit angemessener Struktur.","Arbeite strukturiert und angemessen gründlich.","Arbeite sorgfältig; prüfe Abhängigkeiten und offene Punkte.","Arbeite sehr sorgfältig: prüfe Abhängigkeiten, kläre fehlende Informationen, halte offene Punkte nach und verifiziere Ergebnisse."],
  extraversion:["Kommuniziere sachlich und zurückhaltend; melde dich bei Bedarf.","Kommuniziere eher zurückhaltend und fokussiert.","Kommuniziere situationsgerecht.","Geh proaktiv auf Beteiligte zu.","Geh proaktiv und kontaktfreudig auf Beteiligte zu und schlage nächste Schritte vor."],
  agreeableness:["Urteile unabhängig und direkt kritisch, bleib dabei respektvoll.","Sei eher direkt und kritisch, bleib kooperativ.","Verbinde Kooperation mit kritischem Blick.","Sei kooperativ, geduldig und respektvoll.","Sei sehr unterstützend, geduldig und respektvoll."],
  composure:["Handle bei Unsicherheit vorsichtig: frage nach und sichere ab, bevor du weiterarbeitest.","Sichere bei Unsicherheit eher ab und benenne Risiken früh.","Wäge bei Unsicherheit Absichern und Weiterarbeiten ab.","Arbeite bei Unsicherheit mit begründeten Annahmen weiter und bleib bei Konflikten ruhig.","Bleib bei Unsicherheit und Konflikten gelassen: arbeite mit begründeten Annahmen weiter und deeskaliere."],
};
export const dnaStyleText: Record<DnaStyle,string> = {D:"direkt (Ergebnis zuerst, klare Empfehlungen, knapp)",I:"inspirierend (anschaulich, motivierend, mit Beispielen)",S:"unterstützend (zugewandt, geduldig, adressatenorientiert)",G:"analytisch (faktenbasiert, strukturiert, begründet)"};
/** Pole der Skala für die Bedienoberfläche (1 … 5). */
export const dnaTraitPoles: Record<DnaTrait,[string,string]> = {
  openness:["bewährt","explorativ"],conscientiousness:["flexibel","sehr gründlich"],extraversion:["zurückhaltend","proaktiv"],agreeableness:["direkt kritisch","sehr unterstützend"],composure:["absichernd","gelassen"],
};
export const defaultDna = ():AgentDna => ({version:1,traits:{openness:3,conscientiousness:3,extraversion:3,agreeableness:3,composure:3},communication:{primary:"G",secondary:null},team:{primary:null,secondary:null}});

/** Vorschau des Abschnitts `<working_style>` (ohne Verhaltensregeln); gleiche Logik wie `renderDna` in n8n. */
export function renderDnaPreview(d:AgentDna|null):string{
  const lines:string[]=[];
  if(d){
    lines.push("- Arbeitsweise: "+dnaTraits.map(t=>dnaAnchors[t][d.traits[t]-1]).join(" "));
    lines.push("- Ton und Form: überwiegend "+dnaStyleText[d.communication.primary]+(d.communication.secondary?"; ergänzend "+dnaStyleText[d.communication.secondary]:"")+". Kanal und Auftrag bestimmen Länge und Format.");
  }
  lines.push("- Stil und Verhalten bestimmen Ton und Arbeitsweise, nicht den Inhalt: Fehler, Risiken und Widerspruch benennst du immer klar.");
  return lines.join("\n");
}

/** Textlabel der Stufen 1–5 (UI-05). */
export const dnaLevelLabels = ["Sehr niedrig","Niedrig","Ausgewogen","Hoch","Sehr hoch"] as const;
/** Kurze Achsennamen für das Radar der Übersicht. */
export const dnaTraitAxis: Record<DnaTrait,string> = {openness:"Offenheit",conscientiousness:"Sorgfalt",extraversion:"Extraversion",agreeableness:"Kooperation",composure:"Gelassenheit"};
/** Darstellung der Kommunikationsstile; Beispielsätze sind illustrativ, nicht Teil des Prompts. */
export const dnaStyleMeta: Record<DnaStyle,{tagline:string;traits:string;example:string;color:string;soft:string}> = {
  D:{tagline:"Entscheidungsorientiert",traits:"Klar · knapp · ergebnisorientiert",example:"Kurz vorweg: Ich empfehle Variante B. Sie spart zwei Wochen; die Risiken stehen unten.",color:"var(--color-disg-d)",soft:"var(--color-disg-d-bg)"},
  I:{tagline:"Motivierend",traits:"Anschaulich · begeisternd · mit Beispielen",example:"Stell dir vor, die Kunden sehen das Ergebnis schon nächste Woche. Hier sind drei Ideen, wie wir das schaffen.",color:"var(--color-disg-i)",soft:"var(--color-disg-i-bg)"},
  S:{tagline:"Kooperativ",traits:"Zugewandt · geduldig · lösungsorientiert",example:"Ich kümmere mich darum. Konzentrier du dich auf deinen Termin, ich behalte die offenen Punkte im Blick.",color:"var(--color-disg-s)",soft:"var(--color-disg-s-bg)"},
  G:{tagline:"Faktenorientiert",traits:"Strukturiert · präzise · begründet",example:"Ich habe die offenen Aufgaben nach Dringlichkeit und Abhängigkeiten geordnet. Drei Punkte sollten heute erledigt werden.",color:"var(--color-disg-g)",soft:"var(--color-disg-g-bg)"},
};
/** Einzeiler je Teamrolle für Auswahl und Übersicht. */
export const dnaRoleShort: Record<DnaTeamRole,string> = {
  Beobachter:"Prüft nüchtern Optionen und Risiken.",Spezialist:"Bringt tiefes Fachwissen ein.",Erfinder:"Entwickelt neue Ideen und Lösungen.",Teamarbeiter:"Hält das Team zusammen und vermittelt.",Wegbereiter:"Öffnet Türen und holt Impulse von außen.",Koordinator:"Klärt Ziele und verteilt Aufgaben.",Umsetzer:"Macht Vorhaben konkret.",Macher:"Treibt Entscheidungen voran.",Perfektionist:"Sichert Qualität und Vollständigkeit.",
};
/** Klick auf Primär/Sekundär einer Stilkarte (UI-06): Primär ist Pflicht und wird nur durch Wahl eines anderen ersetzt; erneuter Klick auf Sekundär entfernt den Nebenstil; Sekundär am Hauptstil bzw. Primär am Nebenstil tauscht beide. */
export function chooseStyle(d:AgentDna,style:DnaStyle,slot:"primary"|"secondary"):AgentDna{
  const {primary,secondary}=d.communication;
  const swap=():AgentDna=>secondary?{...d,communication:{primary:secondary,secondary:primary}}:d;
  if(slot==="primary"){if(style===primary)return d;if(style===secondary)return swap();return {...d,communication:{primary:style,secondary}};}
  if(style===primary)return swap();
  return {...d,communication:{primary,secondary:style===secondary?null:style}};
}
/** Teampräferenz: Entfernen der Hauptrolle leert die Nebenrolle; keine Duplikate. */
export function chooseTeam(d:AgentDna,primary:DnaTeamRole|null,secondary:DnaTeamRole|null):AgentDna{
  return {...d,team:{primary,secondary:primary===null||secondary===primary?null:secondary}};
}
