import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("knowledge map owns the single page hero and retains graph actions",()=>{
 const page=read("src/app/dashboard/knowledge/page.tsx"),map=read("src/components/knowledge-map.tsx"),css=read("src/components/knowledge-map.css");
 assert.doesNotMatch(page,/PageHero/);
 assert.match(page,/<KnowledgeMap configured=\{configured\}/);
 assert.match(page,/<KnowledgeChat configured=\{configured\}/);
 assert.match(map,/<header className="km-header"><div className="km-hero-copy">/);
 assert.equal((map.match(/<h1>Wissen<\/h1>/g)||[]).length,1);
 for(const label of ["Wissen hinzufügen","Darstellungsoptionen","Vollbild verlassen","Wissen suchen","Interaktive Wissenslandkarte"])assert.ok(map.includes(label));
 assert.match(css,/\.km-stage\{background:transparent;border-color:transparent\}/);
 assert.match(css,/\.km-expanded \.km-hero-copy p\{display:none\}/);
});

test("Company Brain combines map and compact chat without affecting generic chat or fullscreen",()=>{
 const page=read("src/app/dashboard/knowledge/page.tsx"),chat=read("src/components/knowledge-chat.tsx"),css=read("src/components/knowledge-map.css");
 assert.match(page,/className="knowledge-workspace"/);
 assert.ok(page.indexOf("<KnowledgeMap")<page.indexOf("<KnowledgeChat"));
 assert.match(chat,/className="chat-panel knowledge-chat"/);
 assert.match(chat,/Frag dein Company Brain/);
 assert.match(chat,/\{entries\.length>0&&<div className="chat-thread knowledge-chat-thread"/);
 assert.doesNotMatch(chat,/className="chat-empty"/);
 assert.match(chat,/setEntries\(\[\]\)/);
 assert.match(chat,/data-mode=\{mode\}/);
 assert.match(chat,/Wissen abfragen/);assert.match(chat,/Wissen pflegen/);
 assert.match(css,/\.knowledge-workspace>\.km-card:not\(\.km-expanded\)\{background:transparent/);
 assert.match(css,/\.knowledge-workspace>\.knowledge-chat\{min-height:0/);
 assert.match(css,/\.knowledge-chat>\.knowledge-chat-thread\{flex:0 1 auto;height:auto;min-height:0;max-height:/);
 assert.match(css,/@media\(max-width:700px\)\{\.knowledge-workspace>\.knowledge-chat/);
 assert.doesNotMatch(chat,/setInterval|localStorage|sessionStorage/);
});
