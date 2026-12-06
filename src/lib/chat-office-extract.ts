import { fromBufferPromise } from "yauzl";
import { SaxesParser } from "saxes";
import { posix } from "node:path";
import { MAX_CHAT_TEXT_CHARS } from "@/lib/chat-attachment-policy";

const MAX_XML_BYTES=24*1024*1024;
const MAX_ZIP_ENTRIES=4096;
const DOCX="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const isOfficeChatMime=(mime:string)=>mime===DOCX||mime===XLSX;
function limit(text:string){if(text.length>MAX_CHAT_TEXT_CHARS)throw Error("Textumfang überschreitet 40.000 Zeichen.");return text;}
async function parts(data:Buffer,kind:"word"|"excel"){
  const zip=await fromBufferPromise(data,{lazyEntries:true,autoClose:false,validateEntrySizes:true,strictFileNames:true});
  const result=new Map<string,string>();let total=0;
  try{
    if(zip.entryCount>MAX_ZIP_ENTRIES)throw Error("Office-Archiv enthält zu viele Einträge.");
    for await(const entry of zip.eachEntry()){
      const name=entry.fileName;
      if(/(?:^|\/)vbaProject\.bin$/i.test(name))throw Error("Makros werden nicht unterstützt.");
      const needed=name==="[Content_Types].xml"||(kind==="word"?/^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name):
        /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name));
      if(!needed)continue;
      if(result.has(name)||entry.isEncrypted()||entry.uncompressedSize>MAX_XML_BYTES-total)throw Error("Office-Archiv ist zu groß oder ungültig.");
      const stream=await zip.openReadStreamPromise(entry);const chunks:Buffer[]=[];
      for await(const chunk of stream){const b=Buffer.from(chunk);total+=b.length;if(total>MAX_XML_BYTES){stream.destroy();throw Error("Office-Archiv ist zu groß.");}chunks.push(b);}
      result.set(name,new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
    }
  }finally{if(zip.isOpen)zip.close();}
  if(!result.has("[Content_Types].xml"))throw Error("Kein gültiges Office-Dokument.");
  return result;
}
type Attr=Record<string,string>;
function parseXml(xml:string,open:(tag:string,attrs:Attr)=>void,close:(tag:string)=>void,text:(value:string)=>void){
  const parser=new SaxesParser({xmlns:false});
  const local=(name:string)=>name.split(":").at(-1)!;
  let depth=0;
  parser.on("doctype",()=>{throw Error("DTD in Office-Dokument nicht zulässig.");});
  parser.on("error",err=>{throw err;});
  parser.on("opentag",tag=>{if(++depth>128)throw Error("Office-XML zu tief verschachtelt.");open(local(tag.name),tag.attributes);});
  parser.on("closetag",tag=>{close(local(tag.name));depth--;});
  parser.on("text",text);
  parser.on("cdata",text);
  parser.write(xml).close();
}
function wordText(xml:string){
  let output="",inText=0;
  parseXml(xml,(tag)=>{if(tag==="t")inText++;if(tag==="tab")output=limit(output+"\t");if(tag==="br")output=limit(output+"\n");},
    tag=>{if(tag==="t")inText--;if(tag==="p")output=limit(output+"\n");if(tag==="tc")output=limit(output+"\t");},
    value=>{if(inText)output=limit(output+value);});
  return output.trim();
}
function sharedStrings(xml:string|undefined){
  const values:string[]=[];let current="",active=false,inText=0,total=0;
  if(!xml)return values;
  parseXml(xml,tag=>{if(tag==="si"){active=true;current="";}if(tag==="t"&&active)inText++;},
    tag=>{if(tag==="t"&&inText)inText--;if(tag==="si"){total+=current.length;if(total>MAX_XML_BYTES||values.length>200000)throw Error("Zu viele Excel-Zeichen.");values.push(current);active=false;}},
    value=>{if(active&&inText)current+=value;});
  return values;
}
function excelSheet(xml:string,strings:string[]){
  let output="",cell:{ref:string;type:string;value:string;formula:string;inline:string}|null=null,field:"value"|"formula"|"inline"|null=null;
  parseXml(xml,(tag,attrs)=>{
    if(tag==="c")cell={ref:attrs.r??"",type:attrs.t??"",value:"",formula:"",inline:""};
    if(cell){if(tag==="v")field="value";else if(tag==="f")field="formula";else if(tag==="t")field="inline";}
  },tag=>{
    if(tag==="v"||tag==="f"||tag==="t")field=null;
    if(tag==="c"&&cell){
      let value=cell.value;
      if(cell.type==="s"){const n=Number(value);if(!/^\d+$/.test(value)||!Number.isSafeInteger(n)||n>=strings.length)throw Error("Ungültige Excel-Textreferenz.");value=strings[n];}
      else if(cell.type==="inlineStr")value=cell.inline;
      else if(cell.type==="b")value=value==="1"?"TRUE":value==="0"?"FALSE":value;
      if(cell.formula)value="="+cell.formula+(value?" [gespeicherter Wert: "+value+"]":" [kein gespeicherter Wert]");
      if(value)output=limit(output+(cell.ref||"Zelle")+": "+value.replace(/\r?\n/g," ")+"\n");
      cell=null;
    }
  },value=>{if(cell&&field)cell[field]=limit(cell[field]+value);});
  return output.trim();
}
export async function extractOfficeChatText(data:Buffer,mime:string){
  if(!isOfficeChatMime(mime))throw Error("Office-Format nicht unterstützt.");
  const isWord=mime===DOCX;const xml=await parts(data,isWord?"word":"excel");
  if(isWord){
    const body=xml.get("word/document.xml");if(!body)throw Error("Word-Dokumentinhalt fehlt.");
    let output=wordText(body);
    for(const [name,value] of xml)if(name.startsWith("word/")&&name!=="word/document.xml"){
      const section=wordText(value);if(section)output=limit(output+"\n\n["+name+"]\n"+section);
    }
    if(!output.trim())throw Error("Word enthält keinen auslesbaren Text.");
    return output;
  }
  const workbook=xml.get("xl/workbook.xml"),rels=xml.get("xl/_rels/workbook.xml.rels");
  if(!workbook||!rels)throw Error("Excel-Arbeitsmappe fehlt.");
  const sheets:{name:string;id:string}[]=[],targets=new Map<string,string>();
  parseXml(workbook,(tag,a)=>{if(tag==="sheet"&&a.name&&a["r:id"])sheets.push({name:a.name,id:a["r:id"]});},()=>{},()=>{});
  parseXml(rels,(tag,a)=>{
    if(tag!=="Relationship"||!a.Id||!a.Target||a.TargetMode==="External"||!a.Type?.endsWith("/worksheet"))return;
    const target=a.Target.startsWith("/")?a.Target.slice(1):posix.normalize("xl/"+a.Target);
    if(/^xl\/worksheets\/[^/]+\.xml$/.test(target))targets.set(a.Id,target);
  },()=>{},()=>{});
  if(!sheets.length||sheets.length>200)throw Error("Keine oder zu viele Excel-Tabellenblätter.");
  const strings=sharedStrings(xml.get("xl/sharedStrings.xml"));let output="Excel-Zellen (Rohwerte; Formeln werden nicht ausgeführt, Datum/Zahlenformat nicht interpretiert):";
  let nonempty=false;
  for(const sheet of sheets){
    const target=targets.get(sheet.id);const value=target?xml.get(target):undefined;
    if(!value)throw Error("Excel-Tabellenblatt fehlt oder wird nicht unterstützt: "+sheet.name);
    const extracted=excelSheet(value,strings);if(extracted)nonempty=true;
    output=limit(output+"\n\n[Tabellenblatt: "+sheet.name+"]\n"+extracted);
  }
  if(!nonempty)throw Error("Excel enthält keine auslesbaren Zellen.");
  return output;
}
