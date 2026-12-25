import {test} from "node:test";
import {strict as assert} from "node:assert";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const url=new URL("../src/lib/task-contract.ts",import.meta.url).href;
test("Task contract enforces assignment scope, revision, archive, tag filtering and limits",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskDraft,parseTaskRow,parseTaskList,assignmentAvailable,visibleTasks,canStartTask,isActiveTask} from "+JSON.stringify(url)+";",
  'const agents=[{id:"agent-a",name:"A"},{id:"agent-b",name:"B"}],teams=[{id:"default",name:"Team",agentIds:["agent-a","agent-b"]}];',
  'const base={title:"Task",description:"Context",expectedOutcome:"Outcome",tags:["Research","research"],assigneeType:"agent",assigneeId:"agent-a",teamContextId:"default",priority:"normal",dueAt:null};',
  'const draft=parseTaskDraft(base);if(draft.tags.length!==1||!assignmentAvailable(draft,agents,teams))throw Error("agent context");',
  'if(assignmentAvailable({...draft,teamContextId:"12345678-1234-1234-1234-123456789abc"},agents,teams)||!assignmentAvailable({...draft,teamContextId:""},agents,teams))throw Error("scope");',
  'if(!assignmentAvailable({...draft,assigneeType:"team",assigneeId:"default",teamContextId:""},agents,teams)||assignmentAvailable({...draft,assigneeType:"team",assigneeId:"default",teamContextId:""},agents.slice(0,1),teams))throw Error("team availability");',
  'for(const bad of [{...base,assigneeType:"human"},{...base,assigneeType:"team",assigneeId:"default"},{...base,tags:Array(13).fill("a")},{...base,title:""},{...base,dueAt:"bad"}]){let rejected=false;try{parseTaskDraft(bad)}catch{rejected=true}if(!rejected)throw Error("bad input");}',
  'const row={...draft,tags:JSON.stringify(draft.tags),id:1,revision:1,status:"open",triggerType:"manual",completionMode:"review",result:"",executionId:"",runId:"",createdAt:"2026-12-01T12:00:00Z",updatedAt:"2026-12-01T12:00:00Z",lastRunAt:null,completedAt:null};',
  'const t=parseTaskRow(row);const done=parseTaskRow({...row,id:2,status:"done",completedAt:row.updatedAt});if(!canStartTask(t)||canStartTask({...t,status:"uncertain"})||isActiveTask(done))throw Error("status");',
  'if(visibleTasks([t,done],true,"context",["research"],"priority",x=>x.assigneeId).length!==1||visibleTasks([t,done],false,"",[],"name",x=>x.assigneeId)[0].id!==2)throw Error("filter");',
  'if(parseTaskList({version:1,tasks:[row],nextCursor:null}).tasks.length!==1)throw Error("list");',
  'let rejected=false;try{parseTaskList({version:1,tasks:[row,row],nextCursor:null})}catch{rejected=true}if(!rejected)throw Error("duplicate");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});
