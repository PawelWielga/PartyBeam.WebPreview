import {mkdir, writeFile, readFile, appendFile} from "node:fs/promises";
import {releaseCandidates,collectReleases,releaseIndex} from "./releases.mjs";
import {runInNewContext} from "node:vm";

const root = "https://raw.githubusercontent.com/PawelWielga/PartyBeam.GameCatalog/main/catalog/v1/";
async function get(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error(url+" HTTP "+response.status);
  return response;
}
const [catalog,channel] = await Promise.all(["catalog.json","channels/test.json"].map(async path=>(await get(root+path)).json()));
const groups = releaseCandidates(catalog,channel);
let previous;
async function unchanged() {
  await appendFile(process.env.GITHUB_OUTPUT,"unchanged=true\n");
  process.exit(0);
}
if (process.env.GITHUB_EVENT_NAME==="schedule") {
  try {
    previous = await (await get("https://pawelwielga.github.io/PartyBeam.WebPreview/games.json")).text();
  } catch (error) {
    console.warn("Cannot compare with existing deployment",error.message);
  }
  if (previous === JSON.stringify(releaseIndex(groups))) await unchanged();
}
const read=runInNewContext((await readFile("site/package.js","utf8"))+"\nreadPreviewPackage",
  {crypto:globalThis.crypto,TextEncoder,TextDecoder});
await mkdir("public/games",{recursive:true});
const items = await collectReleases(groups,
  async url => Buffer.from(await (await get(url)).arrayBuffer()),read,
  async (item,data) => {
    console.log("Verified",item.gameId,item.version);
    await writeFile("public/games/"+item.hash+".bin",data);
  });
const json=JSON.stringify(items);
if (previous===json) await unchanged();
await writeFile("public/games.json",json);

