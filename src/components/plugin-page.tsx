"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {Fragment,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {ConfirmDialog} from "@/components/confirm-dialog";
import {Glyph} from "@/components/plugin-glyph";
import {PluginReader} from "@/components/plugin-reader";
import {HandedOver,HandoverWindow,LinkedPanel,startTask,useLinkedTasks,type LinkedTasks} from "@/components/plugin-tasks";
import {initials} from "@/lib/avatar-policy";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import type {TaskLevel} from "@/lib/task-access-policy";
import {emailDraftMailto} from "@/lib/email-draft";
import {pluginHref,type PluginNavItem} from "@/lib/plugin-access-policy";
import {handoverDraft,splitAgenda,type LinkedStep} from "@/lib/plugin-tasks";
import type {Task} from "@/lib/task-contract";
import {checkedValues,parsePluginPage,parsePluginTarget,pluginPortalLinks,placedForms,type AgendaItem,type FormField,type PluginPage,type PluginSection,type PluginTarget,type PluginView,type Tone} from "@/lib/plugins";
import "./plugins.css";

const chip=(tone:Tone|undefined)=>"plugin-chip "+(tone==="ok"?"ok":tone==="warn"?"warn":tone==="error"?"error":"neutral");

function Field({field,value,onChange,rows=6}:{field:FormField;value:string;onChange:(v:string)=>void;rows?:number}){
  const half=field.half?"half":undefined;
  const [fileName,setFileName]=useState("");const [fileError,setFileError]=useState("");
  if(field.type==="select")return <label className={half}>{field.label}<select value={value} required={field.required} onChange={e=>onChange(e.target.value)}><option value="">Bitte wählen</option>{field.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>{field.help&&<small>{field.help}</small>}</label>;
  if(field.type==="checks"){
    const chosen=checkedValues(value)??[],full=field.max!==undefined&&chosen.length>=field.max;
    return <fieldset className="plugin-checks"><legend>{field.label}</legend><div>{field.options?.map((o,i)=>{const on=chosen.includes(o.value);
      return <label key={o.value}><input type="checkbox" checked={on} disabled={!on&&full} required={field.required&&!chosen.length&&!i} onChange={()=>onChange(JSON.stringify(on?chosen.filter(x=>x!==o.value):[...chosen,o.value]))}/><span>{o.label}</span></label>;})}</div>
      {field.help&&<small>{field.help}</small>}</fieldset>;
  }
  if(field.type==="file")return <label className={half}>{field.label}<input type="file" accept={field.accept} required={field.required} onChange={async e=>{
      const f=e.target.files?.[0];setFileError("");setFileName("");onChange("");if(!f)return;
      if(f.size>(field.maxBytes??16384)){setFileError("Datei zu groß.");return;}
      onChange(await f.text());setFileName(f.name);}}/>
    {fileName&&<small>{fileName} ausgewählt · wird nur an n8n übertragen</small>}{fileError&&<small className="error">{fileError}</small>}{field.help&&<small>{field.help}</small>}</label>;
  // Geheimnis (API-Schlüssel): maskiert, ohne Vorbelegung und ohne Autovervollständigung; geht nur an n8n.
  if(field.type==="secret")return <label className={half}>{field.label}<input type="password" autoComplete="new-password" spellCheck={false} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
  if(field.type==="textarea")return <label className={half}>{field.label}<textarea rows={rows} maxLength={4000} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
  return <label className={half}>{field.label}<input type={field.type} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
}

function Links({links}:{links:{label:string;url:string}[]}){
  return links.length?<p className="plugin-links">{links.map(l=><a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>)}</p>:null;
}

/** Kürzel mit fester Farbe je Name: dieselbe Firma sieht überall gleich aus. */
function Tile({name,round,size}:{name:string;round?:boolean;size?:"lg"}){
  const tint=[...name].reduce((n,c)=>(n*31+c.charCodeAt(0))%5,7);
  return <span className={"plugin-tile"+(round?" round":"")+(size?" "+size:"")} data-tint={tint} aria-hidden="true">{initials(name)}</span>;
}
function Copy({item}:{item:{label:string;value:string;icon?:unknown}}){
  const [copied,setCopied]=useState(false),copy=()=>{void navigator.clipboard?.writeText(item.value);setCopied(true);};
  return item.icon?<button type="button" className="plugin-copy" aria-label={item.label+(copied?" kopiert":" kopieren")} onClick={copy}><Glyph name={copied?"check":"copy"} size={17}/></button>
    :<button type="button" className="secondary small" onClick={copy}>{copied?"Kopiert":"Kopieren"}</button>;
}

/** Mit „view“ öffnet sich nur ein Fenster zum Lesen; die Seite wird weder gesperrt noch neu geladen. */
type Send=(body:object,how?:{title:string;label:string;danger:boolean}|"view")=>void;
type Href=(target:PluginTarget)=>string|null;
function ViewButton({view,rowId,send}:{view:PluginView;rowId:string;send:Send}){
  return <button type="button" className="plugin-view" aria-haspopup="dialog" onClick={()=>send({action:view.action,rowId},"view")}><Glyph name="mail" size={17}/>{view.label}</button>;
}
/** Aufgaben der Seite; `give` fehlt ohne Recht auf Aufgaben, dann bietet die Liste kein Abgeben an. */
type PageTasks=LinkedTasks&{give?:(item:AgendaItem,note:string)=>void};
type Of<T extends PluginSection["type"]>=Extract<PluginSection,{type:T}>;

/** Zeilenliste, auf Wunsch mit Suche und Statusfilter im Browser; Zeilen können auf einen Eintrag führen oder ihr Formular aus `forms` öffnen. Mit `statusLabel` steht der Status als zweite Spalte. */
function Rows({section,busy,send,href,plain,forms=[]}:{section:Of<"rows">;busy:boolean;send:Send;href:Href;plain?:boolean;forms?:PluginSection[]}){
  const [query,setQuery]=useState(""),[status,setStatus]=useState(""),[editing,setEditing]=useState("");
  const states=[...new Set(section.rows.flatMap(r=>r.status?[r.status]:[]))],hasStatus=states.length>0,label=section.statusLabel??"Status";
  const words=section.search?query.toLocaleLowerCase("de").split(/\s+/).filter(Boolean):[];
  // Ein Status, den es nach einer Aktion nicht mehr gibt, filtert nicht weiter.
  const wanted=section.search&&states.includes(status)?status:"";
  const rows=section.rows.filter(r=>{const all=[...Object.values(r.cells),r.note??"",r.status??""].join(" ").toLocaleLowerCase("de");return (!wanted||r.status===wanted)&&words.every(w=>all.includes(w));});
  type Row=typeof rows[number];type Column=typeof section.columns[number];
  const early=!!section.statusLabel,first=section.columns[0];
  const statusCell=(r:Row)=>hasStatus&&<td className="plugin-cell-status" data-label={label}>{r.status&&(r.progress
    ?<span className="plugin-progress" data-tone={r.tone}><strong>{r.status}</strong><span aria-hidden="true">{Array.from({length:r.progress.max},(_,i)=><i key={i} data-on={i<r.progress!.value||undefined}/>)}</span></span>
    :<span className={chip(r.tone)}>{r.status}</span>)}</td>;
  const cell=(r:Row,c:Column)=>{const v=r.cells[c.key],h=r.hints?.[c.key];
    return <td key={c.key} data-label={c.label} data-empty={!v&&!h||undefined}>{v&&(c.as==="avatar"?<span className="plugin-person" title={v}><Tile name={v} round/><span className="sr-only">{v}</span></span>:c.as==="chip"?<span className={chip(c.tone)}>{v}</span>:<span>{v}</span>)}
      {h&&<small className="plugin-hint" data-tone={h.tone}>{h.icon&&<Glyph name={h.icon} size={14}/>}{h.text}</small>}</td>;};
  const edit=section.edit,buttons=section.actions.length>0||section.rows.some(r=>r.form||r.values),span=section.columns.length+Number(hasStatus)+1;
  const actions=(r:Row)=>{const name=r.cells[first.key],at=section.actions.findIndex(a=>a.danger),list=section.actions.map(a=><button key={a.action} type="button" className={a.danger?"secondary danger small":"secondary small"} disabled={busy}
      onClick={()=>send({action:a.action,rowId:r.id},a.danger?{title:a.label+": "+name,label:a.label,danger:true}:undefined)}>{a.label}</button>);
    // Der Formularknopf steht vor den roten Aktionen.
    const label=r.form?.label??(r.values&&edit?.label);
    if(label)list.splice(at<0?list.length:at,0,<button key="form" type="button" className="secondary small" disabled={busy} aria-expanded={editing===r.id} onClick={()=>setEditing(editing===r.id?"":r.id)}>{label}</button>);
    return list;};
  /** Formular der geöffneten Zeile: ein eigenes aus `forms` oder das gemeinsame der Liste mit den heutigen Werten dieser Zeile. */
  const rowForm=(r:Row):PluginSection|undefined=>r.form?forms.find(f=>f.id===r.form!.section):edit&&r.values
    ?{type:"form",id:section.id+"-edit",title:edit.label+": "+r.cells[first.key],links:[],collapsed:true,submit:edit.submit,fields:edit.fields.map(f=>({...f,default:r.values![f.name]}))}:undefined;
  const sendRow=(r:Row):Send=>r.form?send:(body,c)=>send({...body,rowId:r.id},c);
  return <section className="plugin-section">
    <h2 className={plain?"sr-only":undefined}>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.search&&section.rows.length>0&&<div className="plugin-search">
      <span className="plugin-search-field"><Glyph name="search"/><input type="search" aria-label={section.title+" durchsuchen"} placeholder="Suchen" value={query} onChange={e=>setQuery(e.target.value)}/></span>
      {states.length>1&&<select aria-label={label} value={wanted} onChange={e=>setStatus(e.target.value)}><option value="">{label}: alle</option>{states.map(x=><option key={x}>{x}</option>)}</select>}
    </div>}
    {rows.length?<div className="plugin-table-wrap"><table className={"plugin-table"+(early?" rich":"")}>
      <thead><tr><th scope="col">{first.label}</th>{early&&hasStatus&&<th scope="col">{label}</th>}{section.columns.slice(1).map(c=><th key={c.key} scope="col">{c.label}</th>)}{!early&&hasStatus&&<th scope="col">{label}</th>}{buttons&&<th scope="col"><span className="sr-only">Aktionen</span></th>}</tr></thead>
      <tbody>{rows.map(r=>{const link=r.open?href(r.open):null,name=r.cells[first.key],form=editing===r.id?rowForm(r):undefined;return <Fragment key={r.id}><tr data-open={!!form||undefined}>
        <th scope="row" data-label={first.label}><span className="plugin-lead">{r.avatar&&<Tile name={r.avatar}/>}<span>{link?<Link className="plugin-row-link" href={link}>{name}</Link>:name}{r.note&&<small className="plugin-row-note">{r.note}</small>}</span></span></th>
        {early&&statusCell(r)}{section.columns.slice(1).map(c=>cell(r,c))}{!early&&statusCell(r)}
        {buttons&&<td className="plugin-row-actions">{actions(r)}</td>}
      </tr>{form&&<tr className="plugin-row-form"><td colSpan={span}><Section section={form} busy={busy} send={sendRow(r)} href={href} inline onClose={()=>setEditing("")}/></td></tr>}</Fragment>;})}</tbody></table></div>:<p className="muted">{section.rows.length?"Keine Treffer.":"Noch keine Einträge."}</p>}
  </section>;
}

