import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("saved and local chat thumbnails open the shared image lightbox, not the download link", () => {
  const panel = read("src/components/chat-panel.tsx");
  assert.match(panel, /function LocalChatImage[\s\S]*URL\.revokeObjectURL\(local\)/);
  assert.match(panel, /onClick=\{\(\)=>setOpen\(true\)\}/);
  assert.match(panel, /files\.filter\(file=>file\.id&&isChatImage\(file\.mimeType\)\)/);
  assert.match(panel, /onClick=\{\(\)=>setSelection\(\{images,index:imageIndex\}\)\}/);
  assert.match(panel, /<ChatAttachments files=\{item\.attachments!\}/);
  assert.match(panel, /downloadUrl\+"\?preview=1"/);
  assert.match(panel, /<a href=\{downloadUrl\} download=\{file\.name\}/);
});

test("lightbox is a native modal with accessible controls, original-size view and error handling", () => {
  const component = read("src/components/image-lightbox.tsx");
  assert.match(component, /dialog\.showModal\(\)/);
  assert.match(component, /dialog\.close\(\)/);
  assert.match(component, /previous\.focus\(\{ preventScroll: true \}\)/);
  assert.match(component, /onCancel=\{event => \{ event\.preventDefault\(\); onClose\(\); \}\}/);
  assert.match(component, /event\.target === event\.currentTarget/);
  assert.match(component, /ArrowLeft/);
  assert.match(component, /ArrowRight/);
  assert.match(component, /onError=\{\(\) => setStatus\("error"\)\}/);
  assert.match(component, /aria-pressed=\{zoom\}/);
  assert.match(component, /download=\{image\.name\}/);
  assert.match(read("src/components/image-lightbox.css"), /\.xf-lightbox::backdrop/);
  const route = read("src/app/api/chat/attachments/[id]/route.ts");
  assert.match(route, /chatUser\(request\)/);
  assert.match(route, /readChatAttachment\(userId,id\)/);
});
