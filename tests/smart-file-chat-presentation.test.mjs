import {test} from "node:test";
import {strict as assert} from "node:assert";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("file labels hide technical references, preserve user text and explain retention",()=>{
  const policy=new URL("../src/lib/chat-attachment-policy.ts",import.meta.url).href;
  const gateway=new URL("../src/lib/smart-file-gateway.ts",import.meta.url).href;
  const script=[
    'import {presentSmartAssetReferences,chatAttachmentRetentionHint} from '+JSON.stringify(policy)+';',
    'import {smartFileScope} from '+JSON.stringify(gateway)+';',
    'import assert from "node:assert/strict";',
    'const id="a0000000-0000-4000-8000-000000000001";',
    'assert.equal(presentSmartAssetReferences("Bild: asset:"+id,[id]),"Bild: siehe Dateianhang");',
    'assert.equal(presentSmartAssetReferences("Bild: asset:"+id),"Bild: Dateireferenz nicht als Anhang verfügbar");',
    'assert.equal(presentSmartAssetReferences("asset:"+id+"x",[id]),"asset:"+id+"x");',
    'assert.equal(chatAttachmentRetentionHint({}),undefined);',
    'assert.match(chatAttachmentRetentionHint({storage:"smart",smartExpiresAt:"2026-12-10T00:00:00Z"}),/10.12.2026/);',
    'const team=smartFileScope("owner","chat","global","virtual:team");assert.match(team.agentId,/^[A-Za-z0-9_-]{3,80}$/);',
    'assert.notEqual(team.sessionId,smartFileScope("owner","chat","global",team.agentId).sessionId);',
    'assert.notEqual(team.sessionId,smartFileScope("owner","other","global","virtual:team").sessionId);',
    'assert.notEqual(team.ownerId,smartFileScope("other","chat","global","virtual:team").ownerId);',
  ].join("\n");
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("team archive changes only after plan confirmation and byte readback; response IDs stay internal",()=>{
  const team=read("src/app/api/workforce/team/route.ts"),store=read("src/lib/chat-store.ts"),direct=read("src/app/api/workforce/chat/route.ts"),panel=read("src/components/chat-panel.tsx");
  assert.ok(team.indexOf("await completeUserMessage(")<team.indexOf("await verifySmartOriginal("));
  assert.ok(team.indexOf("await verifySmartOriginal(")<team.indexOf("await adoptSmartChatAttachment("));
  assert.match(team,/smartFilesVersion===1/);
  assert.match(store,/message\.role==="agent"\?presentSmartAssetReferences/);
  assert.match(store,/map\(\(\{verifiedAssetIds,\.\.\.message\}\)/);
  assert.match(direct,/reply:presentSmartAssetReferences\(result.reply,verifiedAssetIds\)/);
  assert.match(panel,/title=\{chatAttachmentRetentionHint\(file\)\}/);
});