/** Einträge untereinander, etwa ein Verlauf oder offene Fragen; ein Eintrag kann ein Antwortfeld anbieten. */
function Timeline({section,busy,send,href,plain}:{section:Of<"timeline">;busy:boolean;send:Send;href:Href;plain?:boolean}){
  const [open,setOpen]=useState(""),[answer,setAnswer]=useState("");
  return <section className="plugin-section plugin-section-wide">
    <h2 className={plain?"sr-only":undefined}>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.entries.length?<ul className="plugin-timeline">{section.entries.map(e=>{const link=e.open?href(e.open):null,reply=e.reply;return <li key={e.id} data-icon={e.icon}>
      <div className="plugin-entry">
        {e.icon&&<span className="plugin-entry-icon" aria-hidden="true"><Glyph name={e.icon} size={17}/></span>}
        <div className="plugin-entry-main"><strong>{e.title}</strong>{e.text&&<p className="plugin-text">{e.text}</p>}
          {(e.date||e.note||link)&&<small>{[e.date,e.note].filter(Boolean).join(" · ")}{link&&<Link href={link}>Öffnen</Link>}</small>}
          {e.view&&<ViewButton view={e.view} rowId={e.id} send={send}/>}</div>
        {e.status&&<span className={chip(e.tone)}>{e.status}</span>}
        {reply&&open!==e.id&&<button type="button" className="secondary small" disabled={busy} onClick={()=>{setOpen(e.id);setAnswer("");}}>{reply.label}</button>}
      </div>
      {reply&&open===e.id&&<form className="plugin-reply" onSubmit={x=>{x.preventDefault();send({action:reply.action,rowId:e.id,values:{text:answer}});}}>
        <textarea autoFocus rows={3} maxLength={4000} required aria-label={reply.label+": "+e.title} placeholder={reply.placeholder} value={answer} onChange={x=>setAnswer(x.target.value)}/>
        <div className="actions"><button type="submit" disabled={busy||!answer.trim()}>{busy?"Läuft…":"Speichern"}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setOpen("")}>Abbrechen</button></div>
      </form>}
    </li>;})}</ul>:<p className="muted">Noch keine Einträge.</p>}
  </section>;
}

