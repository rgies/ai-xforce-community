import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("visual curation uses the existing versioned management route and explicit confirmation",()=>{
 const ui=read("src/components/knowledge-map-curation.tsx"),map=read("src/components/knowledge-map.tsx");
 assert.match(ui,/action:"plan"/);assert.match(ui,/current\.text!==result\.previous_text/);
 assert.match(ui,/expected_version:record\.version/);assert.match(ui,/reason\.trim\(\)\.length>=5/);
 assert.match(ui,/action:"capture",text:plan\.text,requestId:requestId\.current/);
 assert.match(ui,/setUncertain\(true\)/);assert.match(ui,/result\.id!==record\?\.id/);
 assert.match(ui,/onWritten\(result\);onClose\(\)/);assert.match(ui,/record\.status==="archived"/);
 assert.match(map,/detail\.id===selected/);assert.match(map,/preserveRefresh\.current=true/);
 assert.match(map,/old\[n\.id\]\?\?next\[n\.id\]/);assert.match(map,/nodes:old\.nodes\.filter/);
 assert.doesNotMatch(ui,/setInterval|localStorage|sessionStorage/);
});
