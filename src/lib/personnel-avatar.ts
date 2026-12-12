/** KI-Profilbild in der Personalakte: Anfrage an die n8n-Fassade `personnel-avatar` und geprüfte Antwort.
 * n8n erzeugt nur Vorschläge und schreibt nichts; übernommen wird ein Bild ausschließlich über `publishAvatar`. */
import {displayColor} from "@/lib/agent-identity";
import type {AgentDna} from "@/lib/agent-dna";

export const avatarStyles=["team","photo","illustration"] as const;
export type AvatarStyle=typeof avatarStyles[number];
export const avatarStyleLabels:Record<AvatarStyle,string>={team:"Team-Stil",photo:"Fotorealistisch",illustration:"Illustration"};
export const MAX_AVATAR_INSTRUCTION=500;
export const MAX_AVATAR_VARIANTS=4;
/** Obergrenze je Bild (Data-URL-Zeichen); 1024er JPEG liegen deutlich darunter. */
export const MAX_GENERATED_AVATAR_CHARS=4_000_000;

export type AvatarChoice={style:AvatarStyle;instruction:string};
export type AvatarPerson={name:string;jobTitle:string;summary:string;color:string;communication:AgentDna["communication"]["primary"]|null};
export type AvatarRequest={version:1;style:AvatarStyle;instruction:string;person:AvatarPerson};

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const multi=(s:string)=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);

/** Browseranfrage `{style,instruction}`; die Personendaten setzt der Server aus der Personalakte. */
export function normalizeAvatarChoice(x:unknown):AvatarChoice{
  if(!object(x)||Object.keys(x).sort().join(",")!=="instruction,style"||!avatarStyles.includes(x.style as AvatarStyle))throw Error("Ungültige Bildanfrage.");
  if(typeof x.instruction!=="string"||x.instruction.length>MAX_AVATAR_INSTRUCTION||!multi(x.instruction))throw Error("Ungültige Anweisung.");
  return {style:x.style as AvatarStyle,instruction:x.instruction.trim()};
}

export function avatarRequest(choice:AvatarChoice,p:{profile:{name:string;jobTitle:string;summary:string;color:string};dna:AgentDna|null}):AvatarRequest{
  const cut=(s:string,n:number)=>s.trim().slice(0,n);
  return {version:1,style:choice.style,instruction:choice.instruction,person:{
    name:cut(p.profile.name,100),jobTitle:cut(p.profile.jobTitle.replace(/[\u0000-\u001f\u007f]/g," "),120),summary:cut(p.profile.summary,1000),
    color:displayColor(p.profile.color)??"",communication:p.dna?.communication.primary??null,
  }};
}

/** Antwort `{version:1,images}` mit 1–4 JPEG-Data-URLs; wirft bei jeder Abweichung. */
export function parseAvatarImages(x:unknown):string[]{
  if(!object(x)||x.version!==1||!Array.isArray(x.images)||!x.images.length||x.images.length>MAX_AVATAR_VARIANTS)throw Error("Ungültige Bildantwort.");
  for(const image of x.images){
    if(typeof image!=="string"||!image.startsWith("data:image/jpeg;base64,/9j/")||image.length>MAX_GENERATED_AVATAR_CHARS)throw Error("Ungültige Bildantwort.");
    const b64=image.slice("data:image/jpeg;base64,".length);
    if(b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))throw Error("Ungültige Bildantwort.");
  }
  return x.images.slice() as string[];
}

/** Data-URL eines Vorschlags als Datei, damit er denselben Zuschnitt wie ein Upload durchläuft. */
export function avatarFileFromDataUrl(dataUrl:string):File{
  const binary=atob(dataUrl.slice(dataUrl.indexOf(",")+1));
  return new File([Uint8Array.from(binary,c=>c.charCodeAt(0))],"ki-profilbild.jpg",{type:"image/jpeg"});
}
