import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("compact chat header shows a decorative flow that animates only while visible",()=>{
 const page=read("src/app/dashboard/chat/page.tsx"),header=read("src/components/chat-header.tsx"),css=read("src/components/chat-header.css"),visibility=read("src/components/use-hero-motion-visibility.ts");
 const animated=read("public/images/xforce-chat-flow.svg"),still=read("public/images/xforce-chat-flow-static.svg");
 assert.match(page,/<ChatHeader\/>/);
 assert.match(page,/<ChatPanel/);
 assert.match(header,/alt="" aria-hidden="true"/);
 assert.match(header,/useHeroMotionVisibility/);
 assert.match(header,/prefers-reduced-motion: reduce/);
 assert.match(header,/animate\?"\/images\/xforce-chat-flow\.svg":"\/images\/xforce-chat-flow-static\.svg"/);
 for(const label of ["ANFRAGE","KI-DIALOG","ANTWORT"]){assert.ok(animated.includes(label));assert.ok(still.includes(label));}
 assert.match(animated,/prefers-reduced-motion: reduce/);
 assert.match(still,/animation:none!important/);
 assert.match(visibility,/IntersectionObserver/);
 assert.match(visibility,/visibilityState==="visible"/);
 assert.doesNotMatch(header+visibility,/fetch\(|setInterval\(|requestAnimationFrame\(/);
 assert.match(css,/min-height:132px/);
 assert.match(css,/max-width:700px[^\n]*\.xf-chat-header__art\{display:none\}/);
 assert.doesNotMatch(css,/#[0-9a-fA-F]{3,8}\b/);
});
