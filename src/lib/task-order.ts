/** Eigene Reihenfolge je Board-Spalte: nur Darstellung für eine Person, nie Teil der Aufgabe. „Erledigt“ bleibt nach Abschluss sortiert. */
export const SORT_COLUMNS=["todo","doing","blocked","review"] as const;
export type SortColumn=typeof SORT_COLUMNS[number];
export type TaskOrder=Partial<Record<SortColumn,number[]>>;
export const ORDER_MAX=1000;
export const isSortColumn=(c:unknown):c is SortColumn=>SORT_COLUMNS.includes(c as SortColumn);
const validIds=(v:unknown):v is number[]=>Array.isArray(v)&&v.length<=ORDER_MAX&&v.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(v).size===v.length;
/** Gespeichertes ist nur Komfort: Unlesbares zählt als nicht sortiert. */
export function readTaskOrder(value:unknown):TaskOrder{
 const out:TaskOrder={};if(!value||typeof value!=="object")return out;
 for(const c of SORT_COLUMNS){const ids=(value as Record<string,unknown>)[c];if(validIds(ids))out[c]=ids;}
 return out;
}
/** Eine Spalte sortieren oder mit `reset` alles wieder der Automatik überlassen. */
export type OrderChange={reset:true}|{column:SortColumn;ids:number[]};
export function parseOrderChange(value:unknown):OrderChange|null{
 if(!value||typeof value!=="object")return null;const v=value as Record<string,unknown>;
 if(v.reset===true)return {reset:true};
 return isSortColumn(v.column)&&validIds(v.ids)?{column:v.column,ids:v.ids}:null;
}
/** Bekannte Karten in der eigenen Reihenfolge; was neu in der Spalte ist, steht automatisch sortiert darüber und geht so nicht unter. */
export function inOrder<T extends {id:number}>(rows:T[],ids?:readonly number[]):T[]{
 if(!ids)return rows;const at=new Map(ids.map((id,i)=>[id,i]));
 return [...rows.filter(t=>!at.has(t.id)),...rows.filter(t=>at.has(t.id)).sort((a,b)=>at.get(a.id)!-at.get(b.id)!)];
}
/** Eigene Reihenfolge über die automatisch sortierten Spalten legen. */
export const orderBoard=<T extends {id:number},B extends Record<SortColumn,T[]>>(board:B,order:TaskOrder|null):B=>({...board,...Object.fromEntries(SORT_COLUMNS.map(c=>[c,inOrder(board[c],order?.[c])]))});
/** Setzt `id` vor `before` oder ans Ende der sichtbaren Karten. `all` enthält auch Ausgefiltertes, das seinen Platz behält. */
export function placed(all:readonly number[],visible:readonly number[],id:number,before:number|null):number[]{
 const rest=all.filter(x=>x!==id),last=visible.filter(x=>x!==id).at(-1),at=before!==null?rest.indexOf(before):last===undefined?0:rest.indexOf(last)+1;
 return [...rest.slice(0,Math.max(0,at)),id,...rest.slice(Math.max(0,at))];
}
