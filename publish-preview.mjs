import assert from "node:assert/strict";
import {usableGames} from "./site/catalog.js";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {runInNewContext} from "node:vm";

// This runner has never checked out the game or run its scripts.
const {GITHUB_REPOSITORY:repo,GITHUB_SHA:commit,GITHUB_REF:ref,GITHUB_RUN_NUMBER} = process.env;
assert.equal(ref,"refs/heads/main");
assert.match(repo,/^PawelWielga\/PartyBeam\.Game\.[A-Za-z0-9-]+$/);
const gameId = "partybeam."+repo.split(".").at(-1).toLowerCase();
assert.match(commit,/^[a-f0-9]{40}$/);
const run = Number(GITHUB_RUN_NUMBER);
assert(Number.isSafeInteger(run) && run>0);
const input = join(process.argv[2],gameId,commit);
const files = await readdir(input,{withFileTypes:true});
assert.equal(files.length,2);
assert(files.every(f=>f.isFile()));
const meta = JSON.parse(await readFile(join(input,"preview.json"),"utf8"));
assert.equal(meta.commit,commit);
assert.equal(meta.gameId,gameId);
assert.match(meta.hash,/^[a-f0-9]{64}$/);
const data = await readFile(join(input,meta.hash+".pbg"));
assert(data.length < 100*1024*1024);
const hash = createHash("sha256").update(data).digest("hex");
assert.equal(hash,meta.hash);
const read = runInNewContext((await readFile(new URL("site/package.js",import.meta.url),"utf8"))+
  "\nreadPreviewPackage",{crypto:globalThis.crypto,TextEncoder,TextDecoder});
const {manifest} = await read(new Blob([data]));
assert.equal(manifest.gameId,gameId);
assert.equal(manifest.version,meta.version);
const {canonicalTitle:title,localized} = manifest.catalog;
const item = {gameId,title,version:manifest.version,commit,run,hash,size:data.length,
  summary:localized?.pl?.shortDescription ?? localized?.en?.shortDescription ?? ""};
const remote = "git@github.com:PawelWielga/PartyBeam.PreviewBuilds.git";
const branch = "refs/heads/current";
const cwd = await mkdtemp(join(tmpdir(),"preview-index-"));
function git(args,input) {
  return execFileSync("git",args,{cwd,input,encoding:"utf8",stdio:["pipe","pipe","inherit"]}).trim();
}
try {
  git(["init","-q"]);
  git(["config","user.name","PartyBeam Preview"]);
  git(["config","user.email","41898282+github-actions[bot]@users.noreply.github.com"]);
  const blob = git(["hash-object","-w","--stdin"],data);
  // Only current is a rolling, parentless snapshot. A lease prevents two
  // games that finish together from losing each other's updates.
  for (let attempt=0;attempt<6;attempt++) {
    let previous="", items=[];
    if (git(["ls-remote",remote,branch])) {
      git(["fetch","-q","--no-tags",remote,branch]);
      previous = git(["rev-parse","FETCH_HEAD"]);
      const raw = JSON.parse(git(["show",previous+":games.json"]));
      items = usableGames(raw,true).filter(g => Number.isSafeInteger(g.run) && g.run>0);
      if (items.length!==raw.length) console.warn("Ignored invalid preview entries:",raw.length-items.length);
    }
    const last = items.find(g=>g.gameId===gameId);
    if (last && last.run>=run) {
      console.log("Already published or superseded",last.commit);
      break;
    }
    const next = [item];
    git(["read-tree","--empty"]);
    git(["update-index","--add","--cacheinfo","100644",blob,hash+".pbg"]);
    for (const g of items) {
      if (g.gameId===gameId) continue;
      const path = g.hash+".pbg";
      const entry = git(["ls-tree","-l",previous,"--",path]);
      const match = /^100644 blob ([0-9a-f]{40}) +([0-9]+)\t/.exec(entry);
      if (!match || Number(match[2])!==g.size) {
        console.warn("Missing or invalid package",g.gameId);
        continue;
      }
      const bytes = execFileSync("git",["cat-file","blob",match[1]],{cwd,maxBuffer:g.size+1});
      if (createHash("sha256").update(bytes).digest("hex")!==g.hash) {
        console.warn("Package checksum mismatch",g.gameId);
        continue;
      }
      git(["update-index","--add","--cacheinfo","100644",match[1],path]);
      next.push(g);
    }
    next.sort((a,b)=>a.gameId.localeCompare(b.gameId));
    const index = git(["hash-object","-w","--stdin"],JSON.stringify(next)+"\n");
    git(["update-index","--add","--cacheinfo","100644",index,"games.json"]);
    const snapshot = git(["commit-tree",git(["write-tree"]),"-m","Update "+gameId+" "+commit.slice(0,8)]);
    try {
      git(["push","--force-with-lease="+branch+":"+previous,remote,snapshot+":"+branch]);
      console.log("Published",gameId,commit,hash);
      break;
    } catch (error) {
      if (attempt===5) throw error;
      await delay(800+Math.random()*1800);
    }
  }
} finally {
  await rm(cwd,{recursive:true,force:true});
}