test("Task route uses verified user context and does not forward arbitrary identities or run ids",()=>{
 const s=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.match(s,/guardWorkforceRequest\(request,\{write:true\}\)/);
 assert.match(s,/if\(!scoped&&!admin\)/);
 const caller=readFileSync(new URL("../src/lib/task-server.ts",import.meta.url),"utf8");
 assert.match(s,/taskCaller\(session\.user,config\)/);assert.match(caller,/getDirectoryAccess\(user\.id,user\.role,config\.directoryUrl/);assert.match(caller,/update\(user\.id\)/);
 assert.match(s,/validTaskProjection\(actor,task\)/);
 assert.match(s,/if\(action==="delete"&&!admin\)/);
 assert.match(s,/payload\.runId=randomUUID\(\)/);
 assert.match(s,/readPersonalProfile\(userId,session\.user\.name\)/);
 assert.doesNotMatch(s,/body\.userContext|body\.runId|body\.createdBy/);
});

test("Task scheduling, date clearing and independent review contract",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskDraft,parseTaskRow,parseTaskList,assignmentAvailable,localScheduleInput,localScheduleToIso} from "+JSON.stringify(url)+";",
  'const agents=[{id:"agent-a",name:"A"},{id:"agent-b",name:"B"},{id:"agent-c",name:"C"}],teams=[{id:"default",name:"Team",agentIds:["agent-a","agent-b"]}];',
  'const base={title:"Task",description:"Context",expectedOutcome:"Outcome",tags:[],assigneeType:"agent",assigneeId:"agent-a",teamContextId:"",priority:"normal",dueAt:null};',
  'const schedule={firstAt:"2026-12-10T07:00:00.000Z",frequency:"weekly",timeZone:"Europe/Berlin",paused:false};',
  'const draft=parseTaskDraft({...base,triggerType:"recurring",completionMode:"agent",reviewerId:"agent-b",schedule});if(draft.dueAt!==null||draft.schedule.frequency!=="weekly"||draft.reviewerId!=="agent-b"||!assignmentAvailable(draft,agents,teams))throw Error("draft");',
  'if(parseTaskDraft({...base,dueAt:"2026-12-10"}).dueAt===null||parseTaskDraft({...base,dueAt:null}).dueAt!==null)throw Error("clear");',
  'if(assignmentAvailable({...draft,assigneeType:"team",assigneeId:"default"},agents,teams)||!assignmentAvailable({...draft,assigneeType:"team",assigneeId:"default",reviewerId:"agent-c"},agents,teams))throw Error("independence");',
  'for(const bad of [{...draft,reviewerId:"agent-a"},{...draft,expectedOutcome:""},{...draft,schedule:{...schedule,timeZone:"invalid"}},{...draft,schedule:{...schedule,frequency:"once"}}]){let rejected=false;try{parseTaskDraft(bad)}catch{rejected=true}if(!rejected)throw Error("invalid rule");}',
  'if(localScheduleInput("2027-03-29T06:00:00.000Z","Europe/Berlin")!=="2027-03-29T08:00"||localScheduleToIso("2027-03-29T08:00","Europe/Berlin")!=="2027-03-29T06:00:00.000Z"||localScheduleToIso("2027-03-28T02:30","Europe/Berlin")!=="")throw Error("timezone");',
  'const row={...draft,tags:"[]",scheduleRule:JSON.stringify(schedule),id:1,revision:1,status:"agentReview",result:"Outcome",executionId:"",runId:"12345678-1234-4234-8234-123456789abc",createdAt:"2026-12-01T12:00:00Z",updatedAt:"2026-12-01T12:00:00Z",lastRunAt:null,completedAt:null,nextRunAt:schedule.firstAt,runHistory:"[]",reviewNote:""};',
  'const t=parseTaskRow(row);if(t.status!=="agentReview"||t.nextRunAt!==schedule.firstAt||!parseTaskList({version:1,tasks:[{...row,expectedOutcome:"",result:""}],nextCursor:null,automationAvailable:true}).automationAvailable)throw Error("row");',
  'if(parseTaskList({version:1,tasks:[],nextCursor:null}).automationAvailable)throw Error("legacy capability");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});
test("Task UI explicitly clears date and keeps scheduler-only actions outside browser API",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.match(ui,/Fälligkeitsdatum entfernen/);assert.match(ui,/change\(\{dueAt:null\}\)/);
 assert.match(route,/createV2/);assert.doesNotMatch(route,/"scheduledStart"|"reviewResult"/);
});

