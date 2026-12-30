const test = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {usableGames} = require("../site/catalog.js");
const {releaseCandidates,collectReleases} = require("../releases.mjs");

const hash = data => createHash("sha256").update(data).digest("hex");
const silent = () => {};
const latest = "1.0.0-test.2", old = "1.0.0-test.1";
const body = (gameId,version) => Buffer.from(JSON.stringify({gameId,version}));
function fixture() {
  const games = ["partybeam.one","partybeam.two"].map(gameId=>({
    gameId,catalogMetadata:{locales:{en:{title:gameId,summary:"Test"}}},
    releases:[latest,old].map(version=>{
      const bytes=body(gameId,version);
      const fileName=gameId+"-"+version+(version===latest?".pbg":".partybeam");
      return {version,channel:"test",publicationState:"published",package:{
        fileName,assetUrl:"https://github.com/PawelWielga/PartyBeam.GameCatalog/releases/download/game-"+gameId+"-v"+version+"/"+fileName,
        sizeBytes:bytes.length,integrity:{algorithm:"SHA-256",digest:hash(bytes)}
      }};
    })
  }));
  const common = {catalogId:"partybeam-official",schemaVersion:1};
  const channel = {...common,channel:"test",games:games.map(({gameId})=>({gameId,latestVersion:latest,versions:[latest,old]}))};
  return {catalog:{...common,games},channel};
}
const read = async blob => ({manifest:JSON.parse(await blob.text())});
const fetchGame = async url => body(url.includes("partybeam.one")?"partybeam.one":"partybeam.two",url.includes(latest)?latest:old);
test("bad metadata does not invalidate either browser index",()=>{
  const valid = {gameId:"one",version:latest,title:"Good",summary:"",hash:"a".repeat(64),size:30};
  for (const preview of [true,false]) {
    const good = preview ? {...valid,commit:"b".repeat(40)} : valid;
    assert.deepEqual(usableGames([null,{...good,gameId:"two",commit:23},good,{...good,gameId:"three",hash:"bad"}],preview),[good]);
    assert.deepEqual(usableGames([good,good],preview),[]);
  }
  assert.throws(()=>usableGames({},true));
});

test("only unambiguous published test versions are eligible",()=>{
  const {catalog,channel}=fixture();
  const [one,two] = catalog.games;
  one.releases[0].package.assetUrl = "https://example.org/game.pbg";
  two.releases.push({...two.releases[0],publicationState:"delisted"});
  two.releases[1].channel = "stable";
  catalog.games.unshift(null);
  channel.games.push(null);
  const choices = releaseCandidates(catalog,channel,silent);
  assert.deepEqual(choices.map(group=>group.map(i=>i.version)),[[old]]);
  one.releases[1].publicationState = "delisted";
  assert.throws(()=>releaseCandidates(catalog,channel,silent));
  assert.throws(()=>releaseCandidates(catalog,{...channel,channel:"stable"},silent));
});

for (const error of ["network","hash","identity","unsupported"]) {
  test("falls back for "+error+" without downgrading the other game",async()=>{
    const {catalog,channel}=fixture();
    const groups = releaseCandidates(catalog,channel,silent);
    const broken = groups[0][0];
    const saved=[];
    const result = await collectReleases(groups,async url=>{
      if(url===broken.url && error==="network") throw Error("offline");
      const data=await fetchGame(url);
      if(url===broken.url && error==="hash") data[0]^=1;
      return data;
    },async blob=>{
      const value=await read(blob);
      if(value.manifest.gameId===broken.gameId && value.manifest.version===latest) {
        if(error==="identity") value.manifest.gameId="other";
        if(error==="unsupported") throw Error("unsupported package");
      }
      return value;
    },item=>saved.push(item),silent);
    assert.deepEqual(saved,[groups[0][1],...groups[1]]);
    assert.deepEqual(result.map(i=>i.older),[[],[groups[1][1]]]);
    assert.deepEqual(result.map(i=>i.version),[old,latest]);
  });
}

test("skips a game with no usable package, but never publishes an empty catalog",async()=>{
  const {catalog,channel}=fixture();
  const groups = releaseCandidates(catalog,channel,silent);
  const down = async()=>{throw Error("HTTP 404");};
  const result = await collectReleases(groups,url=>url.includes("partybeam.one")?down():fetchGame(url),read,silent,silent);
  assert.deepEqual(result.map(i=>i.gameId),["partybeam.two"]);
  await assert.rejects(collectReleases(groups,down,read,silent,silent),/No verified releases/);
  await assert.rejects(collectReleases(groups,fetchGame,read,down,silent),/HTTP 404/);
});
