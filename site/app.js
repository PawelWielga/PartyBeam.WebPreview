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
  $("mapping").hidden = !current.gamepad;
  $("help").textContent = catalog.localized?.pl?.instructions ?? catalog.localized?.en?.instructions ??
    "Użyj kontrolera po prawej stronie. Numer nad ekranem przełącza gracza.";
  $("welcome").hidden = true;
  $("studio").hidden = $("actions").hidden = false;
  restart();
}
let importing = false;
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
        const {gameId,version,catalog} = game.manifest;
        const id = JSON.stringify([gameId,version]);
        if (!games.has(id)) $("game").add(new Option(catalog.canonicalTitle+" · "+version,id));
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