test("Task navigation, archive semantics and persistent non-mutating dialog controls",()=>{
 const layout=readFileSync(new URL("../src/app/dashboard/layout.tsx",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 const contract=readFileSync(new URL("../src/lib/task-contract.ts",import.meta.url),"utf8");
 assert.ok(layout.indexOf('href="/dashboard/chat"')<layout.indexOf('href="/dashboard/tasks"')&&layout.indexOf('href="/dashboard/tasks"')<layout.indexOf('href="/dashboard/teams"'));
 assert.match(ui,/<footer key=\{editor\?"editor":"details"\} className="task-dialog-footer">/);
 assert.match(ui,/onClick=\{closeDrawer\}>Schließen<\/button>/);
 assert.match(ui,/onClick=\{\(\)=>void mutate\("cancel",selected\)\}>Aufgabe archivieren/);
 assert.match(ui,/form="task-editor-form"/);
 assert.match(contract,/cancelled:"Archiviert"/);
 assert.match(css,/grid-template-rows:auto minmax\(0,1fr\) auto/);
 assert.match(css,/\.task-dialog-scroll\{[^}]*overflow-y:auto/);
});
test("Task hero is decorative, visibility-gated and reduced-motion aware",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const motion=readFileSync(new URL("../src/components/task-hero-motion.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 assert.match(ui,/<TaskHeroMotion enabled=\{!dialogOpen\}/);
 const visibility=readFileSync(new URL("../src/components/use-hero-motion-visibility.ts",import.meta.url),"utf8");
 assert.match(motion,/useHeroMotionVisibility/);assert.match(visibility,/IntersectionObserver/);assert.match(visibility,/visibilityState==="visible"/);
 assert.match(motion,/Symbolischer Aufgabenfluss/);assert.doesNotMatch(motion,/fetch\(|setInterval\(|requestAnimationFrame\(/);
 assert.match(css,/prefers-reduced-motion:reduce[^\n]*task-hero-motion/);
 assert.match(css,/data-animate=true[^\n]*animation-play-state:running/);
});

test("Extended schedules validate interval, weekdays, anchor and capability; legacy schedules are unchanged",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskDraft,parseTaskList,scheduleWeekday} from "+JSON.stringify(url)+";",
  'const base={title:"Task",description:"Context",expectedOutcome:"Outcome",tags:[],assigneeType:"agent",assigneeId:"agent-a",teamContextId:"",priority:"normal",triggerType:"recurring"};',
  'const s={firstAt:"2026-12-04T00:30:00Z",frequency:"monthlyWeekday",timeZone:"Europe/Berlin",paused:false};',
  'const n=parseTaskDraft({...base,schedule:s});if(n.schedule.frequency!=="monthlyWeekday"||scheduleWeekday(s.firstAt,s.timeZone)!==5)throw Error("monthly ordinal");',
  'const w=parseTaskDraft({...base,schedule:{...s,frequency:"weekly",interval:2,weekdays:[5,1,3]}});if(w.schedule.interval!==2||w.schedule.weekdays.join(",")!=="1,3,5")throw Error("weekly mask");',
  'const legacy=parseTaskDraft({...base,schedule:{...s,frequency:"monthly",interval:1}});if(legacy.schedule.interval!==undefined)throw Error("legacy canonical shape");',
  'for(const schedule of [{...s,interval:0},{...s,interval:366},{...s,interval:1.5},{...s,weekdays:[5]},{...s,frequency:"weekly",weekdays:[1,3]},{...s,frequency:"weekly",weekdays:[5,5]},{...s,frequency:"weekly",weekdays:[5,7]}]){let rejected=false;try{parseTaskDraft({...base,schedule})}catch{rejected=true}if(!rejected)throw Error("invalid extension");}',
  'if(parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true}).extendedScheduleAvailable||!parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true,extendedScheduleAvailable:true}).extendedScheduleAvailable)throw Error("capability");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.match(ui,/extendedScheduleAvailable&&<option value="monthlyWeekday"/);
 assert.match(route,/createV3/);assert.match(route,/editV3/);
});

test("Permanent deletion is archive-only, capability-gated and requires an exact receipt",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {TASK_STATUSES,canDeleteTask,parseTaskDeletion,parseTaskList} from "+JSON.stringify(url)+";",
  'for(const status of TASK_STATUSES)if(canDeleteTask({status})!==["done","cancelled"].includes(status))throw Error("archive only");',
  'if(parseTaskDeletion({version:1,deletedId:5},5)!==5)throw Error("receipt");',
  'for(const v of [{version:1,deletedId:6},{version:2,deletedId:5},{version:1},{version:1,deletedId:"5"}]){let rejected=false;try{parseTaskDeletion(v,5)}catch{rejected=true}if(!rejected)throw Error("bad receipt");}',
  'const base={version:1,tasks:[],nextCursor:null};if(parseTaskList(base).permanentDeleteAvailable||!parseTaskList({...base,permanentDeleteAvailable:true}).permanentDeleteAvailable)throw Error("capability");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.ok(ui.includes('permanentDeleteAvailable&&canDeleteTask(selected)&&!confirmDelete'));
 assert.ok(ui.includes('onClick={()=>void mutate("delete",selected)}'));
 assert.ok(ui.includes('if(d.deletedId!==t.id)throw Error'));
 assert.ok(route.includes('parseTaskDeletion(value,payload.id as number)'));
});

// A click on a details button must never become a submit when React switches modes.
test("Opening the task editor cannot submit the newly mounted edit form",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/<footer key=\{editor\?"editor":"details"\} className="task-dialog-footer">/);
 assert.match(ui,/<button type="button" className="secondary" disabled=\{busy\} onClick=\{e=>\{e\.preventDefault\(\);edit\(selected\);\}\}>Bearbeiten<\/button>/);
 assert.match(ui,/<form id="task-editor-form" className="stack" onSubmit=\{save\}>/);
 assert.match(ui,/form="task-editor-form"[^>]*type="submit"/);
 assert.match(ui,/const edit=\(t:Task\)=>\{setError\(""\);setNotice\(""\);if\(!t.canManage\)return;setEditor\(/);
});

test("Scoped facade must confirm its capability and every projected task permission",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskRow,parseTaskList} from "+JSON.stringify(url)+";",
  'const row={title:"Task",description:"Context",expectedOutcome:"Outcome",tags:"[]",assigneeType:"agent",assigneeId:"agent-a",teamContextId:"default",priority:"normal",id:1,revision:1,status:"open",triggerType:"manual",completionMode:"review",result:"",executionId:"",runId:"",createdAt:"2026-12-01T12:00:00Z",updatedAt:"2026-12-01T12:00:00Z",lastRunAt:null,completedAt:null};',
  'const base={version:1,tasks:[row],nextCursor:null};',
  'if(!parseTaskList(base).tasks[0].canManage)throw Error("legacy admin");',
  'for(const v of [base,{...base,taskAccessVersion:1}]){let rejected=false;try{parseTaskList(v,true)}catch{rejected=true}if(!rejected)throw Error("missing scope");}',
  'const peer={...row,ownerName:"Team colleague",mine:false,canManage:false,canDelete:false};const list=parseTaskList({...base,tasks:[peer],taskAccessVersion:1},true);if(list.tasks[0].canManage||list.tasks[0].mine||list.taskAccessVersion!==1)throw Error("peer");',
  'let rejected=false;try{parseTaskRow({...peer,canDelete:true},false,true)}catch{rejected=true}if(!rejected)throw Error("delete");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});

 test("Task editor labels the existing description field as Anweisung",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/<label>Anweisung<textarea[^>]*value=\{editor\.draft\.description\}/);
 assert.doesNotMatch(ui,/<label>Beschreibung<textarea/);
 });

test("Task creation and editing send only the authenticated user profile for durable delegation",()=>{
 const s=readFileSync("src/app/api/workforce/tasks/route.ts","utf8");
 assert.match(s,/\["create","edit","start"\]\.includes\(action\)\?\{personalContext:toPersonalContext\(await readPersonalProfile\(userId,session\.user\.name\)\)/);
 assert.doesNotMatch(s,/body\.userContext|body\.personalContext/);
});

test("Workflow assignment is capability-gated and requires an approved live catalog entry",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskDraft,parseTaskList,parseTaskWorkflowDirectory,assignmentAvailable} from "+JSON.stringify(url)+";",
  'const draft=parseTaskDraft({title:"Radar",description:"",expectedOutcome:"",tags:[],assigneeType:"workflow",assigneeId:"workflow-1",teamContextId:"",priority:"normal",completionMode:"auto"});',
  'const catalog=parseTaskWorkflowDirectory({version:1,workflowTasksAvailable:true,workflows:[{id:"workflow-1",name:"Radar"}]});',
  'if(!assignmentAvailable(draft,[],[],catalog)||assignmentAvailable(draft,[],[],[])||assignmentAvailable({...draft,teamContextId:"default"},[],[],catalog))throw Error("workflow allowlist");',
  'if(parseTaskList({version:1,tasks:[],nextCursor:null,workflowTasksAvailable:true}).workflowTasksAvailable||!parseTaskList({version:1,tasks:[],nextCursor:null,taskAccessVersion:1,workflowTasksAvailable:true}).workflowTasksAvailable)throw Error("workflow capability");',
  'for(const v of [{version:1,workflows:[]},{version:1,workflowTasksAvailable:true,workflows:[{id:"bad id",name:"x"}]},{version:1,workflowTasksAvailable:true,workflows:[...catalog,...catalog]}]){let rejected=false;try{parseTaskWorkflowDirectory(v)}catch{rejected=true}if(!rejected)throw Error("invalid catalog");}',
  'let rejected=false;try{parseTaskDraft({...draft,teamContextId:"default"})}catch{rejected=true}if(!rejected)throw Error("workflow team context");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.match(ui,/Tag XForce Task/);assert.match(ui,/workflowTasksAvailable&&<button/);
 assert.match(route,/action==="workflowDirectory"&&!admin/);
});

