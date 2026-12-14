export type Mention = { start: number; end: number; query: string };

/** Finds the @mention directly before the caret; never guesses the recipient. */
export function findMention(text: string, caret: number): Mention | null {
  const left = text.slice(0, Math.max(0, Math.min(text.length, caret)));
  const match = /(^|[\s(])@([\p{L}\p{N}._-]*)$/u.exec(left);
  if (!match) return null;
  return { start: left.length - match[2].length - 1, end: left.length, query: match[2] };
}

export function insertMention(text: string, mention: Mention, name: string) {
  const before = text.slice(0, mention.start);
  const inserted = "@" + name + " ";
  return {
    text: before + inserted + text.slice(mention.end).replace(/^ +/, ""),
    caret: before.length + inserted.length,
  };
}

/** Nachricht ohne führende @Erwähnung(en) dieses Empfängers; die Auswahl steht schon fest (nicht in Protokoll und Gedächtnis). */
export function withoutLeadingMention(text:string,name:string):string {
  let rest=text.trim();
  const tag=("@"+name).toLocaleLowerCase("de");
  while(rest.slice(0,tag.length).toLocaleLowerCase("de")===tag&&(rest.length===tag.length||/\s/.test(rest[tag.length])))rest=rest.slice(tag.length).trim();
  return rest;
}

/** A manually typed leading @Name must select an exact, unambiguous recipient. */
export function leadingAgentMention<T extends {id:string;name:string}>(text:string,agents:readonly T[]):T|null {
  const clean=text.trim();
  const matches=agents.filter(a=>clean.slice(0,a.name.length+1).toLocaleLowerCase("de")===("@"+a.name).toLocaleLowerCase("de")&&(clean.length===a.name.length+1||/\s/.test(clean[a.name.length+1]))).sort((a,b)=>b.name.length-a.name.length);
  if(!matches.length||matches.length>1&&matches[0].name.length===matches[1].name.length)return null;
  return matches[0];
}
