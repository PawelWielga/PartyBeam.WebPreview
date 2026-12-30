// Deliberately narrow importer for local, unsigned GameSdk v1 development builds.
// No extraction to disk and no trust decision on behalf of PartyBeam.Platform.
const readPreviewPackage = (() => {
  const MB = 1024 * 1024;
  const decoder = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true});
  function check(ok, reason = "Nieprawidłowa paczka ZIP z GameSdk.") {
    if (!ok) throw new Error(reason);
  }

  const table = Uint32Array.from({ length: 256 }, (_, x) => {
    for (let i=0; i<8; i++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1;
    return x;
  });
  function crc32(bytes) {
    let v = -1;
    for (let i=0; i<bytes.length; i++) v = (v >>> 8) ^ table[(v ^ bytes[i]) & 255];
    return (v ^ -1) >>> 0;
  }
  // Accept only the contiguous STORED layout produced by GameSdk, including
  // a matching central directory. All values are views of the original file.
  function unpack(bytes, budget, maxFiles = 10000) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const u16 = i => view.getUint16(i,true), u32 = i => view.getUint32(i,true);
    const end = bytes.length - 22;
    check(end >= 0 && u32(end) === 0x06054b50 && !u32(end+4) && !u16(end+20));
    const count = u16(end+10), start = u32(end+16);
    check(count && count <= maxFiles && count === u16(end+8) && start+u32(end+12) === end);
    const files = new Map(), seen = new Set();
    let local = 0, pos = start;
    for (let i=0; i<count; i++) {
      check(pos+46 <= end && local+30 <= start && u32(pos) === 0x02014b50 && u32(local) === 0x04034b50);
      check(u32(pos+42) === local && !u32(pos+30) && !u16(pos+34) && !u32(pos+38));
      check(u16(local+6) === 0x800 && !u16(local+8) && !u16(local+28),
        "Obsługiwane są paczki STORED wygenerowane przez GameSdk.");
      for (let j=0; j<26; j++) check(bytes[pos+6+j] === bytes[local+4+j]);
      const n = u16(pos+28), size = u32(pos+24), offset = local+30+n;
      check(size === u32(pos+20) && offset+size <= start && pos+46+n <= end);
      check(size <= 64*MB && (budget.left -= size) >= 0, "Przekroczono limit rozmiaru komponentów.");
      const name = decoder.decode(bytes.subarray(local+30,offset));
      check(name === decoder.decode(bytes.subarray(pos+46,pos+46+n)));
      check(!/[\\:\x00-\x1f\x7f-\x9f?#]/u.test(name) &&
        name.split("/").every(p => p.trim() && p !== "." && p !== "..") && !seen.has(name.toUpperCase()));
      seen.add(name.toUpperCase());
      const data = bytes.subarray(offset,offset+size);
      check(crc32(data) === u32(pos+16), "Uszkodzona zawartość ZIP.");
      files.set(name,data);
      pos += 46+n;
      local = offset+size;
    }
    check(pos === end && local === start);
    return files;
  }
  async function verify(bytes, expected) {
    check(typeof expected === "string" && /^[0-9a-f]{64}$/i.test(expected) && bytes, "Brak danych integralności.");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    check(Array.from(hash, b => b.toString(16).padStart(2,"0")).join("") === expected.toLowerCase(),
      "Suma SHA-256 paczki się nie zgadza.");
  }
  return async function read(file) {
    check(file.size <= 128*MB, "Maksymalny rozmiar paczki to 128 MB.");
    check(globalThis.crypto?.subtle, "Otwórz stronę przez HTTPS, localhost lub bezpośrednio z dysku.");
    const budget = {left:256*MB};
    const files = unpack(new Uint8Array(await file.arrayBuffer()), budget, 16);
    function metadata(key) {
      const data = files.get(key);
      check(data?.length <= MB, "Brak lub zbyt duży plik " + key);
      return JSON.parse(decoder.decode(data));
    }
    const manifest = metadata("manifest.json"), envelope = metadata("signature.json");
    check(manifest.schemaVersion === 1 && envelope.schemaVersion === 1, "Wymagana paczka v1.");
    check(!Object.hasOwn(envelope,"signature"), "Tester obsługuje wyłącznie niepodpisane paczki deweloperskie.");
    await verify(files.get("manifest.json"), envelope.manifestSha256);
    const {gameId, version, players, gameContract, components, catalog, capabilities} = manifest;
    check([gameId,version,catalog?.canonicalTitle].every(v => typeof v === "string" && v.trim() && v.length <= 160),
      "Brakuje identyfikatora, wersji lub tytułu gry.");
    check(gameContract?.minimumVersion === "1.0.0" && gameContract.maximumVersionExclusive === "2.0.0",
      "Tester obsługuje Game Contract 1.0.0 w zakresie 1.x.");
    check(manifest.controllerTopology === "onePhonePerPlayer", "Gra wymaga innego układu kontrolerów.");
    check(Number.isInteger(players?.minimum) && Number.isInteger(players.maximum) &&
      players.minimum >= 1 && players.minimum <= 4 && players.maximum >= players.minimum, "Nieobsługiwana liczba graczy.");
    check(capabilities.required.every(c => ["gamepad","gyroscope"].includes(c)), "Gra wymaga funkcji niedostępnych w przeglądarce.");
    const assets = [...components,...(catalog.artwork ?? [])];
    const names = new Set(["manifest.json","signature.json",...assets.map(a => a.artifactPath)]);
    check(names.size === assets.length+2 && names.size === files.size);
    for (const asset of assets) await verify(files.get(asset.artifactPath),asset.sha256);
    const lines = [...components].sort((a,b) => a.artifactPath < b.artifactPath ? -1 : 1)
      .map(c => ["component",c.kind,c.artifactPath,c.sha256.toLowerCase()].join(":"));
    const descriptor = ["partybeam-package-content-v1","manifest:"+envelope.manifestSha256.toLowerCase(),...lines,""].join("\n");
    await verify(new TextEncoder().encode(descriptor),envelope.packageSha256);
    const parts = new Map();
    for (const c of components) {
      check(["tv","androidController","browserController"].includes(c.kind) && !parts.has(c.kind));
      const data = unpack(files.get(c.artifactPath), budget);
      check(data.has(c.entryPoint) && /\.html?$/i.test(c.entryPoint), "Brak strony startowej komponentu.");
      // Copy just this component, never expose the entire package buffer to a frame.
      parts.set(c.kind,{entry:c.entryPoint, orientation:c.controllerOrientation,
        files:new Map(Array.from(data, ([path,bytes]) => [path,bytes.slice()]))});
    }
    const tv = parts.get("tv"), phone = parts.get("browserController") ?? parts.get("androidController");
    check(tv && phone, "Potrzebny jest ekran TV i kontroler.");
    return {manifest,tv,phone,gyro:capabilities.required.includes("gyroscope"),gamepad:[...capabilities.required,...capabilities.optional].includes("gamepad")};
  };
})();

