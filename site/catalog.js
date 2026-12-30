// The browser and the snapshot publisher consume the same untrusted index.
function usableGames(items, preview) {
  if (!Array.isArray(items)) throw Error("Invalid game index");
  const counts = new Map();
  for (const item of items) {
    if (typeof item?.gameId === "string")
      counts.set(item.gameId, (counts.get(item.gameId) ?? 0) + 1);
  }
  const text = value => typeof value === "string" && value.trim().length > 0;
  return items.filter(item =>
    text(item?.gameId) && counts.get(item.gameId) === 1 &&
    text(item.title) && text(item.version) && typeof item.summary === "string" &&
    text(item.hash) && /^[a-f0-9]{64}$/.test(item.hash) &&
    ((!preview && item.commit === undefined) ||
      (text(item.commit) && /^[a-f0-9]{40}$/.test(item.commit))) &&
    Number.isSafeInteger(item.size) && item.size > 0 && item.size <= 128*1024*1024);
}

// Never take a package URL or backup from an index entry. Pair only the same game.
function buildKey(item) {
  return JSON.stringify([item.gameId,item.commit,item.hash]);
}

function gameChoices(main, releases, failed = new Set()) {
  const available = new Map();
  for (const {older,...latest} of releases) {
    const versions = new Set([latest.version]);
    const items = [latest];
    for (const item of Array.isArray(older) ? older : []) {
      if (item?.gameId !== latest.gameId || item.commit !== undefined ||
          versions.has(item.version) || !usableGames([item],false).length) continue;
      versions.add(item.version);
      items.push(item);
    }
    let choice;
    for (const item of items.reverse()) {
      if (choice && failed.has(buildKey(item))) continue;
      choice = choice ? {item,source:"release",backup:choice} : {item,source:"release"};
    }
    available.set(latest.gameId,choice);
  }
  const choices = main.map(item => {
    const backup = available.get(item.gameId);
    available.delete(item.gameId);
    if (backup && failed.has(buildKey(item))) return backup;
    return {item,source:"main",backup};
  });
  choices.push(...available.values());
  return choices;
}

if (typeof module !== "undefined") module.exports = {usableGames,gameChoices,buildKey};
