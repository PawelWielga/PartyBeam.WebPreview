const $ = id => document.getElementById(id);
const games = new Map();
let current, session, width, height;
const failedBuilds = new Set();
let generation = 0;
let sessionId = 0;

function scalePhone() {
  if (!session) return;
  for (const frame of session.phones) {
    frame.style.width = width+"px";
    frame.style.height = height+"px";
    frame.style.transform = "scale("+($("phone").clientWidth/width)+")";
  }
}
new ResizeObserver(scalePhone).observe($("phone"));

function selectPlayer(index) {
  session.select(index);
  session.phones.forEach((frame,i) => {
    frame.style.visibility = i===index ? "visible" : "hidden";
    $("tabs").children[i].setAttribute("aria-pressed",String(i===index));
  });
}
function report(state,message) {
  $("status").dataset.state = state;
  $("status").textContent = message;
}
function restart() {
  session?.dispose();
  document.activeElement?.blur();
  report("loading","Uruchamianie gry…");
  const count = Number($("count").value);
  ++generation;
  const id = ++sessionId;
  const choice = current.choice;
  let starting = true;
  function onState(state,message) {
    if (sessionId !== id) return;
    if (starting && state==="error" && choice?.backup && $("welcome").hidden) {
      starting = false;
      const run = ++generation;
      const failedId = $("game").value;
      tryVersions(choice,run,message).then(switched => {
        if (switched && games.get(failedId)?.choice === choice) {
          games.delete(failedId);
          Array.from($("game").options).find(o=>o.value===failedId)?.remove();
        }
      }).catch(error => {
        if (generation===run) report("error",error.message);
      });
      return;
    }
    if (starting && state==="error" && choice && !choice.backup) {
      message = "Brak działającej wersji. "+sourceLabel(choice)+" "+choice.item.version+" — "+message;
    }
    if (starting && state==="ready") {
      for (const key of choice?.skipped ?? []) failedBuilds.add(key);
    }
    if (state==="ready" || state==="end" || state==="error") starting = false;
    report(state,message);
  }
  try {
    session = startSession(current,count,onState);
  } catch (error) {
    session = undefined;
    onState("error",error.message);
    return;
  }
  $("tv").replaceChildren(session.tv);
  const landscape = current.phone.orientation === "landscape";
  [width,height] = landscape ? [844,390] : [390,844];
  $("phone").style.aspectRatio = width+"/"+height;
  $("phone").classList.toggle("portrait",!landscape);
  $("phone").replaceChildren(...session.phones);
  $("tabs").replaceChildren(...session.phones.map((frame,i) => {
    const button = document.createElement("button");
    button.textContent = i+1;
    button.title = frame.title;
    button.setAttribute("aria-label",frame.title);
    button.onclick = () => { selectPlayer(i); button.blur(); };
    return button;
  }));
  scalePhone();
  selectPlayer(0);
}
function chooseGame() {
  current = games.get($("game").value);
  const {players,catalog} = current.manifest;
  const previous = Number($("count").value);
  $("count").replaceChildren();
  for (let i=players.minimum;i<=Math.min(4,players.maximum);i++) $("count").add(new Option(i,i));
  if (previous >= players.minimum && previous <= players.maximum) $("count").value = previous;
  $("gyro").hidden = !current.gyro;
  $("mapping").hidden = !current.gamepad;
  $("help").textContent = catalog.localized?.pl?.instructions ?? catalog.localized?.en?.instructions ??
    "Użyj kontrolera po prawej stronie. Numer nad ekranem przełącza gracza.";
  $("library").textContent = "Biblioteka";
  $("welcome").hidden = true;
  $("studio").hidden = $("actions").hidden = false;
  restart();
}
let importing = false;
function sourceLabel({item,source}) {
  return source==="main" ? "main "+item.commit.slice(0,8) : "GitHub Releases";
}
function registerGame(game,choice) {
  const {gameId,version,catalog} = game.manifest;
  const item = choice?.item;
  const id = JSON.stringify([gameId,version,choice?.source,item?.commit,item?.hash]);
  const label = item ? sourceLabel(choice) : "lokalna";
  if (!games.has(id)) $("game").add(new Option(catalog.canonicalTitle+" · "+version+" · "+label,id));
  games.set(id,{...game,choice});
  return id;
}
function play(game,choice) {
  $("game").value = registerGame(game,choice);
  chooseGame();
}
async function loadFiles(files) {
  if (importing) return;
  importing = true;
  $("error").hidden = true;
  const errors = [];
  let first;
  try {
    for (const file of files) {
      try {
        const game = await readPreviewPackage(file);
        const id = registerGame(game);
        first ??= id;
      } catch (e) { errors.push(file.name+" — "+e.message); }
    }
    if (first) {
      $("game").value = first;
      chooseGame();
    }
  } finally {
    importing = false;
    $("error").textContent = errors.join(" · ");
    $("error").hidden = !errors.length;
  }
}
$("choose").onclick = $("open").onclick = () => $("files").click();
$("files").onchange = e => {
  const files = Array.from(e.target.files);
  e.target.value = "";
  loadFiles(files);
};
$("game").onchange = chooseGame;
$("count").onchange = $("restart").onclick = restart;
$("full").onclick = () => $("tv").requestFullscreen().then(() => $("full").blur()).catch(() => report("error","Pełny ekran jest niedostępny."));
addEventListener("dragover",e => {
  e.preventDefault();
  $("drop").hidden = false;
});
addEventListener("dragleave",e => { if (!e.relatedTarget) $("drop").hidden = true; });
addEventListener("drop",e => {
  e.preventDefault();
  $("drop").hidden = true;
  loadFiles(Array.from(e.dataTransfer.files));
});

