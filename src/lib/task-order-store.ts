import {portalDataPool} from "@/lib/chat-store";
import {readTaskOrder,type OrderChange,type TaskOrder} from "@/lib/task-order";
let ready:Promise<void>|null=null;
async function ensureSchema(){
 if(!ready)ready=portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.task_board_order (
  user_id TEXT PRIMARY KEY REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
  columns JSONB NOT NULL
 )`).then(()=>{}).catch(error=>{ready=null;throw error;});
 await ready;
}
export async function loadTaskOrder(userId:string):Promise<TaskOrder>{
 await ensureSchema();
 return readTaskOrder((await portalDataPool().query("SELECT columns FROM ai_portal.task_board_order WHERE user_id=$1",[userId])).rows[0]?.columns);
}
/** Ersetzt nur die eine Spalte; andere Spalten aus einem zweiten Fenster bleiben erhalten. */
export async function saveTaskOrder(userId:string,change:OrderChange):Promise<void>{
 await ensureSchema();
 if("reset" in change)await portalDataPool().query("DELETE FROM ai_portal.task_board_order WHERE user_id=$1",[userId]);
 else await portalDataPool().query("INSERT INTO ai_portal.task_board_order(user_id,columns) VALUES ($1,jsonb_build_object($2::text,$3::jsonb)) ON CONFLICT(user_id) DO UPDATE SET columns=task_board_order.columns||EXCLUDED.columns",[userId,change.column,JSON.stringify(change.ids)]);
}
