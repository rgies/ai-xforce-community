import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const policy=await import("data:text/javascript;base64,"+Buffer.from(transformSync(read("src/lib/avatar-policy.ts"),{loader:"ts",format:"esm"}).code).toString("base64"));
const version="12345678-1234-1234-1234-123456789abc";
test("Avatar references are same-origin, versioned and user-specific",()=>{
 assert.equal(policy.avatarSrc("alice",policy.avatarReference(version)),"/api/profile/avatar?userId=alice&v="+version);
 for(const invalid of ["https://external.test/a.png","data:image/svg+xml,<svg/>","/api/profile/avatar?v="+version+"&userId=bob",null])assert.equal(policy.avatarSrc("alice",invalid),null);
 assert.equal(policy.initials("  Alice Example  "),"AE");
 assert.equal(policy.initials(""),"?");
});
test("Only own or admin reads; no anonymous access",()=>{
 assert.equal(policy.canReadAvatar("alice","alice",false),true);
 assert.equal(policy.canReadAvatar("alice","bob",false),false);
 assert.equal(policy.canReadAvatar("admin","bob",true),true);
 assert.equal(policy.canReadAvatar("alice","bob",false,true),true);assert.equal(policy.canReadAvatar("","bob",false,true),false);
 assert.equal(policy.canReadAvatar("","bob",true),false);
});
test("JPEG size, dimensions, format and metadata validation",()=>{
 const sample=Uint8Array.from([255,216,255,192,0,11,8,1,0,1,0,1,1,17,0,255,218,0,8,1,1,0,0,63,0,12,255,217]);
 assert.equal(policy.validAvatarJpeg(sample),true);
 const wrong=sample.slice();wrong[8]=1;
 assert.equal(policy.validAvatarJpeg(wrong),false);
 assert.equal(policy.validAvatarJpeg(sample.slice(0,-2)),false);
 assert.equal(policy.validAvatarJpeg(new Uint8Array(policy.MAX_AVATAR_BYTES+1)),false);
 assert.equal(policy.validAvatarJpeg(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")),false);
 const exif=Uint8Array.from([255,216,255,225,0,3,1,...sample.slice(2)]);
 assert.equal(policy.validAvatarJpeg(exif),false);
});
test("Writes use authenticated session and origin, bounded upload, and cascade deletion",()=>{
 const route=read("src/app/api/profile/avatar/route.ts");
 assert.match(route,/saveAvatar\(session\.user\.id,bytes\)/);
 assert.match(route,/saveAvatar\(session\.user\.id,null\)/);
 assert.match(route,/request\.headers\.get\("origin"\) !== getPortalBaseUrl\(\)/);
 assert.match(route,/size>MAX_AVATAR_BYTES/);
 assert.match(read("src/lib/avatar-store.ts"),/REFERENCES ai_portal\."user"\(id\) ON DELETE CASCADE/);
 assert.ok(!read("src/lib/personal-context.ts").includes("avatar"));
});

test("Personnel avatar uploads accept only normalized square JPEG or removal",()=>{
 const sample=Uint8Array.from([255,216,255,192,0,11,8,1,0,1,0,1,1,17,0,255,218,0,8,1,1,0,0,63,0,12,255,217]);
 const url="data:image/jpeg;base64,"+Buffer.from(sample).toString("base64");
 assert.ok(policy.validPersonnelAvatar(url));assert.ok(policy.validPersonnelAvatar(""));
 for(const invalid of [null,"https://external.test/a.png",url+"!",url.replace("jpeg","png"),"data:image/jpeg;base64,"+Buffer.alloc(policy.MAX_AVATAR_BYTES+1).toString("base64")])assert.equal(policy.validPersonnelAvatar(invalid),false);
 const source=read("src/lib/avatar-image.ts");assert.match(source,/img.decode\(\)/);assert.match(source,/canvas.width=canvas.height=AVATAR_SIZE/);assert.match(source,/MAX_AVATAR_SOURCE_BYTES/);
 assert.match(read("src/components/profile-avatar-editor.tsx"),/await normalizeAvatar\(file!\)/);
 assert.match(read("src/components/personnel-preview.tsx"),/await avatarDataUrl\(source\.file,source\.zoom\)/);
});
