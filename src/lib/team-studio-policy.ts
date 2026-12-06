type TeamDraft={name:string;agentIds:readonly string[];mission?:string};
export function teamChanges(previous:TeamDraft|undefined,draft:TeamDraft){
  const old=new Set(previous?.agentIds??[]),next=new Set(draft.agentIds);
  return {added:[...next].filter(id=>!old.has(id)),removed:[...old].filter(id=>!next.has(id)),nameChanged:previous?previous.name!==draft.name.trim():false,missionChanged:(previous?.mission??"")!==(draft.mission?.trim()??"")};
}
export function teamDirty(previous:TeamDraft|undefined,draft:TeamDraft){
  const diff=teamChanges(previous,draft);
  return previous?Boolean(diff.added.length||diff.removed.length||diff.nameChanged||diff.missionChanged):Boolean(draft.name.trim()||draft.agentIds.length||draft.mission?.trim());
}
