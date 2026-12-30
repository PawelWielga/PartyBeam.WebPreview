const test = require("node:test");
const assert = require("node:assert/strict");
const {usableGames,gameChoices,buildKey} = require("../site/catalog.js");

const release = gameId => ({gameId,title:"Same",summary:"",hash:"a".repeat(64),size:50,version:"1"});
const main = id => ({...release(id),commit:"b".repeat(40)});
const releases = [release("two"),release("one")];

test("missing and invalid builds fall back by ID, preserving main-only games", () => {
  for (const bad of [[],[null],[{...main("two"),size:0}],[main("two"),main("two")]]) {
    const valid = usableGames([main("one"),...bad,main("three")],true);
    assert.deepEqual(gameChoices(valid,releases),[
      {item:main("one"),source:"main",backup:{item:release("one"),source:"release"}},
      {item:main("three"),source:"main",backup:undefined},
      {item:release("two"),source:"release"}
    ]);
  }
});

test("only the failed build is replaced, even with identical versions and hashes", () => {
  const failed = new Set([buildKey(main("one"))]);
  const choices = gameChoices([main("one"),main("two")],releases,failed);
  assert.deepEqual(choices[0],{item:release("one"),source:"release"});
  assert.equal(choices[1].source,"main");
  for (const change of [{commit:"c".repeat(40)},{hash:"d".repeat(64)}])
    assert.equal(gameChoices([{...main("one"),...change}],releases,failed)[0].source,"main");
});

test("either index can be used independently", () => {
  assert.deepEqual(gameChoices([],releases),releases.map(item=>({item,source:"release"})));
  assert.equal(gameChoices([main("one")],[])[0].source,"main");
});

test("try only older versions of the same game and remember the one that started", () => {
  const latest = {...release("one"),version:"3",hash:"3".repeat(64)};
  const second = {...latest,version:"2",hash:"2".repeat(64)};
  const index = [{...latest,older:[null,release("two"),second,second,{...second,size:0},release("one")]}];
  const [first] = gameChoices([main("one")],index);
  assert.deepEqual(first.backup.item,latest);
  assert.deepEqual(first.backup.backup.item,second);
  assert.deepEqual(first.backup.backup.backup,{item:release("one"),source:"release"});
  const failed = new Set([main("one"),latest,second].map(buildKey));
  assert.deepEqual(gameChoices([main("one")],index,failed),[{item:release("one"),source:"release"}]);
  assert.deepEqual(gameChoices([],index)[0],first.backup);
});