test("Workflow scope is capability-gated and shares the scope filter with tags and archive",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.ok(ui.includes('["workflow","Workflows"]'));
 assert.ok(ui.includes('id!=="workflow"||workflowTasksAvailable'));
 assert.ok(ui.includes('shown.filter(t=>(!!handovers[t.id]||matchesTaskScope(t,scope,!!sprints[t.id]?.pending)&&matchesFilter(t))&&(status==="backlog"?t.status==="backlog":t.status!=="backlog"))'));
 assert.ok(ui.includes('scopedTasks.filter(t=>isActiveTask(t)===active)'));
 assert.ok(ui.includes('visibleTasks(scopedTasks,active,search,selectedTags,sort,assigneeName)'));
 assert.ok(ui.includes('setScope(old=>old==="workflow"?"all":old)'));
});


test("Permanent manual tasks have no schedule and require an advertised capability",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskDraft,parseTaskList,parseTaskRow,canStartTask,isActiveTask} from "+JSON.stringify(url)+";",
  'const base={title:"Radar",tags:[],assigneeType:"workflow",assigneeId:"workflow-1",priority:"normal",triggerType:"manualRepeat",completionMode:"auto"};',
  'const draft=parseTaskDraft(base);if(draft.triggerType!=="manualRepeat"||draft.schedule!==null)throw Error("manual repeat");',
  'const row={...draft,tags:"[]",id:1,revision:3,status:"open",result:"OK",executionId:"1",runId:"",createdAt:"2026-12-01T12:00:00Z",updatedAt:"2026-12-01T12:00:00Z",lastRunAt:null,completedAt:null,nextRunAt:null,runHistory:"[]"};',
  'const task=parseTaskRow(row);if(!isActiveTask(task)||!canStartTask(task)||task.nextRunAt!==null)throw Error("start ready");',
  'if(parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true}).manualRepeatAvailable||!parseTaskList({version:1,tasks:[row],nextCursor:null,automationAvailable:true,manualRepeatAvailable:true}).manualRepeatAvailable)throw Error("capability");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/Manuell starten \(dauerhaft\)/);assert.ok(ui.includes('triggerType==="manualRepeat"'));
});

