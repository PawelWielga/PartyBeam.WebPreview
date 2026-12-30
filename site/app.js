const $ = id => document.getElementById(id);
const games = new Map();
let current, session, width, height;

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
  session = startSession(current,count,report);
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
async function loadFiles(files,release=null) {
  if (importing) return;
  importing = true;
  $("error").hidden = true;
  const errors = [];
  let first;
  try {
    for (const file of files) {
      try {
        const game = await readPreviewPackage(file);
        const {gameId,version,catalog} = game.manifest;
        if (release && (release.gameId!==gameId || release.version!==version)) throw Error("Inna wersja gry niż w katalogu.");
        const id = JSON.stringify([gameId,version,release?.commit ?? release?.hash ?? "local"]);
        if (!games.has(id)) $("game").add(new Option(catalog.canonicalTitle+" · "+version+(release?.commit?" · "+release.commit.slice(0,8):release?"":" · lokalna"),id));
        games.set(id,game);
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
  $("welcome").hidden = !$("welcome").hidden;
  $("studio").hidden = !$("welcome").hidden;
  $("library").textContent = $("welcome").hidden ? "Biblioteka" : "Wróć do gry";
  if (!$("welcome").hidden && online) library(selectedSource);
};
async function download(item) {
  if (importing) return;
  lockLibrary(true);
  $("catalogInfo").textContent = "Pobieranie gry "+item.title+"…";
  $("error").hidden = true;
  try {
    const path = selectedSource==="main" ? previewRoot+item.hash+".pbg" : "games/"+item.hash+".bin";
    const response = await fetch(path,{credentials:"omit",signal:AbortSignal.timeout(60000)});
    if (!response.ok) throw Error("Nie udało się pobrać gry. Odśwież stronę.");
    const data = await response.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
    if (data.byteLength!==item.size || Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("")!==item.hash)
      throw Error("Suma kontrolna pobranej gry jest nieprawidłowa.");
    await loadFiles([new File([data],item.title)],item);
  } catch (error) {
    $("error").textContent = error.message;
    $("error").hidden = false;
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
  async function list(path, preview) {
    const res = await fetch(path,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw Error();
    const items = await res.json();
    if (!Array.isArray(items) || !items.length || items.some(item =>
      !/^[a-f0-9]{64}$/.test(item.hash) || (preview && !/^[a-f0-9]{40}$/.test(item.commit)) ||
      typeof item.title!=="string" || !Number.isSafeInteger(item.size))) throw Error();
    return items;
  }
  try {
    let items;
    hint = "Wydania testowe z GitHub Releases";
    if (source==="main") {
      try {
        items = await list(previewRoot+"games.json?t="+Math.floor(Date.now()/15000),true);
        hint = "Ostatnie poprawne kompilacje z main · wersja i skrót commita";
      } catch {
        hint = "Kanał main jest niedostępny. Wyświetlam wydania z GitHub Releases.";
        source = "release";
      }
    }
    items ??= await list("games.json",false);
    selectedSource = source;
    $("mainBuilds").setAttribute("aria-pressed",String(source==="main"));
    $("releases").setAttribute("aria-pressed",String(source==="release"));
    for (const item of items) {
      const button = document.createElement("button");
      for (const [tag,value] of [["strong",item.title],["span",item.summary],
          ["small",item.version+(item.commit?" · "+item.commit.slice(0,8):"")+" · "+(item.size/1e6).toFixed(1)+" MB"],["b","Graj →"]]) {
        const node = document.createElement(tag);
        node.textContent = value;
        button.append(node);
      }
      button.onclick = () => download(item);
      $("titles").append(button);
    }
    $("catalogInfo").textContent = hint;
  } catch {
    $("catalogInfo").textContent = "Katalog niedostępny. Odśwież stronę lub wybierz plik z dysku.";
  } finally { lockLibrary(false); }
}
library();