/** Entwurf für ein anderes Programm: ein Klick kopiert den geänderten Text und öffnet die Adresse. Klappt das Kopieren nicht, bleibt der Eintrag stehen, damit der Text nicht verloren geht. */
function CopyDraft({copy,busy,done}:{copy:NonNullable<AgendaItem["copy"]>;busy:boolean;done:(text:string)=>void}){
  const [body,setBody]=useState(copy.body),[failed,setFailed]=useState(false),text=body.trim();
  const hand=async()=>{try{await navigator.clipboard.writeText(text);setFailed(false);done(text);}catch{setFailed(true);}};
  return <div className="plugin-agenda-field">
    <label>{copy.label}<textarea rows={6} maxLength={4000} value={body} onChange={e=>setBody(e.target.value)}/></label>
    {failed&&<p className="error">Kopieren hat nicht geklappt. Bitte den Text markieren und von Hand kopieren. <button type="button" className="link-button" disabled={busy} onClick={()=>done(text)}>Als erledigt eintragen</button></p>}
    {text&&!busy?<a className="plugin-agenda-send" href={copy.url} target="_blank" rel="noopener noreferrer" onClick={()=>void hand()}><Glyph name="copy" size={17}/>{copy.button}</a>:<button type="button" disabled><Glyph name="copy" size={17}/>{copy.button}</button>}
  </div>;
}
/** Mehrere Felder zu einem Eintrag, z. B. ein eingefügter Text und Stichworte dazu. */
function AgendaForm({form,busy,submit,give,children}:{form:NonNullable<AgendaItem["form"]>;busy:boolean;submit:(values:Record<string,string>)=>void;/** Abgeben steht als Hauptknopf vor dem eigenen Erledigen; die übrigen Knöpfe folgen in derselben Zeile. */give?:{label:string;go:(values:Record<string,string>)=>void};children?:ReactNode}){
  const [values,setValues]=useState<Record<string,string>>(()=>Object.fromEntries(form.fields.map(f=>[f.name,f.default??""])));
  return <form className="plugin-agenda-field" onSubmit={e=>{e.preventDefault();submit(values);}}>
    {form.fields.map(f=><Field key={f.name} field={f} rows={3} value={values[f.name]} onChange={v=>setValues(o=>({...o,[f.name]:v}))}/>)}
    {give?<div className="plugin-agenda-actions"><button type="button" disabled={busy} onClick={()=>give.go(values)}>{give.label}</button><button type="submit" className="secondary" disabled={busy}>{busy?"Läuft…":form.submit.label}</button>{children}</div>
      :<button type="submit" disabled={busy}>{busy?"Läuft…":form.submit.label}</button>}
  </form>;
}

