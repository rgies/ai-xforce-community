export const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const clean=(v:unknown,max:number):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const numeric=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e12;
const index=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=5;
const taskId=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=1&&v<=2147483647;
export type ProposalRef={transfer_id:string;proposal_index:number};
export function parseProposalRef(v:string):ProposalRef|null{
 const [id,n,...rest]=v.split(":");const i=Number(n);
 return uuid(id)&&index(i)&&!rest.length&&String(i)===n?{transfer_id:id,proposal_index:i}:null;
}
export type ExperimentPlan={metric:string;unit:string;baseline:number;target:number;direction:"lower"|"higher";method:string;guard:string;baseline_evidence:string};
export type ExperimentEvaluation={actual:number;guard_passed:boolean;evidence:string;assessment:string};
export type ExperimentTaskDraft={title:string;description:string;expectedOutcome:string;triggerType:"manual";completionMode:"review"};
export type Outcome="target_met"|"target_missed"|"guard_failed";
export type Experiment={id:string;transfer_id:string;proposal_index:number;plan:ExperimentPlan;created_at:string;task_id:number|null;learning_id:string|null;evaluated_at:string|null;evaluation:(ExperimentEvaluation&{outcome:Outcome;improvement_delta:number})|null};
export type ExperimentDetail={found:false}|{found:true;experiment:Experiment;experiment_id:string;task_created:false;task_draft:ExperimentTaskDraft;already_evaluated:boolean};
export type ExperimentSummary={planned:number;evaluated:number;pending:number;target_met:number;target_missed:number;guard_failed:number};
export type ExperimentReceipt={stored:true;created:boolean;experiment_id:string;learning_id:string;outcome:Outcome;improvement_delta?:number};
export type ExperimentRequest={action:"summary";payload:Record<string,never>}|{action:"get";payload:ProposalRef|{experiment_id:string}}|{action:"plan";payload:ProposalRef&{approved:true;plan:ExperimentPlan}}|{action:"evaluate";payload:{approved:true;experiment_id:string;task_id:number;evaluation:ExperimentEvaluation}};
const plan=(p:unknown):ExperimentPlan|null=>{
 if(!obj(p)||!clean(p.metric,150)||!clean(p.unit,50)||!numeric(p.baseline)||!numeric(p.target)||
 (p.direction!=="lower"&&p.direction!=="higher")||!clean(p.method,1500)||!clean(p.guard,500)||!clean(p.baseline_evidence,1000))return null;
 if(p.direction==="lower"?p.target>=p.baseline:p.target<=p.baseline)return null;
 return {metric:p.metric.trim(),unit:p.unit.trim(),baseline:p.baseline,target:p.target,direction:p.direction,method:p.method.trim(),guard:p.guard.trim(),baseline_evidence:p.baseline_evidence.trim()};
};
const evaluation=(e:unknown):ExperimentEvaluation|null=>obj(e)&&numeric(e.actual)&&typeof e.guard_passed==="boolean"&&clean(e.evidence,1000)&&clean(e.assessment,1500)?{actual:e.actual,guard_passed:e.guard_passed,evidence:e.evidence.trim(),assessment:e.assessment.trim()}:null;
export function parseExperimentRequest(v:unknown):ExperimentRequest|null{
 if(!obj(v)||!obj(v.payload))return null;const p=v.payload;
 if(v.action==="summary")return {action:"summary",payload:{}};
 if(v.action==="get"){
  if(uuid(p.experiment_id))return {action:"get",payload:{experiment_id:p.experiment_id}};
  if(uuid(p.transfer_id)&&index(p.proposal_index))return {action:"get",payload:{transfer_id:p.transfer_id,proposal_index:p.proposal_index}};
  return null;
 }
 if(p.approved!==true)return null;
 if(v.action==="plan"&&uuid(p.transfer_id)&&index(p.proposal_index)){const m=plan(p.plan);return m?{action:"plan",payload:{approved:true,transfer_id:p.transfer_id,proposal_index:p.proposal_index,plan:m}}:null;}
 if(v.action==="evaluate"&&uuid(p.experiment_id)&&taskId(p.task_id)){const e=evaluation(p.evaluation);return e?{action:"evaluate",payload:{approved:true,experiment_id:p.experiment_id,task_id:p.task_id,evaluation:e}}:null;}
 return null;
}
const outcome=(v:unknown):v is Outcome=>v==="target_met"||v==="target_missed"||v==="guard_failed";
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
export function parseExperimentDetail(v:unknown):ExperimentDetail|null{
 if(!obj(v))return null;if(v.found===false)return {found:false};
 if(v.found!==true||!obj(v.experiment)||!obj(v.task_draft)||v.task_created!==false)return null;
 const x=v.experiment,d=v.task_draft,m=plan(x.plan);
 if(!uuid(x.id)||v.experiment_id!==x.id||!uuid(x.transfer_id)||!index(x.proposal_index)||!date(x.created_at)||!m||
 !clean(d.title,150)||!clean(d.description,4000)||!clean(d.expectedOutcome,2000)||d.triggerType!=="manual"||d.completionMode!=="review"||
 !d.description.split("\n").includes("[Learning Experiment: "+x.id+"]"))return null;
 let e:Experiment["evaluation"]=null;
 if(x.evaluation!==null){const p=evaluation(x.evaluation);if(!p||!obj(x.evaluation)||!outcome(x.evaluation.outcome)||!(typeof x.evaluation.improvement_delta==="number"&&Number.isFinite(x.evaluation.improvement_delta)&&Math.abs(x.evaluation.improvement_delta)<=2e12)||!taskId(x.task_id)||!uuid(x.learning_id)||!date(x.evaluated_at))return null;e={...p,outcome:x.evaluation.outcome,improvement_delta:x.evaluation.improvement_delta};}
 else if(x.task_id!==null||x.learning_id!==null||x.evaluated_at!==null)return null;
 if(v.already_evaluated!==Boolean(e))return null;
 return {found:true,experiment_id:x.id,task_created:false,already_evaluated:Boolean(e),experiment:{id:x.id,transfer_id:x.transfer_id,proposal_index:x.proposal_index,plan:m,created_at:x.created_at,task_id:x.task_id as number|null,learning_id:x.learning_id as string|null,evaluated_at:x.evaluated_at as string|null,evaluation:e},task_draft:{title:d.title,description:d.description,expectedOutcome:d.expectedOutcome,triggerType:"manual",completionMode:"review"}};
}
export function parseExperimentSummary(v:unknown):ExperimentSummary|null{
 if(!obj(v))return null;
 const keys=["planned","evaluated","pending","target_met","target_missed","guard_failed"] as const;
 if(!keys.every(k=>typeof v[k]==="number"&&Number.isSafeInteger(v[k])&&(v[k] as number)>=0))return null;
 const s=Object.fromEntries(keys.map(k=>[k,v[k]])) as ExperimentSummary;
 return s.planned===s.pending+s.evaluated&&s.evaluated===s.target_met+s.target_missed+s.guard_failed?s:null;
}
export function parseExperimentReceipt(v:unknown,id:string):ExperimentReceipt|null{
 if(!obj(v)||v.stored!==true||typeof v.created!=="boolean"||v.experiment_id!==id||!uuid(v.learning_id)||!outcome(v.outcome)||(v.improvement_delta!==undefined&&!(typeof v.improvement_delta==="number"&&Number.isFinite(v.improvement_delta)&&Math.abs(v.improvement_delta)<=2e12)))return null;
 return {stored:true,created:v.created,experiment_id:id,learning_id:v.learning_id,outcome:v.outcome,...(typeof v.improvement_delta==="number"?{improvement_delta:v.improvement_delta}:{})};
}
