"use client";
/** Profilbild ändern (Personalakte): eine Auswahlreihe aus eigenem Upload und KI-Vorschlägen.
 * KI-Bilder entstehen erst auf Klick (n8n `personnel-avatar`); übernommen wird über den bestehenden Upload-Weg (`publishAvatar`). */
import {useEffect,useId,useRef,useState,type DragEvent} from "react";
import {avatarStyles,avatarStyleLabels,MAX_AVATAR_INSTRUCTION,MAX_AVATAR_VARIANTS,type AvatarStyle} from "@/lib/personnel-avatar";
import {MAX_AVATAR_SOURCE_BYTES} from "@/lib/avatar-policy";
import "./avatar-dialog.css";

type Selection={kind:"upload"}|{kind:"ai";index:number}|null;
const ACCEPT=["image/jpeg","image/png","image/webp"];

export function AvatarDialog({name,generate,onAccept,onClose}:{
  name:string;
  generate:(style:AvatarStyle,instruction:string,signal:AbortSignal)=>Promise<string[]>;
  onAccept:(choice:{file:File;zoom:number}|{dataUrl:string})=>Promise<boolean>;
  onClose:()=>void;
}){
  const ref=useRef<HTMLDialogElement>(null),abort=useRef<AbortController|null>(null),titleId=useId();
  const [upload,setUpload]=useState<{file:File;url:string}|null>(null),[zoom,setZoom]=useState(100);
  const [images,setImages]=useState<string[]>([]),[generating,setGenerating]=useState(false);
  const [style,setStyle]=useState<AvatarStyle>("team"),[instruction,setInstruction]=useState("");
  const [selected,setSelected]=useState<Selection>(null),[error,setError]=useState(""),[saving,setSaving]=useState(false);
  useEffect(()=>{const dialog=ref.current;if(!dialog)return;const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.showModal();return()=>{dialog.close();abort.current?.abort();if(previous?.isConnected)previous.focus();};},[]);
  useEffect(()=>()=>{if(upload)URL.revokeObjectURL(upload.url);},[upload]);
  const busy=generating||saving;
  function close(){if(saving)return;onClose();}
  function takeFile(file?:File|null){
    if(!file||saving)return;
    if(!ACCEPT.includes(file.type)){setError("Bitte JPG, PNG oder WebP wählen.");return;}
    if(!file.size||file.size>MAX_AVATAR_SOURCE_BYTES){setError("Das Bild darf maximal 5 MB groß sein.");return;}
    setError("");setZoom(100);setUpload({file,url:URL.createObjectURL(file)});setSelected({kind:"upload"});
  }
  async function run(){
    if(busy)return;
    const controller=new AbortController();abort.current=controller;
    setGenerating(true);setError("");setSelected(s=>s?.kind==="ai"?null:s);setImages([]);
    try{const next=await generate(style,instruction.trim(),controller.signal);if(!controller.signal.aborted){setImages(next);setSelected(s=>s?.kind==="upload"?s:{kind:"ai",index:0});}}
    catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Die Bildgenerierung ist fehlgeschlagen.");}
    finally{if(abort.current===controller){abort.current=null;setGenerating(false);}}
  }
  async function accept(){
    if(!selected||busy)return;
    const choice=selected.kind==="upload"?(upload?{file:upload.file,zoom:zoom/100}:null):images[selected.index]?{dataUrl:images[selected.index]}:null;
    if(!choice)return;
    setSaving(true);setError("");
    try{if(await onAccept(choice))onClose();}
    finally{setSaving(false);}
  }
  const onDrop=(e:DragEvent)=>{e.preventDefault();takeFile(e.dataTransfer.files?.[0]);};
  const slots=Array.from({length:MAX_AVATAR_VARIANTS},(_,i)=>images[i]??null);
  const canAccept=!!selected&&!busy&&(selected.kind==="upload"?!!upload:!!images[selected.index]);
  return <dialog ref={ref} className="avatar-dialog" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();close();}} onDragOver={e=>e.preventDefault()} onDrop={onDrop}>
    <div className="avatar-dialog-head"><div><h2 id={titleId}>Profilbild ändern</h2><p>Eigenes Bild hochladen oder mit KI aus der Personalakte von {name} erzeugen.</p></div><button type="button" className="avatar-dialog-close" aria-label="Dialog schließen" disabled={saving} onClick={close}>×</button></div>
    <div className="avatar-dialog-grid">
      <div className="avatar-tile">
        {upload?<button type="button" className={"avatar-tile-pick"+(selected?.kind==="upload"?" on":"")} aria-pressed={selected?.kind==="upload"} aria-label="Eigenes Bild wählen" disabled={saving} onClick={()=>setSelected({kind:"upload"})}><span className="avatar-tile-frame"><img src={upload.url} alt="" style={{transform:`scale(${zoom/100})`}}/></span></button>
          :<label className="avatar-tile-upload"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg><span>Hochladen</span><input type="file" accept={ACCEPT.join(",")} disabled={saving} onChange={e=>{takeFile(e.target.files?.[0]);e.target.value="";}}/></label>}
        <small>Eigenes Bild</small>
      </div>
      {slots.map((src,i)=><div className="avatar-tile" key={i}>
        {src?<button type="button" className={"avatar-tile-pick"+(selected?.kind==="ai"&&selected.index===i?" on":"")} aria-pressed={selected?.kind==="ai"&&selected.index===i} aria-label={"KI-Vorschlag "+(i+1)+" wählen"} disabled={saving} onClick={()=>setSelected({kind:"ai",index:i})}><span className="avatar-tile-frame"><img src={src} alt=""/></span></button>
          :<span className={"avatar-tile-empty"+(generating?" loading":"")} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"/></svg></span>}
        <small>KI {i+1}</small>
      </div>)}
    </div>
    {selected?.kind==="upload"&&upload&&<div className="avatar-dialog-zoom"><label htmlFor={titleId+"-zoom"}>Zuschnitt</label><input id={titleId+"-zoom"} type="range" min={100} max={250} value={zoom} disabled={saving} onChange={e=>setZoom(Number(e.target.value))}/><button type="button" className="link-button" disabled={saving} onClick={()=>{setUpload(null);setSelected(images.length?{kind:"ai",index:0}:null);}}>Anderes Bild</button></div>}
    <section className="avatar-dialog-ai" aria-label="Mit KI erzeugen">
      <div className="avatar-dialog-ai-head"><strong>Mit KI erzeugen</strong><div className="avatar-dialog-styles" role="radiogroup" aria-label="Stil">{avatarStyles.map(s=><button key={s} type="button" role="radio" aria-checked={style===s} className={style===s?"on":""} disabled={busy} onClick={()=>setStyle(s)}>{avatarStyleLabels[s]}</button>)}</div></div>
      <div className="avatar-dialog-ai-row"><textarea rows={2} maxLength={MAX_AVATAR_INSTRUCTION} aria-label="Anweisung (optional)" placeholder="Anweisung (optional), z. B. „Brille, kurze dunkle Haare, Hintergrund in Petrol“" value={instruction} disabled={busy} onChange={e=>setInstruction(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();void run();}}}/>
        <button type="button" className="secondary" disabled={busy} onClick={()=>void run()}>{generating?"Generiere …":images.length?"Neu generieren":MAX_AVATAR_VARIANTS+" Varianten generieren"}</button></div>
      <small>Bilder entstehen erst auf Klick und kosten je Lauf Modellguthaben. Team-Stil ist der einheitliche Look aller KI-Mitarbeiter. Neu generieren ersetzt nur die KI-Vorschläge.</small>
    </section>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="avatar-dialog-foot"><small>Bild auch direkt in dieses Fenster ziehen.</small><span><button type="button" className="secondary" disabled={saving} onClick={close}>Abbrechen</button><button type="button" disabled={!canAccept} onClick={()=>void accept()}>{saving?"Speichert …":"Übernehmen"}</button></span></div>
  </dialog>;
}
