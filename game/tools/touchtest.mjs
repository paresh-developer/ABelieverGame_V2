// Phone-controls regression test with REAL touch input (21 checks: joystick, run, look, both thumbs,
// finger lift-off, pinch, jump / pause buttons, canvas menu taps).
// It drives a hidden Chrome over the DevTools protocol; Input.dispatchTouchEvent goes through Chrome's
// own input pipeline, so the page receives genuine touch + pointer events as on a phone.
//
//   1. npm run dev                      (port 5173)
//   2. start a throwaway Chrome (GPU rendering, separate profile; your own Chrome is untouched):
//      "C:/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --remote-debugging-port=9333 \
//        --user-data-dir=<some temp folder> --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist about:blank
//   3. node tools/touchtest.mjs 390 844 <screenshot dir>     (portrait)   / 844 390 (landscape)
//   4. close that Chrome and stop the dev server when done.
import { writeFileSync } from "node:fs";

const [W, H, OUT] = [+process.argv[2] || 390, +process.argv[3] || 844, process.argv[4] || "."];
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const page = list.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) {
    pending.get(d.id)(d);
    pending.delete(d.id);
  }
});
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, (d) => (d.error ? rej(new Error(method + ": " + d.error.message)) : res(d.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error("eval: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
// active touch points: the protocol diffs each call against the previous set
const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
  writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.data, "base64"));
};
const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${JSON.stringify(info)}`);
};
const state = () =>
  ev(`(()=>{const g=window.game,p=g.player.position;return {state:g.state,mode:g.touch?.mode,x:p.x,y:p.y,z:p.z,yaw:g.cam.yaw,pitch:g.cam.pitch,dist:g.cam.distance,stick:{...g.input.stick},stickId:g.touch?.stickId,looks:g.touch?.looks.size,dbg:document.querySelector('.tc-dbg')?.textContent,inCar:g.player.inVehicle}})()`);
const guiButton = (label) =>
  ev(`(()=>{const g=window.game,cv=document.getElementById('game'),k=cv.width/cv.clientWidth;for(const a of g.scene.textures.filter(t=>t.getClassName&&t.getClassName()==='AdvancedDynamicTexture'))for(const c of a.getDescendants())if(c.name===${JSON.stringify(label + "_button")}&&c.isVisible){const m=c._currentMeasure;return {x:(m.left+m.width/2)/k,y:(m.top+m.height/2)/k}}return null})()`);
const domCenter = (sel, nth = 0) =>
  ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>getComputedStyle(e).display!=='none')[${nth}];if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,t:e.textContent}})()`);
const tap = async (p, id = 1) => {
  await touch("touchStart", [{ ...p, id }]);
  await sleep(60);
  await touch("touchEnd", []);
  await sleep(150);
};
// drag one finger from a to b in n steps, optionally keeping other fingers held
const drag = async (id, a, b, n = 12, held = [], stepMs = 40) => {
  await touch("touchStart", [...held, { ...a, id }]);
  for (let i = 1; i <= n; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, id };
    await touch("touchMove", [...held, p]);
    await sleep(stepMs);
  }
  return { ...b, id };
};

// ---------------------------------------------------------------- setup
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2.5, mobile: true, screenOrientation: W > H ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } });
await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36", platform: "Android" });
await send("Page.navigate", { url: "http://localhost:5173/?touchdebug" });
for (let i = 0; i < 120; i++) {
  await sleep(500);
  try {
    if (await ev(`!!(window.game && window.game.state==='start' && document.querySelector('.tc-root'))`)) break;
  } catch {}
}
await sleep(1500);
const env = await ev(`({coarse:matchMedia('(pointer: coarse)').matches, touch:'ontouchstart' in window, w:innerWidth, h:innerHeight, dpr:devicePixelRatio, viewport:document.querySelector('meta[name=viewport]').content})`);
console.log("ENV", JSON.stringify(env));
await shot("00_menu");
check("joystick hidden on the title menu", (await ev(`getComputedStyle(document.querySelector('.tc-zone')).display`)) === "none", {});

