// Build a single committed revision. No publication credentials are needed here.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile, lstat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";

const [, , source, output, revision = "HEAD"] = process.argv;
assert(source && output, "Usage: node build-preview.mjs GAME_REPO OUTPUT_DIR [COMMIT]");
const git = (...args) => execFileSync("git", ["-C",resolve(source),...args],{encoding:"utf8"}).trim();
const commit = git("rev-parse","--verify","--end-of-options",revision+"^{commit}");
assert.match(commit,/^[0-9a-f]{40}$/);
const scratch = await mkdtemp(join(tmpdir(),"partybeam-test-"));
try {
  const cwd = join(scratch,"game");
  await mkdir(cwd);
  const archive = join(scratch,"sources.tar");
  git("archive","--format=tar","--output="+archive,commit);
  execFileSync("tar",["-xf",archive,"-C",cwd]);
  const {scripts,version} = JSON.parse(await readFile(join(cwd,"package.json"),"utf8"));
  for (const name of ["test","package","check:package"]) assert(scripts[name], "Missing npm script "+name);
  const npm = (...args) => {
    const windows = process.platform === "win32";
    execFileSync(windows?"cmd.exe":"npm",windows?["/d","/c","npm.cmd",...args]:args,
      {cwd,stdio:"inherit"});
  };
  npm("ci","--no-audit","--no-fund","--prefer-offline");
  if (scripts.typecheck) npm("run","typecheck");
  npm("test");
  npm("run","package");
  npm("run","check:package");

  const candidates = [];
  for (const folder of ["artifacts","dist"]) {
    const dir = join(cwd,folder);
    const entries = await readdir(dir,{withFileTypes:true}).catch(error=>{
      if (error.code !== "ENOENT") throw error;
      return [];
    });
    for (const f of entries) if (f.isFile() && f.name.endsWith(".pbg")) {
      assert((await lstat(dir)).isDirectory());
      candidates.push(join(dir,f.name));
    }
  }
  assert.equal(candidates.length,1,"Expected exactly one .pbg build");
  const data = await readFile(candidates[0]);
  const read = runInNewContext((await readFile(new URL("site/package.js",import.meta.url),"utf8"))+
    "\nreadPreviewPackage",{crypto:globalThis.crypto,TextEncoder,TextDecoder});
  const {manifest} = await read(new Blob([data]));
  const {gameId,catalog} = manifest;
  assert.match(gameId,/^[a-z0-9][a-z0-9.-]+$/);
  assert.equal(manifest.version,version);
  const hash = createHash("sha256").update(data).digest("hex");
  const item = {gameId,version,commit,hash,size:data.length,title:catalog.canonicalTitle,
    summary:catalog.localized?.pl?.shortDescription ?? catalog.localized?.en?.shortDescription ?? ""};
  const dest = resolve(output,gameId,commit);
  await mkdir(dest,{recursive:true});
  await writeFile(join(dest,hash+".pbg"),data);
  await writeFile(join(dest,"preview.json"),JSON.stringify(item,null,2)+"\n");
  console.log("Verified preview:",dest);
} finally {
  await rm(scratch,{recursive:true,force:true});
}