/** Ein Eintrag der Liste zum Abarbeiten. „E-Mail senden“ öffnet das Mailprogramm mit dem geänderten Entwurf und meldet es dem Plugin; verschickt wird erst dort. */
function AgendaPanel({item,busy,send,href,tasks,state}:{item:AgendaItem;busy:boolean;send:Send;href:Href;tasks?:PageTasks;/** Stand der abgegebenen Aufgabe, wenn sie auf den Betrachter wartet. */state?:LinkedStep}){
  const [subject,setSubject]=useState(item.mail?.subject??""),[body,setBody]=useState(item.mail?.body??""),[text,setText]=useState(item.field?.default??"");
  const [asking,setAsking]=useState(""),[copied,setCopied]=useState(false);
  const mail=item.mail,field=item.field,link=item.open?href(item.open):null,mailto=mail&&subject.trim()&&body.trim()?emailDraftMailto({to:mail.to,subject:subject.trim(),body}):null;
  const act=(action:string,values?:Record<string,string>)=>send({action,rowId:item.id,...(values?{values}:{})});
  const copy=()=>{void navigator.clipboard?.writeText(body);setCopied(true);};
  const choosing=item.actions.find(a=>a.action===asking&&a.choices),linked=item.task&&tasks?.states[item.task.id];
  const hand=item.handover,give=hand&&tasks?.give?{label:hand.label,go:(values:Record<string,string>)=>tasks.give!(item,hand.note?values[hand.note]??"":"")}:undefined,together=!!give&&!!item.form;
  const buttons=item.actions.map(a=><button key={a.action} type="button" className={a.primary?undefined:"secondary"} disabled={busy} aria-expanded={a.choices?asking===a.action:undefined} onClick={()=>a.choices?setAsking(asking===a.action?"":a.action):act(a.action)}>{a.label}</button>);
  return <div className="plugin-agenda-panel">
    <div className="plugin-agenda-head"><h3>{item.title}</h3>{link&&<Link className="plugin-agenda-open" href={link}>Akte öffnen<Glyph name="arrow" size={17}/></Link>}</div>
    {linked&&state&&<LinkedPanel key={linked.task.id+state.step} item={item} step={state} linked={linked} reload={tasks!.reload}/>}
    {item.text&&!linked&&<p className="plugin-text">{item.text}</p>}
    {item.view&&!linked&&<ViewButton view={item.view} rowId={item.id} send={send}/>}
    {mail&&<div className="plugin-mail">
      <p><span>An</span>{mail.to||"Bitte im Mailprogramm ergänzen"}</p>
      <label><span>Betreff</span><input type="text" maxLength={300} value={subject} onChange={e=>setSubject(e.target.value)}/></label>
      <textarea aria-label="Nachricht" rows={11} maxLength={4000} value={body} onChange={e=>setBody(e.target.value)}/>
    </div>}
    {item.hint&&<p className="plugin-callout"><Glyph name="question" size={17}/><span>{item.hint}</span></p>}
    {mail&&mailto&&!mailto.bodyIncluded&&<p className="muted">Der Text ist zu lang für die Übergabe. Bitte kopieren und im Mailprogramm einfügen. <button type="button" className="link-button" onClick={copy}>{copied?"Kopiert":"Text kopieren"}</button></p>}
    {item.links&&<Links links={item.links}/>}
    {item.form&&<AgendaForm form={item.form} busy={busy} submit={values=>act(item.form!.submit.action,values)} give={give}>{buttons}</AgendaForm>}
    {item.copy&&<CopyDraft copy={item.copy} busy={busy} done={text=>act(item.copy!.action,{text})}/>}
    {field&&<form className="plugin-agenda-field" onSubmit={e=>{e.preventDefault();act(field.submit.action,{text});}}>
      <label>{field.label}{field.multiline?<textarea rows={3} maxLength={4000} required value={text} placeholder={field.placeholder} onChange={e=>setText(e.target.value)}/>:<input type="text" maxLength={300} required value={text} placeholder={field.placeholder} onChange={e=>setText(e.target.value)}/>}</label>
      <button type="submit" disabled={busy||!text.trim()}>{busy?"Läuft…":field.submit.label}</button>
    </form>}
    <div className="plugin-agenda-actions" hidden={together||!!linked}>
      {mail&&(mailto&&!busy?<a className="plugin-agenda-send" href={mailto.href} onClick={()=>act(mail.action,{text:subject.trim()})}><Glyph name="mail" size={17}/>E-Mail senden</a>:<button type="button" disabled><Glyph name="mail" size={17}/>E-Mail senden</button>)}
      {give&&!item.form&&<button type="button" className={mail?"secondary":undefined} disabled={busy} onClick={()=>give.go({})}>{give.label}</button>}
      {!together&&!linked&&buttons}
    </div>
    {choosing&&<div className="plugin-agenda-actions" role="group" aria-label={choosing.label}>{choosing.choices!.map(c=><button key={c.value} type="button" className="secondary plugin-choice" disabled={busy} onClick={()=>act(choosing.action,{choice:c.value})}>{c.label}</button>)}</div>}
  </div>;
}

