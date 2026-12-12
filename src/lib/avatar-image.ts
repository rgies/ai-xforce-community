import {AVATAR_SIZE,MAX_AVATAR_SOURCE_BYTES,MAX_AVATAR_BYTES} from "@/lib/avatar-policy";

/** Quadratischer, mittiger Ausschnitt; `zoom` (1–2,5) verkleinert den Ausschnitt um die Bildmitte wie die Vorschau im Dialog. */
export async function normalizeAvatar(file:File,zoom=1):Promise<Blob>{
  if (!["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("Bitte JPG, PNG oder WebP wählen.");
  if (!file.size || file.size>MAX_AVATAR_SOURCE_BYTES) throw Error("Das Bild darf maximal 5 MB groß sein.");
  const url=URL.createObjectURL(file);
  try {
    const img=new Image();
    img.src=url;
    await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight;
    if (!w||!h||w*h>25_000_000) throw Error("Die Bildauflösung ist zu groß.");
    const scale=Number.isFinite(zoom)?Math.min(2.5,Math.max(1,zoom)):1;
    const side=Math.min(w,h)/scale,canvas=document.createElement("canvas");
    canvas.width=canvas.height=AVATAR_SIZE;
    const ctx=canvas.getContext("2d");
    if (!ctx) throw Error("Bildbearbeitung nicht verfügbar.");
    ctx.fillStyle="#ffffff";ctx.fillRect(0,0,AVATAR_SIZE,AVATAR_SIZE);
    ctx.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,AVATAR_SIZE,AVATAR_SIZE);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.84));
    if (!blob||blob.type!=="image/jpeg"||blob.size>MAX_AVATAR_BYTES) throw Error("Bild konnte nicht komprimiert werden.");
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
export async function avatarDataUrl(file:File,zoom=1):Promise<string>{
 const blob=await normalizeAvatar(file,zoom);
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error("Bild konnte nicht gelesen werden."));reader.onload=()=>typeof reader.result==="string"?resolve(reader.result):reject(Error("Bild konnte nicht gelesen werden."));reader.readAsDataURL(blob);});
}
