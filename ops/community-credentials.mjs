import {randomBytes} from 'node:crypto';
const fail=m=>{throw Error(m)};
const token=()=>randomBytes(32).toString('hex');
export function credentialPlan({dbPassword,openAI,portalToken=token(),internalToken=token(),smtp,gemini}){
  if(!dbPassword||!openAI)fail('Database password and OpenAI API key required');
  const header=(name,value)=>({name,value});
  const entry=(key,type,data)=>({key,type,name:'XForce '+key,data});
  const list=[
    entry('postgres','postgres',{host:'postgres',database:'n8n',user:'xforce_n8n',password:dbPassword,port:5432,ssl:'disable',sshTunnel:false}),
    entry('httpHeaderAuth','httpHeaderAuth',header('X-Internal-Token',internalToken)),
    entry('httpMultipleHeadersAuth','httpMultipleHeadersAuth',{headers:{values:[header('X-Internal-Token',internalToken)]}}),
    entry('portalHeaderAuth','httpHeaderAuth',header('X-Internal-Token',portalToken)),
    entry('openAiApi','openAiApi',{apiKey:openAI})
  ];
  if(gemini)list.push(entry('googlePalmApi','googlePalmApi',{apiKey:gemini}));
  if(smtp){if(!smtp.host||!smtp.user||!smtp.password||![465,587].includes(smtp.port))fail('SMTP requires host, user, password and port 465 or 587');list.push(entry('smtp','smtp',{host:smtp.host,user:smtp.user,password:smtp.password,port:smtp.port,secure:smtp.port===465,disableStartTls:false}));}
  return {list,portalToken,internalToken};
}
export async function checkCredentialSchemas(api,list){
  const types=new Map();
  for(const {type,data} of list){
    if(!types.has(type))types.set(type,await api('GET','/credentials/schema/'+type));
    const schema=types.get(type);
    if(schema?.type!=='object'||!schema.properties)fail('Unexpected credential schema: '+type);
    // Fail before any write if the installed version does not recognize supplied fields.
    for(const k of Object.keys(data))if(!Object.hasOwn(schema.properties,k))fail('Unsupported credential field: '+type+'.'+k);
    for(const k of schema.required||[])if(!Object.hasOwn(data,k)&&schema.properties[k]?.default===undefined)fail('Missing required credential field: '+type+'.'+k);
  }
}
export async function createCredentials(api,list,record){
  const credentials={};
  for(const {key,type,name,data} of list){
    record('credential-attempt',key,'');
    const result=await api('POST','/credentials',{name,type,data});
    if(typeof result?.id!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(result.id))fail('Invalid credential creation response: '+key);
    credentials[key]={id:result.id,name};
    record('credential',key,result.id);
  }
  return credentials;
}