/** Liste zum Abarbeiten: breit links die Einträge und rechts der gewählte, schmal klappt er unter seiner Zeile auf. Nach einer Aktion ist der nächste offen. */
function Agenda({section,busy,send,href,plain,tasks}:{section:Of<"agenda">;busy:boolean;send:Send;href:Href;plain?:boolean;tasks?:PageTasks}){
  // Zurückgekommene Aufgaben zuerst: Dort wartet schon jemand auf eine Antwort.
  const {back,away,own}=splitAgenda(section.items,tasks?.states??{}),items:(AgendaItem&{state?:LinkedStep})[]=[...back.map(({item,state})=>({...item,reason:state.text,tone:state.tone,state})),...own];
  const [picked,setPicked]=useState<string|null>(null),open=picked===""?"":items.some(i=>i.id===picked)?picked:items[0]?.id;
  return <section className="plugin-section plugin-section-wide">
    <h2 className={plain?"sr-only":undefined}>{section.title}</h2>{section.text&&(own.length>0||!back.length)&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {items.length>0&&<ul className="plugin-agenda" style={{gridTemplateRows:`repeat(${items.length},auto) 1fr`}}>{items.map(i=><li key={i.id}>
      <button type="button" className="plugin-agenda-row" aria-expanded={i.id===open} onClick={()=>setPicked(i.id===open?"":i.id)}>
        {i.avatar&&<Tile name={i.avatar}/>}<span><strong>{i.title}</strong>{i.note&&<small>{i.note}</small>}{i.reason&&<small className="plugin-agenda-reason" data-tone={i.tone}>{i.reason}</small>}</span>
      </button>
      {i.id===open&&<AgendaPanel item={i} busy={busy} send={send} href={href} tasks={tasks} state={i.state}/>}
    </li>)}</ul>}
    {away.length>0&&<HandedOver list={away} busy={busy} act={(i,action)=>send({action,rowId:i.id})}/>}
  </section>;
}

function StatusSection({section}:{section:Of<"status">}){
  // Hervorgehoben: der erste Wert als Überschrift, die übrigen klein darunter (etwa nächster Schritt mit Termin).
  if(section.highlight&&section.items.length){const [head,...rest]=section.items;return <section className="plugin-section plugin-highlight">
    <span className="plugin-highlight-label">{head.label}</span><h2>{head.value}</h2>
    {rest.map(i=><p key={i.label} data-tone={i.tone}>{i.icon&&<Glyph name={i.icon} size={17}/>}<span className={i.icon?"sr-only":undefined}>{i.label}: </span>{i.value}</p>)}
  </section>;}
  return <section className="plugin-section">
    {section.avatar?<div className="plugin-lead"><Tile name={section.avatar} round/><span><h2>{section.title}</h2>{section.text&&<small className="plugin-row-note">{section.text}</small>}</span></div>
      :<><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}</>}<Links links={section.links}/>
    <dl className="plugin-status">{section.items.map(i=><div key={i.label} className={i.icon?"with-icon":i.value.length>60?"long":undefined}><dt>{i.icon?<><Glyph name={i.icon}/><span className="sr-only">{i.label}</span></>:i.label}</dt><dd>
      {i.tone?<span className={chip(i.tone)}>{i.value}</span>:i.copy&&!i.icon?<code>{i.value}</code>:<span>{i.value}</span>}{i.copy&&<Copy item={i}/>}
    </dd></div>)}</dl>
  </section>;
}