const previewRoot = "https://raw.githubusercontent.com/PawelWielga/PartyBeam.PreviewBuilds/current/";
const online = location.hostname === "pawelwielga.github.io";
let hint, selectedSource = online ? "main" : "release";
const lockLibrary = on => {
  for (const b of document.querySelectorAll("#sources button,#titles button")) b.disabled = on;
};
$("library").onclick = () => {
  ++generation;
  $("welcome").hidden = !$("welcome").hidden;
  $("studio").hidden = !$("welcome").hidden;
  $("library").textContent = $("welcome").hidden ? "Biblioteka" : "Wróć do gry";
  if (!$("welcome").hidden && online) library(selectedSource);
};
async function fetchGame({item,source}) {
  const path = source==="main" ? previewRoot+item.hash+".pbg" : "games/"+item.hash+".bin";
  const response = await fetch(path,{credentials:"omit",signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error("Nie udało się pobrać gry (HTTP "+response.status+").");
  const data = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
  if (data.byteLength!==item.size || Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("")!==item.hash)
    throw Error("Suma kontrolna pobranej gry jest nieprawidłowa.");
  const game = await readPreviewPackage(new File([data],item.title));
  if (item.gameId!==game.manifest.gameId || item.version!==game.manifest.version)
    throw Error("Inna gra lub wersja niż w katalogu.");
  return game;
}

// Resume the same chain after a startup error. Remember failures only once
// the TV and every controller have signalled readiness for a replacement.
async function tryVersions(choice,run,startError) {
  const skipped = [...(choice.skipped ?? [])];
  let reason = startError;
  while (run===generation) {
    if (reason !== undefined) {
      if (!choice.backup) {
        throw Error("Brak działającej wersji. "+sourceLabel(choice)+" "+choice.item.version+" — "+reason);
      }
      skipped.push(buildKey(choice.item));
      choice = choice.backup;
      const text = "Próbuję GitHub Releases · "+choice.item.version+"…";
      if ($("welcome").hidden) report("loading",text);
      else $("catalogInfo").textContent = text;
    }
    let game;
    try {
      game = await fetchGame(choice);
    } catch (error) {
      reason = error?.message ?? String(error);
      continue;
    }
    if (run!==generation) return false;
    play(game,{...choice,skipped});
    return true;
  }
}

async function download(choice) {
  if (importing) return;
  const run = ++generation;
  lockLibrary(true);
  $("catalogInfo").textContent = "Pobieranie gry "+choice.item.title+"…";
  $("error").hidden = true;
  try {
    await tryVersions(choice,run);
  } catch (error) {
    if (run===generation) {
      $("error").textContent = error.message;
      $("error").hidden = false;
    }
  } finally {
    lockLibrary(false);
    $("catalogInfo").textContent = hint;
  }
}
$("mainBuilds").onclick = () => library("main");
$("releases").onclick = () => library("release");
async function library(source = selectedSource) {
  if (location.protocol==="file:") return;
  $("catalog").hidden = false;
  $("library").hidden = false;
  $("sources").hidden = !online;
  $("titles").replaceChildren();
  $("catalogInfo").textContent = "Pobieranie listy gier…";
  $("error").hidden = true;
  lockLibrary(true);
  let skipped = 0;
  async function list(path, preview) {
    const res = await fetch(path,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw Error();
    const raw = await res.json();
    const items = usableGames(raw, preview);
    if (!items.length) throw Error();
    if (preview || source==="release" || !online) skipped = raw.length - items.length;
    return items;
  }
  try {
    const [main,releases] = await Promise.all([
      source==="main" ? list(previewRoot+"games.json?t="+Math.floor(Date.now()/15000),true).catch(()=>[]) : [],
      list("games.json",false).catch(()=>[])
    ]);
    if (!main.length && !releases.length) throw Error();
    const choices = gameChoices(main,releases,failedBuilds);
    hint = "Wydania testowe z GitHub Releases";
    if (source==="main") {
      if (!main.length) {
        source = "release";
        hint = "Kanał main jest niedostępny. Wyświetlam wydania z GitHub Releases.";
      } else {
        hint = "Najnowsze kompilacje z main";
        const replacements = choices.filter(c=>c.source==="release").length;
        if (replacements) hint += " · Gry zastąpione wydaniami z GitHub Releases: "+replacements;
        if (!releases.length) hint += " · GitHub Releases niedostępne";
      }
    }
    if (skipped) hint += " · Liczba pominiętych wpisów: "+skipped;
    selectedSource = source;
    $("mainBuilds").setAttribute("aria-pressed",String(source==="main"));
    $("releases").setAttribute("aria-pressed",String(source==="release"));
    for (const choice of choices) {
      const {item} = choice;
      const button = document.createElement("button");
      for (const [tag,value] of [["strong",item.title],["span",item.summary],
          ["small",item.version+" · "+sourceLabel(choice)+" · "+(item.size/1e6).toFixed(1)+" MB"],["b","Graj →"]]) {
        const node = document.createElement(tag);
        node.textContent = value;
        button.append(node);
      }
      button.onclick = () => download(choice);
      $("titles").append(button);
    }
    $("catalogInfo").textContent = hint;
  } catch {
    $("catalogInfo").textContent = "Katalog niedostępny. Odśwież stronę lub wybierz plik z dysku.";
  } finally { lockLibrary(false); }
}
library();


