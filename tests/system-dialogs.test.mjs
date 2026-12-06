import {test} from "node:test";
import {strict as assert} from "node:assert";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import ts from "typescript";
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):/\.[jt]sx?$/.test(e.name)?[join(dir,e.name)]:[]);}
test("Portal UI uses system dialogs rather than native browser popups",()=>{
  const violations=[];
  for(const path of [...files("src/components"),...files("src/app").filter(p=>!p.includes("/api/"))]){
    const source=ts.createSourceFile(path,readFileSync(path,"utf8"),ts.ScriptTarget.Latest,true);
    const localFunctions=new Set();
    function collect(node){if(ts.isFunctionDeclaration(node)&&node.name)localFunctions.add(node.name.text);ts.forEachChild(node,collect);}
    collect(source);
    function walk(node){
      if(ts.isCallExpression(node)){
        const expr=node.expression;
        if(ts.isIdentifier(expr)&&["confirm","alert","prompt"].includes(expr.text)&&!localFunctions.has(expr.text))violations.push(path+":"+expr.getText(source));
        if(ts.isPropertyAccessExpression(expr)&&["window","globalThis","self"].includes(expr.expression.getText(source))&&["confirm","alert","prompt"].includes(expr.name.text))violations.push(path+":"+expr.getText(source));
        if(ts.isElementAccessExpression(expr)&&["window","globalThis","self"].includes(expr.expression.getText(source))&&ts.isStringLiteral(expr.argumentExpression)&&["confirm","alert","prompt"].includes(expr.argumentExpression.text))violations.push(path+":"+expr.getText(source));
      }
      ts.forEachChild(node,walk);
    }
    walk(source);
  }
  assert.deepEqual(violations,[]);
});
test("Shared confirmation is explicit and cancellation never calls the action",()=>{
  const ui=readFileSync("src/components/confirm-dialog.tsx","utf8");
  assert.match(ui,/if\(pending.current\)return/);
  assert.match(ui,/pending.current=null;setRequest\(null\)/);
  assert.match(ui,/if\(accepted&&current\)current.onConfirm\(\)/);
  assert.match(ui,/onCancel=\{\(\)=>finish\(false\)\}/);
  assert.match(ui,/onConfirm=\{\(\)=>finish\(true\)\}/);
});