test("Only executing task cards animate, with visibility and reduced-motion safeguards",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 assert.ok(ui.includes('const executing=status==="running"||status==="reviewing"'));
 assert.ok(ui.includes('data-animate={executing&&!waiting&&enabled&&visible}'));
 assert.ok(ui.includes('enabled={!dialogOpen} key={t.id}><div className="task-card-top">'));
 assert.ok(css.includes('.task-card[data-animate=true]::before{animation:task-execution-frame'));
 assert.ok(css.includes('inset:-1px;border:2px solid var(--task-run-accent);border-radius:inherit;box-shadow:'));
 assert.ok(css.includes('@keyframes task-execution-frame{0%,100%{opacity:.35}50%{opacity:1}}'));
 assert.ok(css.includes('@media(prefers-reduced-motion:reduce){.task-card[data-animate=true]::before,.task-card[data-animate=true] .task-status::before{animation:none}}'));
 assert.ok(ui.includes('placeholder="Kurze Bezeichnung der Aufgabe"'));
 assert.ok(ui.includes('title:"",description:""'));
});

 test("Active task cards edit directly and expose permission-gated actions without a new API",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 assert.ok(ui.includes('t.canManage&&canEditTask(t)&&<button type="button" className="secondary" disabled={busy} onClick={()=>void openTask(t,"edit")}>Bearbeiten'));
 assert.ok(ui.includes('const d=await readDetail(t);replaceTask(d.task);setSelected(d.task);if(mode==="edit"&&d.task.canManage&&canEditTask(d.task))'));
 assert.ok(ui.includes('onDetails={()=>void openTask(t)} onComplete={()=>void mutate("complete",t)} onArchive={()=>void openTask(t,"archive")}'));
 assert.ok(ui.includes('const canClose=task.canManage&&canCloseTask(task),'));
 assert.ok(ui.includes('mode==="archive"&&d.task.canManage&&canArchiveTask(d.task)'));
 assert.ok(ui.includes('if(editorFromCard.current){editorFromCard.current=false;setSelected(null);}'));
 assert.match(css,/\.task-card \.task-actions\{flex-wrap:nowrap/);
 });

