import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { parseEmailDraft, emailDraftMailto } from "../src/lib/email-draft.ts";
import { portalChatMessage } from "../src/lib/workforce-gateway.ts";

test("draft mailto encodes subject, unicode, reserved characters and CRLF", () => {
  const draft = parseEmailDraft(JSON.stringify({to:"a+tag@example.test",subject:"Grüße & #?",body:"Hallo\nMüller & #? = 100%"}));
  assert.ok(draft);
  const link = emailDraftMailto(draft);
  assert.equal(link.bodyIncluded,true);
  assert.equal(link.href,"mailto:a%2Btag@example.test?subject=Gr%C3%BC%C3%9Fe%20%26%20%23%3F&body=Hallo%0D%0AM%C3%BCller%20%26%20%23%3F%20%3D%20100%25");
});
test("reject invalid drafts and header injection; allow missing recipient", () => {
  const base={to:"",subject:"Test",body:"Hallo"};
  assert.ok(parseEmailDraft(JSON.stringify(base)));
  for(const change of [{to:"evil@example.test?bcc=x"},{to:"a@example.test\nBcc: x"},{subject:"Hi\r\nBcc: x"},{body:""},{to:42}]) {
    assert.equal(parseEmailDraft(JSON.stringify({...base,...change})),null);
  }
  assert.equal(parseEmailDraft("not json"),null);
});
test("long messages keep body available for copy without silently truncating",()=>{
  const draft={to:"a@example.test",subject:"Test",body:"ä".repeat(9000)};
  assert.deepEqual(emailDraftMailto(draft),{href:"mailto:a@example.test?subject=Test",bodyIncluded:false});
});
test("portal guidance preserves limit and is conditional on draft output",()=>{
  assert.match(portalChatMessage("Schreibe eine E-Mail"),/^Schreibe eine E-Mail/);
  assert.match(portalChatMessage("Hi"),/Nur wenn du einen E-Mail-Entwurf/);
  assert.equal(portalChatMessage("x".repeat(8000)),"x".repeat(8000));
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  assert.match(read("src/lib/workforce-gateway.ts"),/message: portalChatMessage\(message\)/);
  assert.match(read("src/components/chat-markdown.tsx"),/language-email-draft/);
  assert.match(read("src/components/chat-email-draft.tsx"),/href=\{mailto.href\}/);
  assert.match(read("src/components/chat-email-draft.tsx"),/navigator.clipboard.writeText\(draft.body\)/);
});
