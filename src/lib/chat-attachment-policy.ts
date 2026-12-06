export const MAX_CHAT_FILES = 10;
export const MAX_CHAT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_CHAT_TOTAL_BYTES = 50 * 1024 * 1024;
export const MAX_CHAT_TEXT_CHARS = 40_000;
export const CHAT_FILE_ACCEPT = ".pdf,.docx,.xlsx,.jpg,.jpeg,.png,.txt,.md,.csv";
export type ChatAttachmentMeta = { id: string; name: string; mimeType: string; size: number; storage?: "smart"; smartExpiresAt?: string };
export type ChatAttachmentInput = ChatAttachmentMeta & { data: Buffer; text?: string };
const fileTypes: Record<string,string> = {
  pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",
  txt:"text/plain",md:"text/markdown",csv:"text/csv",
  docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export function chatFileType(name:string):string|undefined {
  const ext=name.includes(".")?name.split(".").pop()!.toLowerCase():"";
  return Object.hasOwn(fileTypes,ext)?fileTypes[ext]:undefined;
}
export function chatFileError(files:readonly Pick<File,"name"|"size">[]):string|null {
  if(files.length>MAX_CHAT_FILES)return "Maximal 10 Dateien pro Nachricht.";
  let total=0;
  for(const f of files){
    if(!f.name||f.name.length>200||/[\u0000-\u001f\u007f/\\]/.test(f.name)||!chatFileType(f.name))return "Dateiformat oder Dateiname nicht unterstützt.";
    if(!Number.isSafeInteger(f.size)||f.size<1||f.size>MAX_CHAT_FILE_BYTES)return "Dateien müssen zwischen 1 Byte und 20 MB groß sein.";
    total+=f.size;
  }
  return total>MAX_CHAT_TOTAL_BYTES?"Maximal 50 MB insgesamt.":null;
}
export function chatFileSize(bytes:number){
  return bytes>=1024*1024?(bytes/(1024*1024)).toFixed(1)+" MB":Math.max(1,Math.ceil(bytes/1024))+" KB";
}

export function isChatImage(mimeType:string){return mimeType==="image/png"||mimeType==="image/jpeg";}

/** Display only: the original agent answer stays stored for internal reference. */
export function presentSmartAssetReferences(text:string,verifiedIds:readonly string[]=[]):string {
  const verified=new Set(verifiedIds.map(id=>id.toLowerCase()));
  return text.replace(/\basset:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?![a-z0-9_-])/gi,(_match,id:string)=>verified.has(id.toLowerCase())?"siehe Dateianhang":"Dateireferenz nicht als Anhang verfügbar");
}
export function chatAttachmentRetentionHint(file:ChatAttachmentMeta):string|undefined {
  if(file.storage!=="smart")return undefined;
  const date=file.smartExpiresAt?Date.parse(file.smartExpiresAt):NaN;
  return Number.isFinite(date)?"Temporäre Datei. Bei Speicherung bestätigte Aufbewahrung bis "+new Date(date).toLocaleDateString("de-DE",{timeZone:"UTC"})+" (UTC); Abrufe können die Frist verlängern.":"Temporäre Datei; die Aufbewahrungsfrist kann sich bei Abruf verlängern.";
}
