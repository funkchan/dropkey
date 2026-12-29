// OpenNext copies .env files, including .env.local, into the Worker. Public values are already
// inlined and secrets come from Cloudflare, so empty that file and confirm no secret remains.
import {existsSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";

const output=".open-next";
writeFileSync(join(output,"cloudflare/next-env.mjs"),["production","development","test"].map(mode=>"export const "+mode+" = {};\n").join(""));

const local=existsSync(".env.local")?readFileSync(".env.local","utf8"):"";
const secrets=[...local.matchAll(/^\s*(?!NEXT_PUBLIC_)(\w+)\s*=\s*["']?([^"'\s]+)/gm)];
for(const file of readdirSync(output,{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue;
  const path=join(file.parentPath,file.name);
  const text=readFileSync(path,"latin1");
  for(const [,name,value] of secrets)if(value.length>=8&&text.includes(value)){
    console.error("Stopped: "+name+" is present in "+path);
    process.exit(1);
  }
}
console.log("No local secrets in the Worker bundle.");
