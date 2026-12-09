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
