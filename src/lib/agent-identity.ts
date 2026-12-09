/** Visuelle Identität einer Personalakte: Farbkennung und persönliches Symbol (UI-03). */
export const identityColors = [
  "#e68a40","#e9a93b","#e3c443","#b5c95a","#78a957","#3c9a6a","#2f9a8f","#30a3b8","#4a9bd9","#3f74c4","#4f5fb0","#7a52b3",
  "#9a6bc7","#b5609f","#d9668f","#d9584f","#b27556","#a3845a","#c7b8a5","#97a3b1","#677589","#34465e","#1f2a3a","#ead9c3",
] as const;
/** Bisher gespeicherte Farbnamen bleiben gültig und werden für die Anzeige abgebildet. */
const legacyColors: Record<string,string> = {blue:"#4a9bd9",green:"#3c9a6a",yellow:"#e3c443",purple:"#7a52b3",red:"#d9584f",pink:"#d9668f",brown:"#b27556",orange:"#e68a40",gray:"#97a3b1",grey:"#97a3b1",teal:"#2f9a8f",black:"#1f2a3a"};
export const validHexColor = (v:unknown):boolean => typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v);
/** Anzeigefarbe oder null (keine bzw. unbekannte Kennung). */
export function displayColor(value:string):string|null{
  const v=value.trim();
  if(validHexColor(v))return v.toLowerCase();
  return legacyColors[v.toLowerCase()]??null;
}
const segmenter = typeof Intl!=="undefined"&&"Segmenter" in Intl?new Intl.Segmenter("de",{granularity:"grapheme"}):null;
/** Leer oder genau ein Graphem (Emoji inkl. Hautton/ZWJ-Sequenz), höchstens 16 UTF-16-Einheiten wie in n8n. */
export function validSymbol(v:unknown):v is string{
  if(typeof v!=="string")return false;
  if(v==="")return true;
  if(v.length>16||/[\u0000-\u001f\u007f\s]/.test(v))return false;
  return segmenter?[...segmenter.segment(v)].length===1:[...v].length<=8;
}