/** Ein Baustein. `onClose` kommt vom Seitenkopf, der zugeklappte Formulare öffnet; ohne ihn klappt das Formular an Ort und Stelle auf. `inline`: Formular innerhalb einer Zeile. */
function Section({section,busy,send,href,plain,onClose,forms,inline,tasks}:{section:PluginSection;busy:boolean;send:Send;href:Href;tasks?:PageTasks;plain?:boolean;onClose?:()=>void;forms?:PluginSection[];inline?:boolean}){
  const [values,setValues]=useState<Record<string,string>>(()=>section.type==="form"?Object.fromEntries(section.fields.filter(f=>f.default!==undefined).map(f=>[f.name,f.default!])):{});
  const [expanded,setExpanded]=useState(false);
  if(section.type==="status")return <StatusSection section={section}/>;
  if(section.type==="unsupported")return <section className="plugin-section">
    <h2>{section.title}</h2><p className="plugin-note warn">Dieser Bereich braucht eine neuere AI-XForce-Version. Bitte das Portal aktualisieren.</p><Links links={section.links}/>
  </section>;
  const placed=section.type==="text"&&section.form?forms?.find(f=>f.id===section.form!.section):undefined;
  if(section.type==="text")return <section className={"plugin-section"+(section.icon?" plugin-step":" plugin-section-wide")}>
    {section.icon?<div className="plugin-lead"><span className="plugin-step-icon" data-icon={section.icon} aria-hidden="true"><Glyph name={section.icon} size={24}/></span><span>{section.eyebrow&&<small className="plugin-row-note">{section.eyebrow}</small>}<h2>{section.title}</h2></span></div>:<h2>{section.title}</h2>}
    {section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.monospace?<pre className="plugin-pre">{section.body}</pre>:<p className="plugin-text">{section.body}</p>}
    {section.hint&&<p className="plugin-callout"><Glyph name="lock" size={17}/><span>{section.hint}</span></p>}
    {section.portal&&<Link className="plugin-go" href={pluginPortalLinks[section.portal.to]}>{section.portal.label}<Glyph name="arrow" size={17}/></Link>}
    {placed&&(expanded?<Section section={placed} busy={busy} send={send} href={href} inline onClose={()=>setExpanded(false)}/>
      :<button type="button" className="secondary plugin-go" disabled={busy} aria-expanded={false} onClick={()=>setExpanded(true)}>{section.form!.label}</button>)}
  </section>;
  if(section.type==="timeline")return <Timeline section={section} busy={busy} send={send} href={href} plain={plain}/>;
  if(section.type==="agenda")return <Agenda section={section} busy={busy} send={send} href={href} plain={plain} tasks={tasks}/>;
  if(section.type==="rows")return <Rows section={section} busy={busy} send={send} href={href} plain={plain} forms={forms}/>;
  if(section.collapsed&&!expanded&&!onClose)return <div className="plugin-collapsed"><button type="button" className="secondary" disabled={busy} onClick={()=>setExpanded(true)}>{section.title}</button></div>;
  return <form className={inline?"plugin-inline-form":"plugin-section"+(section.highlight?" plugin-question":"")} onSubmit={e=>{e.preventDefault();send({action:section.submit.action,values});}}>
    {section.highlight?<div className="plugin-lead"><span className="plugin-entry-icon" aria-hidden="true"><Glyph name="question" size={19}/></span><span><h2>{section.title}</h2>{section.text&&<small className="plugin-row-note plugin-text">{section.text}</small>}</span></div>
      :<><h2 className={inline?"sr-only":undefined}>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}</>}<Links links={section.links}/>
    <div className="plugin-fields">{section.fields.map(f=><Field key={f.name} field={f} rows={section.highlight?3:6} value={values[f.name]??""} onChange={v=>setValues(x=>({...x,[f.name]:v}))}/>)}</div>
    <div className="actions"><button type="submit" disabled={busy}>{busy?"Läuft…":section.submit.label}</button>{(section.collapsed||inline)&&<button type="button" className="secondary" disabled={busy} onClick={()=>onClose?onClose():setExpanded(false)}>Abbrechen</button>}</div>
  </form>;
}

/** Laden, automatisches Auffrischen und Aktionen einer Plugin-Seite; `onOpen` folgt einem Sprung, den das Plugin nach einer Aktion vorgibt. */
function usePluginPage(endpoint:string,onOpen?:(target:PluginTarget)=>void){
  const [page,setPage]=useState<PluginPage|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [round,setRound]=useState(0);
  const [confirm,setConfirm]=useState<{body:object;title:string;label:string;danger:boolean}|null>(null);
  const [reading,setReading]=useState<object|null>(null);
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||busy||!!confirm||!!reading;
  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch(endpoint,{cache:"no-store"}),body=await res.json();
      if(!res.ok)throw Error(body.error||"Plugin-Seite nicht verfügbar.");
      const p=parsePluginPage(body.page);if(!p)throw Error("Ungültige Plugin-Seite.");
      if(seq===sequence.current)setPage(p);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Plugin-Seite nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[endpoint]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  // keepalive: „E-Mail senden“ wechselt sofort ins Mailprogramm; die Meldung an das Plugin soll trotzdem ankommen.
  async function post(body:object){
    setBusy(true);setError("");setMessage("");
    try{
      const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),keepalive:JSON.stringify(body).length<4000}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      const p=parsePluginPage(data.page),target=parsePluginTarget(data.open);if(p)setPage(p);setRound(r=>r+1);
      setMessage(typeof data.message==="string"?data.message:"Erledigt.");
      if(target&&onOpen)onOpen(target);else if(!p)void load();
      return true;
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");return false;}
    finally{setBusy(false);}
  }
  const send:Send=(body,how)=>how==="view"?setReading(body):how?setConfirm({body,...how}):void post(body);
  const notices=<>
    {error&&<div className="error" role="alert">{error} <button type="button" className="link-button" onClick={()=>void load()}>Erneut laden</button></div>}
    {message&&<p className="success" role="status">{message}</p>}
    {loading&&!page&&<p className="muted">Wird geladen…</p>}
  </>;
  const dialog=reading?<PluginReader endpoint={endpoint} body={reading} onClose={()=>setReading(null)}/>:confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.label} danger={confirm.danger} onCancel={()=>setConfirm(null)} onConfirm={()=>{const b=confirm.body;setConfirm(null);void post(b);}}><p>Diese Aktion führt das Plugin sofort aus.</p></ConfirmDialog>;
  return {page,busy,round,send,post,setError,notices,dialog};
}