// ---------------------------------------------------------------- start the game with a real tap
const cont = (await guiButton("Continue")) || (await guiButton("Begin"));
await tap(cont);
await sleep(1500);
let s = await state();
check("tap on menu button starts the game", s.state === "play", { state: s.state, at: cont });
check("controls switch to on-foot mode", s.mode === "foot", { mode: s.mode });
await ev(`(()=>{const m=window.game.player.model;m.antics=false})()`);
await shot("01_play");

// ---------------------------------------------------------------- joystick alone
const zone = await ev(`(()=>{const r=document.querySelector('.tc-zone').getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height}})()`);
const sp = { x: zone.l + zone.w * 0.4, y: zone.t + zone.h * 0.65 };
let s0 = await state();
let held = await drag(1, sp, { x: sp.x, y: sp.y - 40 }, 8);
const baseAt = await ev(`(()=>{const r=document.querySelector('.tc-base').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
check("joystick appears under the thumb", Math.hypot(baseAt.x - sp.x, baseAt.y - sp.y) < 6, { thumb: sp, base: baseAt });
await shot("02_stick_held");
await sleep(1500);
let s1 = await state();
const walked = Math.hypot(s1.x - s0.x, s1.z - s0.z);
check("joystick walks Arjun forward", walked > 0.8 && s1.stick.y > 0.5, { walked: +walked.toFixed(2), stick: s1.stick, dbg: s1.dbg });
// fwd relative to camera: displacement direction vs camera yaw
const dirErr = Math.abs(Math.atan2(Math.sin(Math.atan2(s1.x - s0.x, s1.z - s0.z) - s0.yaw), Math.cos(Math.atan2(s1.x - s0.x, s1.z - s0.z) - s0.yaw)));
check("forward is where the camera looks", dirErr < 0.6, { errRad: +dirErr.toFixed(2) });
// push to the rim: run (in the open square). Compared with a walk in the same spot, so a slow
// test browser (low frame rate = slow motion) cannot fake a pass or a fail.
await touch("touchEnd", []);
const speedAt = async (dy) => {
  await ev(`(()=>{const g=window.game;g.player.teleport(new g.player.position.constructor(0,0.2,-30));g.cam.yaw=Math.PI;})()`);
  await sleep(500);
  await touch("touchStart", [{ ...sp, id: 1 }]);
  await touch("touchMove", [{ x: sp.x, y: sp.y - dy, id: 1 }]);
  await sleep(1500);
  const a0 = await state();
  await sleep(1000);
  const a1 = await state();
  await touch("touchEnd", []);
  await sleep(300);
  return { v: Math.hypot(a1.x - a0.x, a1.z - a0.z), dbg: a1.dbg };
};
const walkV = await speedAt(40);
const runV = await speedAt(75);
const fps = await ev(`(async()=>{const e=window.game.engine;return +e.getFps().toFixed(1)})()`);
check("thumb at the rim runs (vs a walk)", runV.v > walkV.v * 1.8, { walk: +walkV.v.toFixed(2), run: +runV.v.toFixed(2), fps });
await touch("touchStart", [{ ...sp, id: 1 }]);
await touch("touchEnd", []);
await sleep(200);
s = await state();
check("lifting the thumb stops and recentres", Math.abs(s.stick.x) + Math.abs(s.stick.y) === 0 && s.stickId === -1, { stick: s.stick, stickId: s.stickId });
// strafe left
s0 = await state();
await drag(2, sp, { x: sp.x - 45, y: sp.y }, 8);
await sleep(1000);
s1 = await state();
await touch("touchEnd", []);
check("joystick left moves sideways", Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.5 && s1.stick.x < -0.5, { stick: s1.stick, moved: +Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2) });
await sleep(300);

// ---------------------------------------------------------------- look alone (right side)
const lp = { x: W * 0.72, y: H * 0.4 };
s0 = await state();
await drag(3, lp, { x: lp.x + 90, y: lp.y + 40 }, 12);
s1 = await state();
await touch("touchEnd", []);
check("drag on the right turns the camera", Math.abs(s1.yaw - s0.yaw) > 0.15, { dYaw: +(s1.yaw - s0.yaw).toFixed(3), dPitch: +(s1.pitch - s0.pitch).toFixed(3), dbg: s1.dbg });
check("vertical drag tilts the camera", Math.abs(s1.pitch - s0.pitch) > 0.04, { dPitch: +(s1.pitch - s0.pitch).toFixed(3) });
await sleep(200);

// ---------------------------------------------------------------- both thumbs at once
s0 = await state();
const st = await drag(4, sp, { x: sp.x, y: sp.y - 45 }, 6);
await drag(5, lp, { x: lp.x + 100, y: lp.y }, 14, [st]);
await sleep(600);
s1 = await state();
await shot("03_both_thumbs");
await touch("touchEnd", []);
check("walk and look together", Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.5 && Math.abs(s1.yaw - s0.yaw) > 0.15, { walked: +Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2), dYaw: +(s1.yaw - s0.yaw).toFixed(3) });
await sleep(300);

// ---------------------------------------------------------------- release one of two fingers
const a = await drag(6, sp, { x: sp.x, y: sp.y - 45 }, 4);
await touch("touchStart", [a, { x: lp.x, y: lp.y, id: 7 }]);
await sleep(50);
const looksBefore = (await state()).looks;
await touch("touchEnd", [{ x: lp.x, y: lp.y, id: 7 }]); // protocol: touchEnd lists the fingers that lift
await sleep(300);
s = await state();
check("lifting the look finger keeps the joystick", looksBefore === 1 && s.stick.y > 0.5 && s.looks === 0, { looksBefore, stick: s.stick, looks: s.looks });
await touch("touchEnd", []);
await sleep(200);

{
  const a2 = await drag(16, sp, { x: sp.x, y: sp.y - 45 }, 4);
  const l2 = { x: lp.x, y: lp.y, id: 17 };
  await touch("touchStart", [a2, l2]);
  await touch("touchEnd", [a2]); // thumb lifts, look finger stays
  const y0 = (await state()).yaw;
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", [{ ...l2, x: l2.x + 8 * i }]);
    await sleep(35);
  }
  s = await state();
  await touch("touchEnd", []);
  check("lifting the thumb keeps the look finger turning", s.stick.y === 0 && Math.abs(s.yaw - y0) > 0.15, { stick: s.stick, dYaw: +(s.yaw - y0).toFixed(3) });
  await sleep(200);
}

// ---------------------------------------------------------------- pinch zoom
await ev(`window.game.cam.distance=5`);
s0 = await state();
let p1 = { x: W * 0.55, y: H * 0.35, id: 8 }, p2 = { x: W * 0.75, y: H * 0.35, id: 9 };
await touch("touchStart", [p1]);
await touch("touchStart", [p1, p2]);
for (let i = 1; i <= 10; i++) {
  await touch("touchMove", [{ ...p1, x: p1.x - 5 * i }, { ...p2, x: p2.x + 5 * i }]);
  await sleep(35);
}
await touch("touchEnd", []);
await sleep(150);
s1 = await state();
check("pinch apart zooms in", s1.dist < s0.dist - 0.8, { from: s0.dist, to: +s1.dist.toFixed(2) });
s0 = s1;
p1 = { x: W * 0.45, y: H * 0.35, id: 10 };
p2 = { x: W * 0.85, y: H * 0.35, id: 11 };
await touch("touchStart", [p1]);
await touch("touchStart", [p1, p2]);
for (let i = 1; i <= 12; i++) {
  await touch("touchMove", [{ ...p1, x: p1.x + 5 * i }, { ...p2, x: p2.x - 5 * i }]);
  await sleep(35);
}
await touch("touchEnd", []);
await sleep(150);
s1 = await state();
check("pinch together zooms out", s1.dist > s0.dist + 0.8, { from: +s0.dist.toFixed(2), to: +s1.dist.toFixed(2) });

// ---------------------------------------------------------------- buttons
s0 = await state();
const jump = await domCenter(".tc-btn", 1); // ⤒
await touch("touchStart", [{ ...jump, id: 12 }]);
let peak = s0.y;
for (let i = 0; i < 8; i++) {
  await sleep(60);
  peak = Math.max(peak, (await state()).y);
}
await touch("touchEnd", []);
check("jump button jumps", peak > s0.y + 0.2, { button: jump.t, rise: +(peak - s0.y).toFixed(2) });
await sleep(800);
const pause = await ev(`(()=>{const e=[...document.querySelectorAll('.tc-btn')].find(e=>e.textContent==='❚❚');const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
await tap(pause, 13);
await sleep(400);
s = await state();
check("pause button pauses", s.state === "paused", { state: s.state });
check("joystick hidden while paused", (await ev(`getComputedStyle(document.querySelector('.tc-zone')).display`)) === "none", {});
await shot("04_paused");
const resume = await guiButton("Resume");
await tap(resume, 14);
await sleep(500);
s = await state();
check("resume button (canvas menu) works by touch", s.state === "play", { state: s.state, at: resume });

// ---------------------------------------------------------------- stick still works after all that
s0 = await state();
await drag(15, sp, { x: sp.x, y: sp.y - 45 }, 6);
await sleep(1000);
s1 = await state();
await touch("touchEnd", []);
check("joystick still works after pause/resume", Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.5, { walked: +Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2) });
await shot("05_end");

// ---- a decision: E opens the cow's choice; round 1/2 buttons replace E; tapping 2 picks "Shoo her off"
const visBtns = () => ev(`[...document.querySelectorAll('.tc-btn')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.textContent)`);
const btnAt = async (label) => ev(`(()=>{const e=[...document.querySelectorAll('.tc-btn')].find(e=>e.textContent===${JSON.stringify(label)}&&getComputedStyle(e).display!=='none');if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
await ev(`(()=>{const g=window.game;g.flags.cowDone=false;const p=g.mission.cow.position;g.player.teleport(new p.constructor(p.x+1.8,0.2,p.z+1.8));g.cam.yaw=Math.atan2(-1.8,-1.8);})()`);
await sleep(1200);
const eb = await btnAt("E");
let opened = false;
for (let i = 0; i < 4 && eb && !opened; i++) {
  await tap(eb);
  await sleep(500);
  opened = (await ev(`window.game.hud.choiceCount`)) === 2;
}
const shown = await visBtns();
check("decision shows 1 and 2 buttons, hides E", opened && shown.includes("1") && shown.includes("2") && !shown.includes("3") && !shown.includes("E"), { shown });
await shot("06_choice");
const b2 = await btnAt("2");
if (b2) await tap(b2);
await sleep(600);
const after = await ev(`({active:window.game.hud.dialogueActive,cowDone:!!window.game.flags.cowDone,btns:[...document.querySelectorAll('.tc-btn')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.textContent)})`);
check("tapping 2 picks the choice and closes it", !!b2 && !after.active && after.cowDone && !after.btns.includes("1"), after);

// ---- the chabutro: tap E and the pigeons come down to the grain
await ev(`(()=>{const g=window.game;g.money=Math.max(g.money,20);g.player.teleport(new g.player.position.constructor(-6.4,0.2,-31.4));g.cam.yaw=Math.atan2(-1.6,-1.6);})()`);
await sleep(1200);
const fe = await btnAt("E");
const m0 = await ev(`window.game.money`);
if (fe) await tap(fe);
await sleep(10000); // near ones hop over at once; the rest fly in from the mandir forecourt
const fs = await ev(`(()=>{const b=window.game.animals.birds,at=b.feedAt;return {feeding:b.feeding,spent:${m0}-window.game.money,called:b.birds.filter(x=>x.fed).length,eating:at?b.birds.filter(x=>x.fed&&x.state==='ground'&&Math.hypot(x.p.x-at.x,x.p.z-at.z)<1.3).length:0}})()`);
check("tap E at the chabutro: pigeons come to the grain", fs.feeding && fs.spent === 5 && fs.eating >= 3, fs);
await shot("07_chabutro");

const errs = await ev(`(window.__errs||[]).length`);
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${W}x${H}: ${results.length - failed.length}/${results.length} passed${failed.length ? "  FAILED: " + failed.map((f) => f.name).join("; ") : ""}`);
ws.close();
process.exit(0);
