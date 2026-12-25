import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {getAuth} from "@/lib/auth";
import {isAdministrator} from "@/lib/agent-access-policy";
import {getDirectoryAccess} from "@/lib/agent-access";
import {createWorkforceGateway} from "@/lib/workforce-gateway";
import {agentPersonnel,scopedPersonnel,scopedCapabilities} from "@/lib/personnel-read-access";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {safeN8nMainUrl} from "@/lib/n8n-links";
import {parsePersonnel} from "@/lib/personnel-preview";
import {parseReadOnlyModel,editablePersonnel,normalizeEditable,publicPersonnel,sameEditable,parseLiveCapabilities,validMemberId,validPersonnelVersion,nextPersonnelVersion,normalizeCapabilityPolicy,sameCapabilityPolicy,sameUnchangedPersonnel,capabilityPolicyWithinCatalog,normalizeRuntimeAgentCreate,confirmedRuntimeAgent,personnelDismissalAvailability,normalizePersonnelDismissal,confirmedPersonnelDismissal} from "@/lib/personnel-management";
import {observePersonnel,purgePersonnelData,readPersonnelHistory} from "@/lib/personnel-history";
import {normalizeHireRequest,parseHireDraftResponse,normalizeSuggestRequest,parseSuggestion} from "@/lib/personnel-hire";
import {readWorkforceTeams} from "@/lib/team-directory-gateway";
import {parseStakeholderCatalog} from "@/lib/stakeholder-contract";
import {stakeholderDisplayLabels,type LiveCapabilities} from "@/lib/personnel-management";
import {validPersonnelAvatar} from "@/lib/avatar-policy";
import {normalizeAvatarChoice,avatarRequest,parseAvatarImages} from "@/lib/personnel-avatar";
import {checkPortalLimit} from "@/lib/portal-limits";
import {portalDataPool} from "@/lib/chat-store";
import {createHash} from "node:crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
class PersonnelError extends Error{constructor(public status:number,message:string){super(message);}}
const failure=(e:unknown)=>e instanceof PersonnelError?json({error:e.message},e.status):json({error:"Personalakten-Schnittstelle nicht eindeutig verfügbar. Bitte den aktuellen Stand prüfen."},502);
const avatarErrors=["Die Bildgenerierung ist fehlgeschlagen. Bitte erneut versuchen.","Das Bildmodell hat die Anfrage abgelehnt. Bitte die Anweisung anders formulieren."];
const draftErrors=["Fähigkeitenkatalog nicht verfügbar.","Team nicht gefunden.","Der KI-Entwurf war unbrauchbar. Bitte erneut versuchen.","Der KI-Entwurf war unvollständig. Bitte erneut versuchen.","Der KI-Vorschlag war unbrauchbar. Bitte erneut versuchen."];
async function request(config:WorkforceConfig,query?:{view:string;memberId:number},body?:object,endpoint:"personnel"|"personnel-create"|"personnel-dismiss"|"personnel-draft"|"personnel-suggest"|"personnel-avatar"|"stakeholders"="personnel"){
 const url=new URL(config.directoryUrl);
 if(!url.pathname.endsWith("/directory"))throw new PersonnelError(409,"Ungültige Verzeichnis-URL.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/"+endpoint;
 if(query){url.searchParams.set("view",query.view);url.searchParams.set("memberId",String(query.memberId));}
 const response=await fetch(url,{method:body?"POST":"GET",headers:{"X-Internal-Token":config.headerToken,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(endpoint==="stakeholders"?4000:endpoint==="personnel-avatar"?190000:endpoint==="personnel-draft"||endpoint==="personnel-suggest"?120000:endpoint==="personnel-dismiss"?90000:body?30000:15000)});
 if(!response.ok&&endpoint==="personnel-dismiss"){let message="Entlassung nicht eindeutig bestätigt. Bitte Stand prüfen, nicht erneut ausführen.";if(response.status===409){message="Entlassung derzeit nicht möglich. Bitte Personalakte, offene Aufgaben und Verzeichnis prüfen.";try{const result=await response.json();const allowed=["Offene oder geplante Aufgaben müssen zuerst neu zugeordnet oder beendet werden.","Nur isolierte Runtime-Mitarbeiter ohne operative Abhängigkeiten können entlassen werden.","Personalakte nicht eindeutig vorhanden.","Archivkonflikt.","Verzeichnis beschäftigt oder inkonsistent.","Verzeichnis beschäftigt. Bitte Stand prüfen.","Personalakte oder Abhängigkeiten inkonsistent.","Postfach-Zugang oder Auslöser nicht vollständig entfernt. Der Mitarbeiter ist nicht entlassen; bitte Stand prüfen und erneut versuchen.","Daten nicht gelöscht. Der Mitarbeiter ist nicht entlassen; bitte Stand prüfen und erneut versuchen."];if(allowed.includes(result?.error))message=result.error;}catch{/* use safe fallback */}}throw new PersonnelError(response.status===409?409:502,message);}
 if(!response.ok&&endpoint==="personnel-avatar"){if(response.status===404)throw new PersonnelError(404,"KI-Profilbilder sind in dieser AI-Workforce nicht verfügbar.");let message="Die Bildgenerierung ist fehlgeschlagen. Bitte erneut versuchen.";try{const result=await response.json();if(avatarErrors.includes(result?.error))message=result.error;}catch{/* use safe fallback */}throw new PersonnelError(502,message);}
 if(!response.ok&&(endpoint==="personnel-draft"||endpoint==="personnel-suggest")){const draft=endpoint==="personnel-draft";if(response.status===404)throw new PersonnelError(404,draft?"Der KI-Entwurf ist in dieser AI-Workforce nicht verfügbar. Bitte manuell anlegen.":"KI-Vorschläge sind in dieser AI-Workforce nicht verfügbar.");let message=draft?"KI-Entwurf fehlgeschlagen. Bitte erneut versuchen.":"KI-Vorschlag fehlgeschlagen. Bitte erneut versuchen.";try{const result=await response.json();if(draftErrors.includes(result?.error))message=result.error;}catch{/* use safe fallback */}throw new PersonnelError(response.status===400?400:502,message);}
 if(!response.ok)throw new PersonnelError(response.status===409?409:response.status===400?400:502,response.status===409?(endpoint==="personnel-create"?"Name bereits vorhanden oder Verzeichnis beschäftigt. Bitte Stand prüfen.":"Die Personalakte oder der Workflow wurde geändert. Bitte neu laden und vergleichen."):response.status===400?"Ungültige Personalaktenwerte.":"Personalakten-Schnittstelle meldet HTTP "+response.status+".");
 const raw=await response.text();if(raw.length>(endpoint==="stakeholders"?9_000_000:8_000_000))throw new PersonnelError(502,"Personalakten-Antwort zu groß.");
 const data=JSON.parse(raw);if(data?.version!==1)throw new PersonnelError(502,"Ungültige Personalakten-Antwort.");
 return {data,raw};
}
/** Portal-Benutzer als mögliche Bezugspersonen (Name und Personen-ID wie im Autonomy Gate); nur für Administratoren. */
async function contactOptions():Promise<{personId:string;name:string}[]>{
 const users=await portalDataPool().query('SELECT id, name FROM ai_portal."user"');
 return users.rows.filter(u=>typeof u.id==="string"&&typeof u.name==="string"&&u.name.trim()).map(u=>({personId:"portal:"+createHash("sha256").update(u.id).digest("hex").slice(0,40),name:String(u.name).replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)})).sort((a,b)=>a.name.localeCompare(b.name,"de"));
}
async function withStakeholderLabels(config:WorkforceConfig,live:LiveCapabilities):Promise<LiveCapabilities>{
 if(!live.capabilities.some(c=>c.name==="Stakeholder"&&(c.selected.length||c.excluded.length))&&!(live.policyEditable&&live.catalog.Stakeholder.length))return live;
 try{
  const catalog=parseStakeholderCatalog((await request(config,undefined,undefined,"stakeholders")).data);
  return {...live,stakeholderLabels:stakeholderDisplayLabels(live,catalog.stakeholders)};
 }catch{/* Older installations may not provide the optional stakeholder catalog. Keep existing technical labels. */return live;}
}
async function load(config:WorkforceConfig){
 const {data,raw}=await request(config);if(!Array.isArray(data.rows))throw new PersonnelError(502,"Ungültige Personalakten-Antwort.");
 const rows=data.rows.length?agentPersonnel(parsePersonnel(raw)).map(publicPersonnel):[];
 const writeEnabled=data.writeEnabled===true&&data.runtimeComposition==="structured";
 const dismissal=personnelDismissalAvailability(writeEnabled&&data.dismissEnabled===true,data.dismissibleMemberIds,rows);
 return {rows,writeEnabled,createEnabled:data.createEnabled===true&&writeEnabled,dismissEnabled:dismissal.enabled,dismissPurgeEnabled:dismissal.enabled&&data.dismissPurgeEnabled===true,dismissibleMemberIds:dismissal.memberIds};
}
export async function GET(req:NextRequest){
 const denied=await guardWorkforceRequest(req);if(denied)return denied;
 try{
  const config=readWorkforceConfig();if(!config)return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);
  const session=await getAuth().api.getSession({headers:req.headers});if(!session)return json({error:"Anmeldung erforderlich."},401);
  const admin=isAdministrator(session.user.role);
  const view=req.nextUrl.searchParams.get("view");
  if(!admin){
   if(view&&view!=="capabilities")return json({error:"Administratorrechte erforderlich."},403);
   const directory=await createWorkforceGateway(config).getDirectory();
   const {grants,teams}=await getDirectoryAccess(session.user.id,session.user.role,config.directoryUrl,directory.agents.map(a=>a.id));
   if(grants===null)throw new PersonnelError(403,"Freigaben konnten nicht geprüft werden.");
   const rows=grants.length?scopedPersonnel((await load(config)).rows,grants,teams):[];
   if(view==="capabilities"){
    const id=Number(req.nextUrl.searchParams.get("memberId"));
    if(!validMemberId(id)||!rows.some(p=>p.memberId===id))return json({error:"Personalakte nicht gefunden."},404);
    const {data}=await request(config,{view,memberId:id});
    return json(await withStakeholderLabels(config,scopedCapabilities(parseLiveCapabilities(data,id))));
   }
   return json({version:1,rows,teams:teams.map(({id,name})=>({id,name})),writeEnabled:false,admin:false});
  }
  if(view){
   const id=Number(req.nextUrl.searchParams.get("memberId"));if(!validMemberId(id)||!["history","prompt","capabilities","model"].includes(view))return json({error:"Ungültige Detailabfrage."},400);
   const current=(await load(config)).rows.find(p=>p.memberId===id);
   if(!current)return json({error:"KI-Personalakte nicht gefunden."},404);
   if(view==="history")return json({version:1,memberId:id,history:await readPersonnelHistory(config.directoryUrl,current)});
   const {data}=await request(config,{view,memberId:id});
   if(view==="capabilities")return json(await withStakeholderLabels(config,parseLiveCapabilities(data,id)));
   if(view==="model")return json({version:1,memberId:id,model:parseReadOnlyModel(data,id)});
   if(data.memberId!==id||!validPersonnelVersion(data.promptVersion)||!validPersonnelVersion(data.masterVersion)||typeof data.content!=="string"||data.content.length>200000)return json({error:"Ungültige operative Prompt-Vorschau."},502);
   return json({version:1,memberId:id,promptVersion:data.promptVersion,masterVersion:data.masterVersion,content:data.content});
  }
  const {rows,writeEnabled,createEnabled,dismissEnabled,dismissPurgeEnabled,dismissibleMemberIds}=await load(config);
  const teams=(await readWorkforceTeams(config)).map(({id,name})=>({id,name}));
  return json({version:1,rows,teams,writeEnabled,createEnabled,dismissEnabled,dismissPurgeEnabled,dismissibleMemberIds,admin:true,n8nMainUrl:safeN8nMainUrl(config.n8nMainUrl),...(rows.some(r=>r.contactPersonId!==undefined)?{contactOptions:await contactOptions()}:{})});
 }catch(e){return failure(e);}
}
export async function POST(req:NextRequest){
 const denied=await guardWorkforceRequest(req,{admin:true,write:true});if(denied)return denied;
 try{
  const config=readWorkforceConfig();if(!config)return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);
  const raw=await req.text();if(raw.length>3_100_000)return json({error:"Änderungsanfrage zu groß."},413);
  let b;try{b=JSON.parse(raw);}catch{return json({error:"Ungültige Änderungsanfrage."},400);}
  if(b?.action==="dismissRuntimeAgent"){
   let input;try{input=normalizePersonnelDismissal(b);}catch{return json({error:"Ungültige Entlassungsanfrage."},400);}
   const state=await load(config);const current=state.rows.find(p=>p.memberId===input.memberId);
   if(!state.dismissEnabled||!state.dismissibleMemberIds.includes(input.memberId)||!current||current.version!==input.expectedVersion)return json({error:"Teammitglied wurde geändert oder kann derzeit nicht entlassen werden. Bitte Stand prüfen."},409);
   const purge=input.purge===true;
   if(purge&&!state.dismissPurgeEnabled)return json({error:"Endgültiges Löschen unterstützt diese AI-Workforce noch nicht. Bitte zuerst aktualisieren."},409);
   const dismiss=async()=>{
    const {data}=await request(config,undefined,{memberId:input.memberId,expectedVersion:input.expectedVersion,...(purge?{purge}:{})},"personnel-dismiss");
    if(!confirmedPersonnelDismissal(data,current,purge))throw new PersonnelError(502,"Entlassung nicht eindeutig bestätigt. Bitte Stand prüfen, nicht erneut ausführen.");
   };
   if(purge)await purgePersonnelData(config.directoryUrl,current,dismiss);
   else{await observePersonnel(config.directoryUrl,current);await dismiss();}
   const remaining=await load(config);
   if(remaining.rows.some(p=>p.memberId===current.memberId||p.workflowId===current.workflowId))throw new PersonnelError(502,"Entlassung nicht eindeutig bestätigt. Bitte Stand prüfen.");
   return json({version:1,ok:true,memberId:current.memberId,workflowId:current.workflowId});
  }
  if(b?.action==="suggestPersonnelField"){
   if(Object.keys(b).sort().join(",")!=="action,request")return json({error:"Ungültige Vorschlagsanfrage."},400);
   let suggestRequest;try{suggestRequest=normalizeSuggestRequest(b.request);}catch(e){return json({error:e instanceof Error?e.message:"Ungültige Vorschlagsanfrage."},400);}
   const state=await load(config);if(!state.writeEnabled)return json({error:"Personalakten sind derzeit nicht bearbeitbar."},409);
   const {data}=await request(config,undefined,suggestRequest,"personnel-suggest");
   let value;try{value=parseSuggestion(data,suggestRequest.field);}catch{throw new PersonnelError(502,"Der KI-Vorschlag war unbrauchbar. Bitte erneut versuchen.");}
   return json({version:1,field:suggestRequest.field,value});
  }
  if(b?.action==="generateAvatar"){
   if(Object.keys(b).sort().join(",")!=="action,memberId,request"||!validMemberId(b.memberId))return json({error:"Ungültige Bildanfrage."},400);
   let choice;try{choice=normalizeAvatarChoice(b.request);}catch(e){return json({error:e instanceof Error?e.message:"Ungültige Bildanfrage."},400);}
   const state=await load(config);if(!state.writeEnabled)return json({error:"Personalakten sind derzeit nicht bearbeitbar."},409);
   const current=state.rows.find(p=>p.memberId===b.memberId);if(!current||current.profile.employeeType!=="AI")return json({error:"KI-Personalakte nicht gefunden."},404);
   const {data}=await request(config,undefined,avatarRequest(choice,current),"personnel-avatar");
   let images;try{images=parseAvatarImages(data);}catch{throw new PersonnelError(502,"Die Bildgenerierung ist fehlgeschlagen. Bitte erneut versuchen.");}
   return json({version:1,memberId:current.memberId,images});
  }
  if(b?.action==="draftRuntimeAgent"){
   if(Object.keys(b).sort().join(",")!=="action,request")return json({error:"Ungültige Entwurfsanfrage."},400);
   let draftRequest;try{draftRequest=normalizeHireRequest(b.request);}catch(e){return json({error:e instanceof Error?e.message:"Ungültige Entwurfsanfrage."},400);}
   const state=await load(config);if(!state.createEnabled)return json({error:"Diese AI-Workforce unterstützt die Anlage noch nicht."},409);
   const limit=await checkPortalLimit("agents",state.rows.length);if(limit)return json({error:limit},409);
   const {data}=await request(config,undefined,draftRequest,"personnel-draft");
   let draft;try{draft=parseHireDraftResponse(data);}catch{throw new PersonnelError(502,"Der KI-Entwurf war unvollständig. Bitte erneut versuchen.");}
   const taken=new Set(state.rows.map(p=>p.profile.name.trim().toLowerCase()));
   const names=draft.names.filter(n=>!taken.has(n.toLowerCase()));if(!names.length)throw new PersonnelError(502,"Der KI-Entwurf war unvollständig. Bitte erneut versuchen.");
   return json({version:1,draft:{...draft,names}});
  }
  if(b?.action==="createRuntimeAgent"){
   if(Object.keys(b).sort().join(",")!=="action,draft")return json({error:"Ungültige Anlageanfrage."},400);
   let draft;try{draft=normalizeRuntimeAgentCreate(b.draft);}catch(e){return json({error:e instanceof Error?e.message:"Ungültige Personalaktenwerte."},400);}
   const state=await load(config);if(!state.createEnabled)return json({error:"Diese AI-Workforce unterstützt die Anlage noch nicht."},409);
   const limit=await checkPortalLimit("agents",state.rows.length);if(limit)return json({error:limit},409);
   if(state.rows.some(p=>p.profile.name.trim().toLowerCase()===draft.name.toLowerCase()))return json({error:"Name bereits vorhanden."},400);
   const {data}=await request(config,undefined,draft,"personnel-create");
   if(data.ok!==true||!data.record)throw new PersonnelError(502,"Anlage nicht eindeutig bestätigt. Bitte Stand prüfen, nicht erneut anlegen.");
   const next=publicPersonnel(parsePersonnel(JSON.stringify([data.record]))[0]);
   if(!confirmedRuntimeAgent(next,draft)||state.rows.some(p=>p.memberId===next.memberId||p.workflowId===next.workflowId))throw new PersonnelError(502,"Anlage nicht eindeutig bestätigt. Bitte Stand prüfen.");
   return json({version:1,ok:true,record:next},201);
  }
  if(b?.action==="publishCapabilities"){
   if(Object.keys(b).sort().join(",")!=="action,changes,expected,expectedVersion,expectedWorkflowVersion,memberId"||!validMemberId(b.memberId)||!validPersonnelVersion(b.expectedVersion)||typeof b.expectedWorkflowVersion!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(b.expectedWorkflowVersion))return json({error:"Ungültige Fähigkeitenanfrage."},400);
   let expected,changes;try{expected=normalizeCapabilityPolicy(b.expected);changes=normalizeCapabilityPolicy(b.changes);}catch{return json({error:"Ungültige Fähigkeitenfreigaben."},400);}
   const state=await load(config);const current=state.rows.find(p=>p.memberId===b.memberId);
   if(!state.writeEnabled||!current?.workflowId||current.version!==b.expectedVersion)return json({error:"Personalakte wurde geändert oder ist nicht bearbeitbar. Bitte neu laden."},409);
   const live=parseLiveCapabilities((await request(config,{view:"capabilities",memberId:b.memberId})).data,b.memberId);
   if(!live.policyEditable||live.personnelVersion!==current.version||live.workflowVersion!==b.expectedWorkflowVersion||!sameCapabilityPolicy(live.policy,expected))return json({error:"Fähigkeitenkonfiguration wurde geändert. Bitte neu laden und vergleichen."},409);
   if(!capabilityPolicyWithinCatalog(changes,live.catalog))return json({error:"Unbekannte oder nicht freigabefähige Fähigkeit."},400);
   const session=await getAuth().api.getSession({headers:req.headers});if(!session)return json({error:"Anmeldung erforderlich."},401);
   await observePersonnel(config.directoryUrl,current);
   const changed=!sameCapabilityPolicy(expected,changes);
   const {data}=await request(config,undefined,{action:"publishCapabilities",memberId:b.memberId,expectedVersion:b.expectedVersion,expectedWorkflowVersion:b.expectedWorkflowVersion,expected,changes});
   if(data.ok!==true||data.changed!==changed||!data.record)throw new PersonnelError(502,"Fähigkeitenveröffentlichung nicht eindeutig bestätigt. Bitte neu laden, nicht erneut speichern.");
   const rawRecord=typeof data.record.profile==="string"?JSON.parse(data.record.profile):data.record;
   const next=publicPersonnel(parsePersonnel(JSON.stringify([data.record]))[0]);
   const version=changed?nextPersonnelVersion(current.version):current.version;
   if(next.version!==version||!sameUnchangedPersonnel(current,next)||!sameCapabilityPolicy(normalizeCapabilityPolicy(rawRecord.capabilityPolicy),changes))throw new PersonnelError(502,"Fähigkeitenveröffentlichung nicht eindeutig bestätigt. Bitte neu laden, nicht erneut speichern.");
   if(changed)await observePersonnel(config.directoryUrl,next,session.user.email||session.user.id,"published");
   return json({version:1,ok:true,changed,record:next});
  }
  if(!b||!["publish","publishAvatar"].includes(b.action)||!validMemberId(b.memberId)||!validPersonnelVersion(b.expectedVersion))return json({error:"Ungültige Änderungsanfrage."},400);
  const avatar=b.action==="publishAvatar";
  if(avatar&&(Object.keys(b).sort().join(",")!=="action,expectedVersion,image,memberId"||!validPersonnelAvatar(b.image)))return json({error:"Ungültiges oder nicht unterstütztes Profilbild."},400);
  const state=await load(config);if(!state.writeEnabled)return json({error:"Diese AI-Workforce unterstützt keine operative Personalaktenverwaltung."},409);
  const current=state.rows.find(p=>p.memberId===b.memberId);if(!current||current.version!==b.expectedVersion)return json({error:"Personalakte wurde geändert. Bitte neu laden und vergleichen."},409);
  let expected,changes;try{expected=avatar?editablePersonnel(current):normalizeEditable(b.expected);changes=avatar?{...expected,profile:{...expected.profile,image:b.image}}:normalizeEditable(b.changes);}catch{return json({error:"Ungültige Personalaktenwerte."},400);}
  if((expected.mail!==undefined)!==(changes.mail!==undefined)||changes.mail&&(!current.mailConfiguration||!current.mailConfiguration.addressEditable&&changes.mail.email!==current.profile.email))return json({error:"E-Mail-Konfiguration nicht unterstützt oder Adresse schreibgeschützt."},400);
  if((expected.modelId!==undefined)!==(changes.modelId!==undefined)||changes.modelId!==undefined&&(!current.modelConfiguration||changes.modelId!==null&&!current.modelConfiguration.allowedModelIds.includes(changes.modelId)))return json({error:"Modell nicht freigegeben oder nicht bearbeitbar."},400);
  if((expected.autonomy!==undefined)!==(changes.autonomy!==undefined)||changes.autonomy!==undefined&&current.autonomy===undefined)return json({error:"Autonomiestufe nicht bearbeitbar."},400);
  if((expected.contactPersonId!==undefined)!==(changes.contactPersonId!==undefined)||changes.contactPersonId!==undefined&&current.contactPersonId===undefined)return json({error:"Bezugsperson nicht bearbeitbar."},400);
  if(changes.contactPersonId&&changes.contactPersonId!==expected.contactPersonId&&!(await contactOptions()).some(o=>o.personId===changes.contactPersonId))return json({error:"Bezugsperson ist kein Portal-Benutzer."},400);
  if((expected.reachability!==undefined)!==(changes.reachability!==undefined)||changes.reachability!==undefined&&current.reachability===undefined)return json({error:"Erreichbarkeit nicht bearbeitbar."},400);
  if(!sameEditable(editablePersonnel(current,expected.mail!==undefined,expected.modelId!==undefined,expected.autonomy!==undefined,expected.contactPersonId!==undefined,expected.reachability!==undefined),expected))return json({error:"Personalakte wurde geändert. Bitte neu laden und vergleichen."},409);
  const session=await getAuth().api.getSession({headers:req.headers});if(!session)return json({error:"Anmeldung erforderlich."},401);
  await observePersonnel(config.directoryUrl,current);
  const changed=!sameEditable(expected,changes);
  const {data}=await request(config,undefined,{action:"publish",memberId:b.memberId,expectedVersion:b.expectedVersion,expected,changes});
  if(data.ok!==true||data.changed!==changed||!data.record)throw new PersonnelError(502,"Veröffentlichung nicht eindeutig bestätigt. Bitte neu laden, nicht erneut speichern.");
  const next=publicPersonnel(parsePersonnel(JSON.stringify([data.record]))[0]);
  if(next.memberId!==current.memberId||next.workflowId!==current.workflowId||next.version!==(changed?nextPersonnelVersion(current.version):current.version)||!sameEditable(editablePersonnel(next,changes.mail!==undefined,changes.modelId!==undefined,changes.autonomy!==undefined,changes.contactPersonId!==undefined,changes.reachability!==undefined),changes)||next.reachability!==(changes.reachability!==undefined?changes.reachability:current.reachability)||next.autonomy!==(changes.autonomy!==undefined?changes.autonomy:current.autonomy)||next.contactPersonId!==(changes.contactPersonId!==undefined?changes.contactPersonId:current.contactPersonId)||next.profile.email!==(changes.mail?.email??current.profile.email)||next.mailConfiguration?.signature!==(changes.mail?.signature??current.mailConfiguration?.signature)||next.mailConfiguration?.addressEditable!==current.mailConfiguration?.addressEditable||next.modelConfiguration?.selectedModelId!==(changes.modelId!==undefined?changes.modelId:current.modelConfiguration?.selectedModelId))throw new PersonnelError(502,"Veröffentlichung nicht eindeutig bestätigt. Bitte neu laden, nicht erneut speichern.");
  if(changed)await observePersonnel(config.directoryUrl,next,session.user.email||session.user.id,"published");
  return json({version:1,ok:true,changed,record:next});
 }catch(e){return failure(e);}
}
