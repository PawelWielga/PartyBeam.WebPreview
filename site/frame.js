// Runs in an opaque-origin sandbox. Package HTML is never parsed in the host.
function bootSurface() {
  const nonce = document.currentScript.nonce;
  const tell = data => parent.postMessage(data, "*");
  const fail = reason => tell({problem:String(reason?.message ?? reason).slice(0,320)});
  addEventListener("error", event => fail(event.message || "Błąd zasobu komponentu"), true);
  addEventListener("unhandledrejection", event => fail(event.reason));
  let gamepad = false;
  const keys = ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Space","Enter","Escape",
    "KeyW","KeyS","KeyA","KeyD","KeyZ","KeyX","KeyC","KeyV","KeyQ","KeyE"];
  for (const type of ["keydown","keyup"]) addEventListener(type, event => {
    if (!gamepad || event.code === "Escape" || event.ctrlKey || event.metaKey || event.altKey || !keys.includes(event.code) ||
        event.target.closest?.("input,textarea,select,[contenteditable]")) return;
    if (!event.target.closest?.("button,a") || !["Enter","Space"].includes(event.code)) event.preventDefault();
    else return;
    if (!event.repeat) tell({key:event.code,down:type==="keydown"});
  });
  addEventListener("blur", () => tell({release:true}));

  function mount({entry, files}) {
    const decoder = new TextDecoder();
    const text = path => decoder.decode(files.get(path));
    const blob = (data,type) => URL.createObjectURL(new Blob([data],{type}));
    const mime = {png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",
      svg:"image/svg+xml",gif:"image/gif",avif:"image/avif",mp3:"audio/mpeg",wav:"audio/wav",
      ogg:"audio/ogg",mp4:"video/mp4",webm:"video/webm",woff2:"font/woff2",woff:"font/woff",
      ttf:"font/ttf",json:"application/json",wasm:"application/wasm"};
    const virtual = "https://component.invalid/";
    const urls = new Map(), modules = new Map();
    function pathOf(base, ref) {
      if (!ref || ref.startsWith("#") || /^(?:[a-z]+:|\/\/)/i.test(ref)) return;
      try {
        const path = new URL(ref,virtual+base);
        return decodeURIComponent(path.pathname.slice(1));
      } catch { return; }
    }
    function resolve(base, ref) {
      const path = pathOf(base,ref);
      return urls.get(path) ?? modules.get(path) ?? ref;
    }
    for (const [path,data] of files) {
      const ext = path.split(".").pop().toLowerCase();
      if (["mjs","js"].includes(ext)) modules.set(path,"preview:/"+encodeURIComponent(path));
      else if (!["html","htm","css"].includes(ext)) urls.set(path,blob(data,mime[ext] || "application/octet-stream"));
    }
    const css = (base,source) => source.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
      (_,q,ref) => 'url("'+resolve(base,ref)+'")');
    for (const path of files.keys()) if (/\.css$/i.test(path)) urls.set(path,blob(css(path,text(path)),"text/css"));
    // Vite emits relative URL literals (including new URL(..., import.meta.url)).
    // A module name per file lets the browser resolve cyclic imports as well.
    function rewrite(base,source) {
      return source.replace(/(["'\x60])([^"'\x60\s\\$]{1,400}\.[a-z0-9]{1,12})\1/gi, (whole,q,ref) => {
        const path = pathOf(base,ref);
        const replacement = modules.get(path) ?? urls.get(path);
        return replacement ? q+replacement+q : whole;
      });
    }
    const imports = {};
    for (const [path,id] of modules) {
      const url = blob(rewrite(path,text(path)),"text/javascript");
      urls.set(path,url);
      imports[id] = url;
    }
    const map = document.createElement("script");
    map.type = "importmap";
    map.nonce = nonce;
    map.textContent = JSON.stringify({imports});
    document.head.append(map);

    const doc = new DOMParser().parseFromString(text(entry),"text/html");
    document.documentElement.lang = doc.documentElement.lang;
    const scripts = [...doc.querySelectorAll("script")].filter(s => !s.type || /module|javascript/.test(s.type));
    for (const script of scripts) script.remove();
    for (const node of doc.querySelectorAll("base,meta[http-equiv],link[rel=modulepreload]")) node.remove();
    for (const node of doc.querySelectorAll("[src],[href],[poster],[style],style")) {
      for (const attr of ["src","href","poster"]) if (node.hasAttribute(attr)) {
        node.setAttribute(attr,resolve(entry,node.getAttribute(attr)));
      }
      if (node.hasAttribute("style")) node.setAttribute("style",css(entry,node.getAttribute("style")));
      if (node.tagName === "STYLE") node.textContent = css(entry,node.textContent);
    }
    document.head.append(...doc.head.childNodes);
    document.body.replaceWith(doc.body);
    for (const original of scripts) {
      const script = document.createElement("script");
      script.async = false;
      script.type = original.type || "text/javascript";
      const src = original.getAttribute("src");
      script.src = src ? resolve(entry,src) : blob(rewrite(entry,original.textContent),"text/javascript");
      if (!script.src.startsWith("blob:")) throw Error("Brak lokalnego skryptu " + src);
      document.body.append(script);
    }
  }
  function receive(event) {
    if (event.source !== parent || event.data?.type !== "preview.mount") return;
    removeEventListener("message",receive);
    gamepad = event.data.gamepad;
    if (event.data.gyro) {
      // This sandbox uses synthetic samples only, never prompts for hardware access.
      Object.defineProperty(window,"DeviceOrientationEvent",{value:class extends Event {
        constructor(type,values){ super(type); Object.assign(this,values); }
      }});
      let tilt = 0;
      addEventListener("message",e => {
        if (e.source === parent && e.data?.type === "preview.tilt") tilt = e.data.tilt;
      });
      setInterval(() => {
        const sample = new Event("deviceorientation");
        dispatchEvent(Object.assign(sample,{alpha:0,beta:-tilt,gamma:tilt,absolute:false}));
      },50);
    }
    try { mount(event.data.component); } catch (error) { fail(error); }
  }
  addEventListener("message",receive);
  tell({mount:true});
}

function createSurface(title) {
  const iframe = document.createElement("iframe");
  iframe.title = title;
  iframe.sandbox = "allow-scripts";
  iframe.referrerPolicy = "no-referrer";
  const nonce = crypto.randomUUID().replaceAll("-","");
  const csp = "default-src 'none'; script-src 'nonce-"+nonce+"' blob:; style-src 'unsafe-inline' blob:; "+
    "img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src blob: data:; "+
    "base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'";
  iframe.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+
    csp+'"><script nonce="'+nonce+'">('+bootSurface.toString()+')()</script><body></body>';
  return iframe;
}