test("Scheduled task cards toggle schedule.paused via the existing edit action",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 assert.ok(ui.includes('{t.schedule&&<button type="button" role="switch" className="task-switch" aria-checked={!t.schedule.paused}'));
 assert.ok(ui.includes('disabled={busy||!t.canManage||!canEditTask(t)} onClick={()=>void toggleSchedule(t)}'));
 assert.ok(ui.includes('const {task:fresh}=await readDetail(t);if(!fresh.canManage||!canEditTask(fresh)||!fresh.schedule)'));
 assert.ok(ui.includes('request({action:"edit",id:fresh.id,revision:fresh.revision,task:{...draftOf(fresh),schedule:{...fresh.schedule,paused}}'));
 assert.ok(css.includes('.task-switch[aria-checked=true]{background:var(--color-brand-navy)}'));
});

test("Abnahme: new tasks default to no acceptance; wording separates acceptance from approvals",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/completionMode:automationAvailable\?"auto":"review"/);
 assert.match(ui,/<EditorSection title="Abnahme"/);
 assert.doesNotMatch(ui,/Ergebnisfreigabe|Freigabe durch|Freigeber/);
});
test("Task page recounts the inbox when a known task enters acceptance or plan approval",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--no-warnings","--input-type=module","-e",[
  "import {enteredOwnerWait as e,waitsOnOwner} from "+JSON.stringify(url)+";",
  'const t=(id,status)=>({id,status});',
  'if(!e([t(1,"running")],[t(1,"review")])||!e([t(1,"agentReview")],[t(1,"review")])||!e([t(2,"running")],[t(2,"approval")]))throw Error("enter");',
  'if(e([],[t(1,"review")])||e([t(1,"review")],[t(1,"review")])||e([t(1,"approval")],[t(1,"review")])||e([t(1,"review")],[t(1,"done")])||e([t(1,"running")],[t(1,"reviewing")])||e([t(1,"running")],[t(2,"review")]))throw Error("no event");',
  'if(waitsOnOwner("agentReview")||waitsOnOwner("waiting")||!waitsOnOwner("review"))throw Error("states");',
 ].join("\n")],{encoding:"utf8"});
 assert.equal(run.status,0,run.stderr);
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/if\(enteredOwnerWait\(seenTasks\.current,tasks\)\)window\.dispatchEvent\(new Event\(INBOX_EVENT\)\);seenTasks\.current=tasks;/);
});

test("task details put the result before the history and keep the instruction collapsible",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 assert.doesNotMatch(ui,/Ausführung &amp; Abnahme<\/h3>/);
 assert.match(ui,/className="task-labels task-meta"/);
 assert.match(ui,/aria-expanded=\{instructionOpen\}/);
 assert.match(css,/\.task-clamp\{[^}]*-webkit-line-clamp:4/);
 const result=ui.indexOf('className="task-section task-result"'),history=ui.indexOf("Ausführungshistorie");
 assert.ok(result>0&&result<history,"Ergebnis steht vor der Ausführungshistorie");
 assert.match(ui,/Noch kein Ergebnis/);
 assert.match(ui,/selected\.assigneeType!=="human"&&selected\.canReview&&<button className="task-primary"/);
});

