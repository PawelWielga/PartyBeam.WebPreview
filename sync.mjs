import {mkdir, writeFile, readFile, appendFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";

const root = "https://raw.githubusercontent.com/PawelWielga/PartyBeam.GameCatalog/main/catalog/v1/";
const repo = "https://github.com/PawelWielga/PartyBeam.GameCatalog/releases/download/";
async function get(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error(url+" HTTP "+response.status);
  return response;
}
const [catalog,channel] = await Promise.all(["catalog.json","channels/test.json"].map(async path=>(await get(root+path)).json()));
assert(channel.channel==="test" && channel.catalogId==="partybeam-official" && catalog.catalogId===channel.catalogId);
const items = channel.games.map(({gameId,latestVersion:version})=>{
  const game = catalog.games.find(g=>g.gameId===gameId);
  const release = game?.releases.find(r=>r.version===version && r.channel==="test" && r.publicationState==="published");
  assert(release,"Missing published release for "+gameId);
  const {sizeBytes:size,integrity,assetUrl:url} = release.package;
  assert(url.startsWith(repo) && /^[-.a-zA-Z0-9_]+\/[-.a-zA-Z0-9_]+\.(?:pbg|partybeam)$/.test(url.slice(repo.length)));
  assert(Number.isSafeInteger(size) && size>0 && size<=128*1024*1024);
  assert(integrity.algorithm==="SHA-256" && /^[a-f0-9]{64}$/.test(integrity.digest));
  const {pl,en} = game.catalogMetadata.locales;
  return {gameId,version,title:pl?.title||en.title,summary:pl?.summary||en.summary,size,hash:integrity.digest,url};
});
const json=JSON.stringify(items);
if (process.env.GITHUB_EVENT_NAME==="schedule") {
  const previous=await fetch("https://pawelwielga.github.io/PartyBeam.WebPreview/games.json",{signal:AbortSignal.timeout(15000)});
  if (previous.ok && await previous.text()===json) {
    await appendFile(process.env.GITHUB_OUTPUT,"unchanged=true\n");
    process.exit(0);
  }
}
const read=runInNewContext((await readFile("site/package.js","utf8"))+"\nreadPreviewPackage",
  {crypto:globalThis.crypto,TextEncoder,TextDecoder});
await mkdir("public/games",{recursive:true});
for (const item of items) {
  const data = Buffer.from(await (await get(item.url)).arrayBuffer());
  assert.equal(data.length,item.size);
  assert.equal(createHash("sha256").update(data).digest("hex"),item.hash);
  const {manifest}=await read(new Blob([data]));
  assert.equal(manifest.gameId,item.gameId);
  assert.equal(manifest.version,item.version);
  console.log(item.title,item.version,manifest.components.map(c=>c.kind),manifest.capabilities);
  await writeFile("public/games/"+item.hash+".bin",data);
}
await writeFile("public/games.json",json);

