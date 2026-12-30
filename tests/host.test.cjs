const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup() {
  const events = {};
  const frames = [];
  const global = {
    addEventListener(name,fn) { events[name]=fn; },
    removeEventListener(name) { delete events[name]; },
    setTimeout() {},clearTimeout() {},cancelAnimationFrame() {},
    TextEncoder,performance,
    createSurface(title) {
      const sent = [];
      const frame = {
        title,sent,remove() {},
        contentWindow:{postMessage({messageJson}) { sent.push(JSON.parse(messageJson)); }}
      };
      frames.push(frame);
      return frame;
    }
  };
  const host = fs.readFileSync(path.join(__dirname,"../site/host.js"),"utf8");
  const start = vm.runInNewContext(host+"\nstartSession",global);
  const api = start({manifest:{gameId:"fixture",version:"1"}},2,() => {});
  function message(from,body,origin="null") {
    events.message({source:frames[from].contentWindow,origin,
      data:{type:"partybeam.runtime.bridge",messageJson:JSON.stringify(body)}});
  }
  function request(from,method,payload={}) {
    message(from,{type:"contract.request",requestId:"req",method,payload});
    return frames[from].sent.at(-1);
  }
  const ready = index => message(index,{type:"runtime.ready"});
  return {api,frames,events,message,request,ready};
}

test("session and presence share the same frozen roster",() => {
  const {request} = setup();
  const ids = request(0,"session.get").payload.roster.map(p=>p.playerId);
  assert.deepEqual(ids,["p1","p2"]);
  assert.deepEqual(request(0,"presence.get").payload.map(p=>p.playerId),ids);
});

test("input is bound to the sender, queued before ready and sequenced per player",() => {
  const {ready,request,message,frames} = setup();
  const input = {type:"move",playerId:"p1",payload:12};
  request(2,"controller.input.send",input);
  ready(0);
  message(2,{type:"controller.input",input});
  message(1,{type:"controller.input",input});
  const received = frames[0].sent.filter(e=>e.event==="input").map(e=>[e.payload.playerId,e.payload.sequence]);
  assert.deepEqual(received,[["p2",1],["p2",2],["p1",1]]);
});

test("a private projection reaches only the correct controller after startup",() => {
  const {ready,request,frames} = setup();
  const data = {type:"state",playerId:"p2",payload:"private"};
  assert.equal(request(0,"projection.private.publish",data).ok,true);
  ready(1); ready(2);
  assert(!frames[1].sent.some(m=>m.event==="controller.projection"));
  assert.equal(frames[2].sent.at(-1).payload.payload,"private");
  request(0,"projection.shared.publish",{type:"score",payload:5});
  for (const f of frames.slice(1)) assert.equal(f.sent.at(-1).payload.payload,5);
});

test("unsupported methods, wrong role, foreign origin and disposal",() => {
  const {api,request,message,frames,events} = setup();
  message(0,{type:"runtime.ready"},"https://outside.invalid");
  assert.equal(frames[0].sent.length,0);
  assert.equal(request(0,"network.fetch").ok,false);
  assert.equal(request(1,"projection.private.publish").ok,false);
  api.dispose();
  assert.equal(Object.keys(events).length,0);
});

