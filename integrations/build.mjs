import {readFile} from "node:fs/promises";
import {build} from "esbuild";

// smart-account-kit names a third-party indexer as its default. Dropkey has its own lookup, so the
// addresses are taken out and the build stops if they ever come back.
const ownLookup={name:"own-lookup",setup({onLoad}){
  onLoad({filter:/smart-account-kit[\\/]dist[\\/]indexer\.js$/},async({path})=>
    ({contents:(await readFile(path,"utf8")).replace(/https:\/\/\w+\.mercurydata\.app[\w/-]*/g,""),loader:"js"}));
}};
for(const [entry,outfile] of [["browser.ts","../apps/web/public/stellar.mjs"],["sponsor.ts","sponsor.mjs"]]){
  await build({entryPoints:[entry],outfile,bundle:true,platform:"browser",format:"esm",target:"es2022",minify:true,plugins:[ownLookup]});
  if((await readFile(outfile,"utf8")).includes("mercurydata"))throw Error(outfile+" still names the third-party indexer");
}
