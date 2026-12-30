// Stage exactly the explicitly selected builds. No repository checkout goes into the site.
import {mkdir, mkdtemp, readFile, writeFile, copyFile, rename, rm} from "node:fs/promises";
import {join, resolve, dirname} from "node:path";
import {createHash} from "node:crypto";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";

const [, , target, ...inputs] = process.argv;
assert(target && inputs.length, "Usage: node stage-previews.mjs NEW_SITE_DIR PREVIEW_JSON [...]");
const dest = resolve(target);
await mkdir(dirname(dest),{recursive:true});
const stage = await mkdtemp(join(dirname(dest),".stage-"));
try {
  const read = runInNewContext((await readFile(new URL("site/package.js",import.meta.url),"utf8"))+
    "\nreadPreviewPackage",{crypto:globalThis.crypto,TextEncoder,TextDecoder});
  await mkdir(join(stage,"games"));
  const items = [];
  for (const input of inputs) {
    const {gameId,version,commit,hash,size} = JSON.parse(await readFile(input,"utf8"));
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.match(commit,/^[a-f0-9]{40}$/);
    assert(!items.some(item=>item.gameId===gameId),"Duplicate game "+gameId);
    const data = await readFile(join(dirname(input),hash+".pbg"));
    assert.equal(data.length,size);
    assert.equal(createHash("sha256").update(data).digest("hex"),hash);
    const {manifest} = await read(new Blob([data]));
    assert.equal(manifest.gameId,gameId);
    assert.equal(manifest.version,version);
    const {canonicalTitle:title,localized} = manifest.catalog;
    items.push({gameId,version,commit,hash,size,title,
      summary:localized?.pl?.shortDescription ?? localized?.en?.shortDescription ?? ""});
    await writeFile(join(stage,"games",hash+".bin"),data);
  }
  for (const name of ["index.html","style.css","app.js","catalog.js","package.js","frame.js","host.js"])
    await copyFile(new URL("site/"+name,import.meta.url),join(stage,name));
  await writeFile(join(stage,"games.json"),JSON.stringify(items));
  await rename(stage,dest);
} catch(error) {
  await rm(stage,{recursive:true,force:true});
  throw error;
}
