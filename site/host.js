// Game Contract v1 browser transport. The source window determines the player's
// identity. Every restart discards the old routing table and pending messages.
function startSession(game, count, report) {
  const {gameId,version} = game.manifest;
  const roster = Array.from({length:count}, (_,i) => ({
    playerId:"p"+(i+1),displayName:"Gracz "+(i+1),isConnected:true
  }));
  const tv = endpoint(game.tv, "TV");
  const phones = roster.map(p => endpoint(game.phone,p.displayName,p.playerId));
  const surfaces = [tv,...phones];
  const storage = new Map(), encoder = new TextEncoder();
  const queuedInputs = [];
  const keys = new Set(), padStates = new Map();
  let active = 0, revision = 0, animation, failed = false, ended = false;
  const now = () => Math.floor(performance.now());
  // One local clock for TV and controllers, no network hop.
  const timingQuality = {roundTripMilliseconds:0,jitterMilliseconds:0,uncertaintyMilliseconds:1,isTrusted:true};
  function endpoint(component,title,id) {
    return {component,frame:createSurface(title),id,ready:false,mounted:false,seq:0,pending:new Map()};
  }
  function fail(message) {
    if (!failed) report("error",String(message).slice(0,320));
    failed = true;
  }
  const timeout = setTimeout(() => {
    const missing = surfaces.filter(s => !s.ready).map(s => s.frame.title);
    if (missing.length) fail("Brak sygnału gotowości — "+missing.join(", "));
  },20000);
  function send(to,message) {
    const messageJson = JSON.stringify(message);
    if (encoder.encode(messageJson).length > 65536) throw Error("contract.responseTooLarge");
    to.frame.contentWindow?.postMessage({type:"partybeam.runtime.contract",messageJson},"*");
  }
  function emit(to,event,payload) {
    send(to,{type:"contract.event",event,payload});
  }
  function input(phone,data) {
    if (!phone.id || typeof data?.type !== "string" || data.type.length > 128 ||
        !Object.hasOwn(data,"payload")) throw Error("contract.invalidPayload");
    if (ended) return;
    if (!tv.ready) {
      if (queuedInputs.length >= 128) throw Error("contract.limitExceeded");
      queuedInputs.push([phone,data]);
      return;
    }
    const time = now();
    emit(tv,"input",{playerId:phone.id,sequence:++phone.seq,type:data.type,payload:data.payload,
      normalizedTimestampMilliseconds:time,authorityReceiveTimestampMilliseconds:time,timingQuality});
  }
  function request(from,method,p) {
    if (from !== tv && !["controller.input.send","capability.query","diagnostics.emit","timing.now"].includes(method))
      throw Error("contract.methodUnsupported");
    switch (method) {
      case "session.get": return {gameId,gameVersion:version,contractVersion:"1.0.0",roster};
      case "presence.get": return roster.map(({playerId})=>({playerId,state:"connected",timingQuality}));
      case "timing.now": return {timestampMilliseconds:now()};
      case "timing.mapping.sample": return {mappingId:"preview",generation:1,
        runtimeRequestTimestampMilliseconds:p.runtimeRequestTimestampMilliseconds,
        authorityRequestTimestampMilliseconds:now(),authorityResponseTimestampMilliseconds:now()};
      case "controller.input.send": input(from,p); break;
      case "projection.shared.publish":
      case "projection.private.publish": {
        const shared = method === "projection.shared.publish";
        const targets = shared ? phones : phones.filter(s => s.id === p.playerId);
        if (!targets.length || typeof p.type !== "string") throw Error("contract.invalidPayload");
        const projection = {revision:++revision,type:p.type,payload:p.payload};
        for (const phone of targets) {
          if (phone.ready) emit(phone,"controller.projection",projection);
          else {
            if (phone.pending.size >= 128) throw Error("contract.limitExceeded");
            phone.pending.set(method+"|"+p.type,projection);
          }
        }
        break;
      }
      case "capability.query": {
        const available = (game.gamepad && p.capability === "gamepad") || (game.gyro && p.capability === "gyroscope");
        return {capability:p.capability,availability:available?"available":"unavailable",
          reasonCode:available?null:"preview.unsupported"};
      }
      case "storage.read": return {found:storage.has(p.key),value:storage.get(p.key) ?? null};
      case "storage.write":
        if (typeof p.key !== "string" || (storage.size >= 256 && !storage.has(p.key))) throw Error("storage.limitExceeded");
        storage.set(p.key,p.value); break;
      case "storage.delete": storage.delete(p.key); break;
      case "storage.migration.get": return {disposition:"none",fromGameVersion:null,targetGameVersion:version};
      case "diagnostics.emit": break;
      case "session.complete":
      case "session.end.request":
        ended = true;
        report("end","Sesja zakończona");
        break;
      default: throw Error("contract.methodUnsupported");
    }
    return {};
  }
  function receive(event) {
    const from = surfaces.find(s => s.frame.contentWindow && s.frame.contentWindow === event.source);
    const data = event.data;
    if (!from || event.origin !== "null" || !data) return;
    if (data.mount && !from.mounted) {
      from.mounted = true;
      event.source.postMessage({type:"preview.mount",component:from.component,gamepad:game.gamepad||game.gyro,gyro:game.gyro && !!from.id},"*");
      return;
    }
    if (typeof data.problem === "string") return fail(from.frame.title+" — "+data.problem);
    if (data.release) return keys.clear();
    if (typeof data.key === "string") return key(data.key,data.down);
    if (data.type !== "partybeam.runtime.bridge" || typeof data.messageJson !== "string" ||
        data.messageJson.length > 16384 || encoder.encode(data.messageJson).length > 16384) return;
    let m;
    try { m = JSON.parse(data.messageJson); } catch { return; }
    if (m?.type === "runtime.fatal") return fail(from.frame.title+" — "+String(m.message));
    if (m?.type === "runtime.ready" && !from.ready) {
      from.ready = true;
      emit(from,"runtime.bridge.capabilities",{fireAndForgetInput:true});
      for (const p of [...from.pending.values()].sort((a,b)=>a.revision-b.revision)) emit(from,"controller.projection",p);
      from.pending.clear();
      if (from === tv) for (const pair of queuedInputs.splice(0)) input(...pair);
      if (surfaces.every(s => s.ready)) {
        clearTimeout(timeout);
        for (const {playerId} of roster) emit(tv,"player.presence",{playerId,state:"connected",timingQuality});
        if (!failed && !ended) report("ready","Sesja aktywna");
      }
    } else if (m?.type === "controller.input" && from.id) {
      try { input(from,m.input); } catch { fail("Niepoprawne dane kontrolera."); }
    } else if (m?.type === "contract.request" && typeof m.requestId === "string" && m.requestId.length <= 256) {
      const response = {type:"contract.response",requestId:m.requestId};
      try {
        send(from,{...response,ok:true,payload:request(from,m.method,m.payload ?? {})});
      } catch (error) {
        send(from,{...response,ok:false,error:{code:error.message}});
      }
    }
  }

  const bindings = new Set(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Space","Enter",
    "KeyW","KeyS","KeyA","KeyD","KeyZ","KeyX","KeyC","KeyV","KeyQ","KeyE"]);
  function key(code,down) {
    if (!(game.gamepad || game.gyro) || !bindings.has(code)) return;
    if (down) keys.add(code); else keys.delete(code);
    poll();
  }
  function keyboard(e) {
    if (!(game.gamepad || game.gyro) || e.altKey || e.ctrlKey || e.metaKey || !bindings.has(e.code) ||
        e.target.closest?.("input,select,textarea,[contenteditable]")) return;
    if (e.target.closest?.("button") && ["Enter","Space"].includes(e.code) && e.target.matches(":focus-visible")) return;
    e.preventDefault();
    if (!e.repeat) key(e.code,e.type==="keydown");
  }
  function release() { keys.clear(); poll(); }
  function poll() {
    if (game.gyro && !ended) {
      const tilt = 35*(Number(keys.has("ArrowRight"))-Number(keys.has("ArrowLeft")));
      phones[active].frame.contentWindow?.postMessage({type:"preview.tilt",tilt},"*");
    }
    if (!tv.ready || !game.gamepad || ended) return;
    const pads = Array.from(navigator.getGamepads?.() ?? []).filter(p => p?.connected && p.mapping === "standard");
    phones.forEach((phone,index) => {
      const pad = pads[index];
      const k = name => index === active && keys.has(name);
      const button = i => !!pad?.buttons[i]?.pressed;
      const axis = i => Math.abs(pad?.axes[i] ?? 0) > .15 ? pad.axes[i] : 0;
      const x = Number(k("ArrowRight")||k("KeyD")||button(15))-Number(k("ArrowLeft")||k("KeyA")||button(14));
      const y = Number(k("ArrowDown")||button(13))-Number(k("ArrowUp")||button(12));
      const state = {
        move:{x:x||axis(0),y:y||axis(1)},look:{x:axis(2),y:axis(3)},
        leftTrigger:k("KeyS")?1:pad?.buttons[6]?.value ?? 0,rightTrigger:k("KeyW")?1:pad?.buttons[7]?.value ?? 0,
        primary:k("KeyZ")||k("Space")||button(0),secondary:k("KeyX")||button(1),
        tertiary:k("KeyC")||button(2),quaternary:k("KeyV")||button(3),
        leftShoulder:k("KeyQ")||button(4),rightShoulder:k("KeyE")||button(5),menu:k("Enter")||button(9)
      };
      const json = JSON.stringify(state);
      if (!pad && !padStates.has(index) && !(index===active && keys.size)) return;
      if (padStates.get(index) !== json) {
        input(phone,{type:"partybeam.gamepad.v1",payload:state});
        padStates.set(index,json);
      }
    });
  }
  function tick() { poll(); animation = requestAnimationFrame(tick); }
  if (game.gamepad) tick();
  addEventListener("message",receive);
  addEventListener("keydown",keyboard);
  addEventListener("keyup",keyboard);
  addEventListener("blur",release);
  return {
    tv:tv.frame, phones:phones.map(p=>p.frame),
    select(index) { release(); active = index; },
    dispose() {
      clearTimeout(timeout);
      cancelAnimationFrame(animation);
      removeEventListener("message",receive);
      removeEventListener("keydown",keyboard);
      removeEventListener("keyup",keyboard);
      removeEventListener("blur",release);
      for (const s of surfaces) s.frame.remove();
    }
  };
}

