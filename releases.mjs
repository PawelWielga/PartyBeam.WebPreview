import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {usableGames} from "./site/catalog.js";

const repo = "https://github.com/PawelWielga/PartyBeam.GameCatalog/releases/download/";

export function releaseCandidates(catalog, channel, warn = console.warn) {
  assert(channel.schemaVersion === 1 && catalog.schemaVersion === 1 &&
    channel.channel === "test" && channel.catalogId === "partybeam-official" &&
    catalog.catalogId === channel.catalogId && Array.isArray(channel.games) && Array.isArray(catalog.games),
    "Unexpected catalog or channel");
  const groups = [];
  for (const entry of channel.games) {
    const id = entry?.gameId;
    const matches = catalog.games.filter(g => g?.gameId === id);
    const game = matches[0];
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9.-]*$/.test(id) || matches.length !== 1 ||
        channel.games.filter(g => g?.gameId === id).length !== 1 || !Array.isArray(game.releases)) {
      warn("Skipping missing or ambiguous game", id);
      continue;
    }
    const {pl,en} = game.catalogMetadata?.locales ?? {};
    // The test index lists versions newest first. Never search outside this channel.
    const versions = new Set([entry.latestVersion,...(Array.isArray(entry.versions) ? entry.versions : [])]);
    const choices = [];
    for (const version of versions) {
      const releases = game.releases.filter(r => r?.version === version);
      const release = releases[0];
      const pkg = release?.package;
      const name = pkg?.fileName;
      if (typeof version !== "string" || !/^[a-zA-Z0-9.+-]+$/.test(version) ||
          releases.length !== 1 || release?.channel !== "test" || release.publicationState !== "published" ||
          ![id+"-"+version+".pbg",id+"-"+version+".partybeam"].includes(name) ||
          pkg.assetUrl !== repo+"game-"+id+"-v"+version+"/"+name || pkg.integrity?.algorithm !== "SHA-256") {
        warn("Skipping unavailable or invalid release",id,version);
        continue;
      }
      const item = {gameId:id,version,title:pl?.title||en?.title,summary:pl?.summary||en?.summary,
        size:pkg.sizeBytes,hash:pkg.integrity.digest,url:pkg.assetUrl};
      if (usableGames([item],false).length) choices.push(item);
      else warn("Skipping invalid metadata",id,version);
    }
    if (choices.length) groups.push(choices);
  }
  assert(groups.length, "No usable releases. Keeping the last deployment.");
  return groups;
}

// Keep one card per game, with verified alternatives in Test channel order.
export function releaseIndex(groups) {
  return groups.map(([latest,...older]) => ({...latest,older}));
}

export async function collectReleases(groups, download, read, save, warn = console.warn) {
  const selected = [];
  for (const choices of groups) {
    const verified = [];
    for (const item of choices) {
      let data;
      try {
        data = await download(item.url);
        assert.equal(data.length,item.size,"Size mismatch");
        assert.equal(createHash("sha256").update(data).digest("hex"),item.hash,"SHA-256 mismatch");
        const {manifest} = await read(new Blob([data]));
        assert.equal(manifest.gameId,item.gameId,"Game ID mismatch");
        assert.equal(manifest.version,item.version,"Version mismatch");
      } catch (error) {
        warn("Skipping failed release",item.gameId,item.version,error.message);
        continue;
      }
      // A runner or disk failure is not a bad game. Stop deployment in that case.
      await save(item,data);
      verified.push(item);
    }
    if (verified.length) selected.push(verified);
  }
  assert(selected.length, "No verified releases. Keeping the last deployment.");
  return releaseIndex(selected);
}
