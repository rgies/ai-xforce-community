import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync,chmodSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {tmpdir} from "node:os";

const fakeDocker=dir=>{const f=join(dir,"docker");writeFileSync(f,`#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
case "$1 $2" in
  "inspect --format") echo "sha256:cur";;
  "image inspect") echo "\${SOURCE_LABEL}";;
  "image ls") printf 'sha256:new1\\nsha256:cur\\nsha256:cur\\nsha256:old1\\nsha256:old2\\nsha256:old3\\n';;
  "image rm") [[ "$3" == "sha256:old3" ]] && exit 1; exit 0;;
esac
`);chmodSync(f,0o755);};
const run=(env={})=>{const dir=mkdtempSync(join(tmpdir(),"prune-"));fakeDocker(dir);writeFileSync(join(dir,"calls"),"");
 const r=spawnSync("bash",["ops/prune-portal-images.sh","portal-1","/"],{encoding:"utf8",env:{...process.env,PATH:dir+":"+process.env.PATH,SOURCE_LABEL:"https://github.com/example/portal",...env}});
 return {...r,calls:readFileSync(join(dir,"calls"),"utf8").split("\n").filter(Boolean)};};

test("prune keeps the running image plus the newest others and never fails the deployment",()=>{
 const r=run();assert.equal(r.status,0);
 assert.deepEqual(r.calls.filter(c=>c.startsWith("image rm")),["image rm sha256:old2","image rm sha256:old3"]);
 assert.ok(r.calls.some(c=>c.includes("label=org.opencontainers.image.source=https://github.com/example/portal")));
 assert.ok(!r.calls.some(c=>/volume|system prune|rm -f|rmi -f/.test(c)));
 const two=run({PORTAL_KEEP_IMAGES:"2"});assert.deepEqual(two.calls.filter(c=>c.startsWith("image rm")),["image rm sha256:old1","image rm sha256:old2","image rm sha256:old3"]);
});

test("without a source label nothing is removed; deploy.sh calls the cleanup after a successful start",()=>{
 const r=run({SOURCE_LABEL:""});assert.equal(r.status,0);assert.match(r.stdout,/nicht eindeutig erkannt/);
 assert.ok(!r.calls.some(c=>c.startsWith("image rm")));
 const deploy=readFileSync("ops/deploy.sh","utf8");
 assert.ok(deploy.indexOf("prune-portal-images.sh")>deploy.indexOf("up -d --no-deps --wait portal"));
 assert.match(deploy,/prune-portal-images\.sh .* \|\| true/);
});