/** Dunkler Kopf wie auf Aufgaben und Teams: Titel, Untertitel, Kennzahlen und Knöpfe. Alles außer dem Titel ist freiwillig. */
function Hero({title,page,icon,children}:{title:string;page:PluginPage|null;icon?:ReactNode;children?:ReactNode}){
  return <header className="mc-hero plugin-hero">
    <div className="plugin-hero-main">{icon}<div>{page?.eyebrow&&<div className="mc-eyebrow">{page.eyebrow}</div>}<div className="plugin-page-head"><h1>{title}</h1>{page?.status&&<span className={chip(page.status.tone)}>{page.status.label}</span>}</div>{page?.subtitle&&<p>{page.subtitle}</p>}</div></div>
    <div className="plugin-hero-side">{children}</div>
  </header>;
}

/** Einrichtungsseite eines Plugins unter Einstellungen: Inhalt und Aktionen liefert das Plugin über `describe`; das Portal kennt kein einzelnes Plugin. */
export function PluginPageView({id,app,icon}:{id:string;app:PluginNavItem|null;icon:string|null}){
  const {page,busy,round,send,notices,dialog}=usePluginPage("/api/workforce/plugins/"+id),placed=placedForms(page?.sections??[]);
  return <section className="stack plugins">
    <div className="plugin-breadcrumb"><Link href="/dashboard/plugins">Plugins</Link> / {page?.title??id}</div>
    <Hero title={page?.title??"Plugin"} page={page} icon={icon?<img className="plugin-hero-icon" src={icon} alt="" width={64} height={64}/>:<span className="plugin-hero-icon" aria-hidden="true"><Glyph name="puzzle" size={32}/></span>}>
      {app&&<Link className="plugin-hero-button solid" href={app.href}>{app.label} öffnen<Glyph name="arrow" size={17}/></Link>}
      {page?.links?.map(l=><a key={l.url} className="plugin-hero-button" href={l.url} target="_blank" rel="noopener noreferrer"><Glyph name="book" size={17}/>{l.label}</a>)}
    </Hero>
    {notices}
    {page&&<div className="plugin-sections">{page.sections.filter(s=>!placed.has(s.id)).map(s=><Section key={s.id+":"+round} section={s} busy={busy} send={send} href={()=>null} forms={page.sections}/>)}</div>}
    <p className="plugin-meta">Inhalt und Aktionen dieser Seite liefert das Plugin. Eingaben gehen direkt an n8n; das Portal speichert sie nicht.</p>
    {dialog}
  </section>;
}

/** Reiter eines Plugins im Profil: nur die eigene Seite dieses Benutzers, Titel und Reiter liefert das Profil. */
export function PluginProfileView({id}:{id:string}){
  const {page,busy,round,send,notices,dialog}=usePluginPage("/api/workforce/plugin-profile/"+id),placed=placedForms(page?.sections??[]);
  return <div className="stack plugins">
    {notices}
    {page&&<div className="plugin-sections">{page.sections.filter(s=>!placed.has(s.id)).map(s=><Section key={s.id+":"+round} section={s} busy={busy} send={send} href={()=>null} forms={page.sections}/>)}</div>}
    {dialog}
  </div>;
}