test("Review rating at acceptance: optional level and one sentence, kept in the run receipt",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  "import {parseTaskReview,parseTaskRow,parseTaskList} from "+JSON.stringify(url)+";",
  'const r=parseTaskReview({rating:"ok",note:"  Kunde   lobt das Layout. "});if(r.rating!=="ok"||r.note!=="Kunde lobt das Layout.")throw Error("review");',
  'if(parseTaskReview({rating:"",note:"  "})!==null)throw Error("empty review");',
  'for(const bad of [{rating:"meh"},{note:"x".repeat(301)},{rating:"ok",by:"x"},[],"ok"]){let rejected=false;try{parseTaskReview(bad)}catch{rejected=true}if(!rejected)throw Error("bad review "+JSON.stringify(bad));}',
  'const row={title:"T",description:"",expectedOutcome:"",tags:"[]",assigneeType:"agent",assigneeId:"agent-a",teamContextId:"",priority:"normal",dueAt:null,id:1,revision:2,status:"done",triggerType:"manual",completionMode:"review",result:"",executionId:"",runId:"",createdAt:"2026-12-01T12:00:00Z",updatedAt:"2026-12-01T12:00:00Z",lastRunAt:null,completedAt:"2026-12-01T12:00:00Z",runHistory:JSON.stringify([{runId:"11111111-1111-4111-8111-111111111111",finishedAt:"2026-12-01T12:00:00Z",rating:"good",ratingNote:"Gut erklärt.",reviewedBy:"Robert"},{runId:"22222222-2222-4222-8222-222222222222",finishedAt:"2026-12-02T12:00:00Z",rating:"great"}])};',
  'const t=parseTaskRow(row);if(t.runHistory[0].rating!=="good"||t.runHistory[0].ratingNote!=="Gut erklärt."||t.runHistory[0].reviewedBy!=="Robert"||t.runHistory[1].rating!=="")throw Error("receipt");',
  'if(parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true,reviewRatingAvailable:true}).reviewRatingAvailable!==true||parseTaskList({version:1,tasks:[],nextCursor:null,reviewRatingAvailable:true}).reviewRatingAvailable!==false)throw Error("capability");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const s=readFileSync(new URL("../src/app/api/workforce/tasks/route.ts",import.meta.url),"utf8");
 assert.match(s,/if\(action==="complete"&&body\.review!==undefined\)\{try\{const review=parseTaskReview\(body\.review\)/);
 const w=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(w,/selected\.assigneeType!=="human"&&selected\.canReview&&<>\{openPoints\(selected\)\}\{reviewRatingAvailable&&<TaskReviewInput/);
});

test("Task overview header is one row; the filter button names archive and tags and the search survives a status change",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/components/task-workspace.css",import.meta.url),"utf8");
 const toolbar=ui.slice(ui.indexOf('<div className="task-toolbar">'),ui.indexOf("＋ Neue Aufgabe"));
 for(const part of ["task-scope","task-search","<TaskFilterMenu"])assert.ok(toolbar.includes(part),part);
 assert.doesNotMatch(ui,/className="task-(tabs|filters|heading)/);
 assert.ok(ui.includes('applied=[...(active?[]:["Archiv"]),...(status==="backlog"?["Backlog"]:[]),...KINDS'));
 assert.ok(ui.includes('const tab=(v:StatusView)=>{setStatus(v);setSelectedTags([]);};'));
 assert.ok(ui.includes("geladener Ausschnitt"));
 assert.match(css,/\.task-filter-panel\{[^}]*overscroll-behavior:contain/);
});

test("Task cards waiting on a person share the pending colour of approvals in the chat",()=>{
 const read=f=>readFileSync(new URL("../src/components/"+f,import.meta.url),"utf8");
 const ui=read("task-workspace.tsx"),css=read("task-workspace.css"),chat=read("chat-approvals.css");
 assert.ok(ui.includes('waiting={(t.completionMode==="human"&&t.status==="review"?t.reviewing:waitsOnOwner(t.status))||(t.status==="running"&&!!sprints[t.id]?.pending)}'));
 const background=(source,selector)=>source.slice(source.indexOf(selector+"{")).match(/background:(var\(--[a-z-]+\))/)?.[1];
 assert.equal(background(css,".task-card[data-waiting=true]"),background(chat,".chat-approval[data-status=pending]"));
 assert.ok(css.includes(".task-card[data-waiting=true]::before{content:none}"));
});

test("Aufgaben öffnen gleich im heutigen Aufbau, ohne Sprung nach der ersten Antwort",()=>{
 const ui=readFileSync(new URL("../src/components/task-workspace.tsx",import.meta.url),"utf8");
 assert.match(ui,/const modern=workspace\|\|!loaded;/);
 assert.match(ui,/data-compact=\{modern\}/);
 assert.match(ui,/\{modern\?<div className="xf-hero-metrics task-personal"/);
});

test("Kennzahlen im Aufgabenkopf werden nie schmaler als ihr längstes Wort",()=>{
 const css=readFileSync(new URL("../src/components/task-board.css",import.meta.url),"utf8");
 assert.match(css,/\.xf-hero-metrics\{[^}]*grid-template-columns:repeat\(3,minmax\(min-content,1fr\)\)/);
 assert.match(css,/@media\(max-width:980px\)\{[^\n]*\.task-hero-motion\{display:none\}/);
});
