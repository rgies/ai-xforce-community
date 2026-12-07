import {readFile} from 'node:fs/promises';
import {createReadOnlyN8nClient,previewCoreUpdate} from './core-workflow-preview.mjs';
const paths=['tasks-agent-access','tasks-api','tasks-schedule'];
export async function runPreview({bindingPath,baseUrl,apiKey,fetchImpl}){
 const bindings=JSON.parse(await readFile(bindingPath,'utf8'));
 const templates=await Promise.all(paths.map(async name=>JSON.parse(await readFile(new URL('../../n8n/workflows/'+name+'.json',import.meta.url),'utf8'))));
 return previewCoreUpdate({client:createReadOnlyN8nClient({baseUrl,apiKey,fetchImpl}),templates,bindings});
}
if(process.argv[1]&&import.meta.url===new URL('file:'+process.argv[1]).href){
 try{
 if(process.argv.length!==3)throw Error('Usage: node ops/n8n/core-preview-cli.mjs <local-bindings.json>');
 const result=await runPreview({bindingPath:process.argv[2],baseUrl:process.env.XFORCE_N8N_URL,apiKey:process.env.XFORCE_N8N_API_KEY});
 console.log(JSON.stringify(result,null,2));
 }catch(e){console.error('Core preview failed: '+e.message);process.exitCode=1}
}