/** Hauptmenü-Seite eines Plugins mit Unterseiten als Reiter; mit `item` die Detailansicht eines Eintrags, Kennzahlen stehen dann rechts. */
export function PluginAppView({plugin,page:key,item,tasks:level="none"}:{plugin:PluginNavItem;page:string;item?:string;/** Recht auf Aufgaben; ohne gibt es kein Abgeben. */tasks?:TaskLevel}){
  const router=useRouter();
  // Sprünge nur auf Seiten, die dieser Benutzer öffnen darf.
  const href:Href=t=>{const target=t.page??key;return plugin.pages.some(p=>p.key===target)?pluginHref(plugin.id,target,t.item):null;};
  const {page,busy,round,send,post,setError,notices,dialog}=usePluginPage("/api/workforce/plugin-pages/"+plugin.id+"/"+key+(item?"?item="+item:""),t=>{const to=href(t);if(to)router.push(to);});
  const [giving,setGiving]=useState<{item:AgendaItem;note:string}|null>(null),latestPost=useRef(post);latestPost.current=post;
  const settle=useCallback((i:AgendaItem)=>void latestPost.current({action:i.task!.action,rowId:i.id}),[]);
  const linked=useLinkedTasks(page,busy,settle),latestLinked=useRef(linked);latestLinked.current=linked;
  // Bis n8n den Start bestätigt, gilt die neue Aufgabe weder als liegen geblieben noch als in Arbeit.
  const [starting,setStarting]=useState(0),states=Object.fromEntries(Object.entries(linked.states).filter(([id])=>Number(id)!==starting));
  const tasks:PageTasks={...linked,states,...(level==="none"?{}:{give:(i,note)=>setGiving({item:i,note})})};
  /** Erst merkt sich das Plugin die Aufgabe, dann startet sie: Ohne Verknüpfung käme das Ergebnis nicht zurück. */
  const handOver=async(i:AgendaItem,t:Task,start:boolean)=>{
    setGiving(null);setStarting(start?t.id:0);if(!await post({action:i.handover!.action,rowId:i.id,values:{task:String(t.id)}})){setError("Die Aufgabe „"+t.title+"“ ist angelegt, aber nicht mit diesem Eintrag verbunden und nicht gestartet. Du findest sie unter Aufgaben.");return;}
    if(start){try{await startTask(t);}catch(e){setError("Abgegeben, aber nicht gestartet: "+(e instanceof Error?e.message:"Start nicht bestätigt."));}await latestLinked.current.reload();setStarting(0);}
  };
  // Was zurück ist, kennt nur das Portal: Auf dieser Seite zählen Reiter und gleichnamige Kennzahl es mit.
  const back=(page?.sections??[]).reduce((n,s)=>n+(s.type==="agenda"?splitAgenda(s.items,states).back.length:0),0),plus=(v:string)=>/^\d+$/.test(v)?String(Number(v)+back):v;
  const givingWindow=giving&&<HandoverWindow peopleOnly={level==="personal"} fromPage={{draft:handoverDraft(giving.item.handover!,giving.note,plugin.label),onClose:()=>setGiving(null),onCreated:(t,start)=>void handOver(giving.item,t,start)}}/>;
  // Zugeklappte Formulare öffnet ihr Knopf im Kopf; nach einer Aktion (neue Runde) sind alle wieder zu.
  const [form,setForm]=useState({id:"",round:0}),openForm=form.round===round?form.id:"";
  const current=plugin.pages.find(p=>p.key===key),all=page?.sections??[],placed=placedForms(all),sections=all.filter(s=>!placed.has(s.id)),single=!item&&sections.filter(s=>s.type!=="form").length===1;
  const folded=(s:PluginSection):s is Of<"form">=>s.type==="form"&&s.collapsed;
  const view=(s:PluginSection)=><Section key={s.id+":"+round} section={s} busy={busy} send={send} href={href} plain={(single||s.type==="agenda")&&s.title===current?.label} tasks={tasks} forms={all} onClose={folded(s)?()=>setForm({id:"",round}):undefined}/>;
  const shown=[...sections.filter(s=>folded(s)&&s.id===openForm),...sections.filter(s=>!folded(s))];
  const aside=item?shown.filter(s=>s.type==="status"):[],body=item?shown.filter(s=>s.type!=="status"):shown;
  const buttons=(kind:"hero"|"head")=>sections.filter(folded).sort((a,b)=>Number(!!a.primary)-Number(!!b.primary)).map(s=><button key={s.id} type="button" disabled={busy} aria-expanded={s.id===openForm}
    className={kind==="hero"?"plugin-hero-button"+(s.primary?" solid":""):s.primary?"plugin-primary":"secondary plugin-secondary"} onClick={()=>setForm({id:s.id===openForm?"":s.id,round})}>{s.primary&&<Glyph name="plus" size={17}/>}{s.title}</button>);
  if(item)return <section className="stack plugins plugin-app">
    <div className="plugin-breadcrumb"><Link href={pluginHref(plugin.id,key)}>{plugin.label} / {current?.label}</Link> / {page?.title??"…"}</div>
    <header className="plugin-section plugin-item-head">
      <div className="plugin-item-top"><div className="plugin-lead">{page?.avatar&&<Tile name={page.avatar} size="lg"/>}<div><div className="plugin-page-head"><h1>{page?.title??"…"}</h1>{page?.status&&!page.steps&&<span className={chip(page.status.tone)}>{page.status.label}</span>}</div>{page?.subtitle&&<p className="muted">{page.subtitle}</p>}</div></div>
        {sections.some(folded)&&<div className="plugin-item-actions">{buttons("head")}</div>}</div>
      {page?.steps&&<ol className="plugin-steps" aria-label="Fortschritt">{page.steps.labels.map((l,i)=><li key={l} data-state={i<page.steps!.current?"done":i===page.steps!.current?"current":undefined} aria-current={i===page.steps!.current?"step":undefined}>{l}</li>)}</ol>}
    </header>
    {notices}
    {page&&(aside.length?<div className="plugin-detail"><div>{body.map(view)}</div><aside>{aside.map(view)}</aside></div>:<div className="plugin-sections">{body.map(view)}</div>)}
    {dialog}
  </section>;
  return <section className="stack plugins plugin-app">
    <Hero title={plugin.label} page={page}>
      {page?.metrics?.map(m=>{const to=m.open?href(m.open):null,own=m.label===plugin.pages.find(p=>p.key===key)?.label,inner=<><strong>{own?plus(m.value):m.value}</strong><span>{m.label}</span></>;return to?<Link key={m.label} className="plugin-metric" data-tone={own&&back?"warn":m.tone} href={to}>{inner}</Link>:<div key={m.label} className="plugin-metric" data-tone={m.tone}>{inner}</div>;})}
      {buttons("hero")}
    </Hero>
    {notices}
    <div className="plugin-panel">
      {plugin.pages.length>1&&<nav className="plugin-tabs" aria-label={plugin.label}>{plugin.pages.map(p=><Link key={p.key} href={pluginHref(plugin.id,p.key)} aria-current={p.key===key?"page":undefined}>{p.label}{(!!page?.counts[p.key]||p.key===key&&back>0)&&<span className="plugin-count">{(page?.counts[p.key]??0)+(p.key===key?back:0)}</span>}</Link>)}</nav>}
      {body.map(view)}
    </div>
    {dialog}{givingWindow}
  </section>;
}
