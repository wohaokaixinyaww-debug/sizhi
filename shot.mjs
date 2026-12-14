// 截图 + 布局/绘制检查：桌面 1440x900、手机 390x844，并额外验证手绘缝线
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const APP = "file:///D:/_shots/app.html";
const OUT = "D:\\_shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(cfg, port) {
  const profile = `D:\\_shots\\p${port}-${Date.now()}`;
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      `--window-size=${cfg.w},${cfg.h}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      APP + cfg.q,
    ],
    { stdio: "ignore" }
  );
  let page = null;
  for (let i = 0; i < 60 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    } catch {
      /* not up */
    }
    if (!page) await sleep(250);
  }
  if (!page) throw new Error("no devtools target " + cfg.name);

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  await new Promise((res) => ws.addEventListener("open", res));
  const send = (method, params = {}) =>
    new Promise((res) => {
      const my = ++id;
      pending.set(my, res);
      ws.send(JSON.stringify({ id: my, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  // 窗口尺寸在 headless 下不等于视口，用 device metrics 精确锁定 390/1440
  await send("Emulation.setDeviceMetricsOverride", {
    width: cfg.w,
    height: cfg.h,
    deviceScaleFactor: cfg.dpr || 1,
    mobile: !!cfg.mobile,
  });
  await send("Page.navigate", { url: APP + cfg.q });
  await sleep(2600);

  const metrics = await evaluate(`(() => {
    const r = (el) => el ? el.getBoundingClientRect() : null;
    const hdr = r(document.querySelector("header"));
    const cv = document.querySelector("canvas");
    const cvr = r(cv);
    const bar = r(document.querySelector("[data-bar='1']"));
    const nav = r(document.querySelector("nav"));
    const tabs = [...document.querySelectorAll("nav button")].map(b => b.textContent.trim());
    const c2 = cv.getContext("2d");
    const d = cv.width / cvr.width;
    const px = (x, y) => [...c2.getImageData(Math.round(x*d), Math.round(y*d), 1, 1).data];
    let painted = 0, red = 0, total = 0;
    for (let y = 0; y < cvr.height; y += 4) for (let x = 0; x < cvr.width; x += 4) {
      total++;
      const p = px(x, y);
      if (p[3] > 8) painted++;
      if (p[0] > 130 && p[1] < 95 && p[2] < 95) red++;
    }
    return {
      vp: [innerWidth, innerHeight],
      header: [Math.round(hdr.height), Math.round(hdr.bottom)],
      canvas: [Math.round(cvr.width), Math.round(cvr.height), Math.round(cvr.top), Math.round(cvr.bottom)],
      bar: bar ? [Math.round(bar.top), Math.round(bar.bottom), Math.round(bar.height)] : null,
      nav: [Math.round(nav.top), Math.round(nav.bottom), Math.round(nav.height)],
      tabs,
      paintedPct: Math.round(1000 * painted / total) / 10,
      redPct: Math.round(1000 * red / total) / 10,
      barOverlapsCanvas: bar ? bar.top < cvr.bottom - 0.5 : null,
      barMeetsCanvas: bar ? Math.abs(bar.top - cvr.bottom) < 1.5 : null,
      navMeetsBar: bar ? Math.abs(nav.top - bar.bottom) < 1.5 : null,
      barHScroll: (() => { const el = document.querySelector("[data-bar='1']"); return el ? [el.clientWidth, el.scrollWidth] : null; })(),
      bodyText: document.body.innerText.replace(/\\s+/g, " ").slice(0, 180),
    };
  })()`);

  const shot = async (name) => {
    const s = await send("Page.captureScreenshot", { format: "png" });
    if (!s.result?.data) return false;
    writeFileSync(`${OUT}\\${name}.png`, Buffer.from(s.result.data, "base64"));
    return true;
  };
  await sleep(400);
  const ok = await shot(cfg.out);

  // 桌面额外：切到「缝」tab，用鼠标画一条波浪线，验证手绘缝线真的落层
  let draw = null;
  if (cfg.draw) {
    await evaluate(`(() => { const b=[...document.querySelectorAll("nav button")].find(x=>x.textContent.includes("缝")); b && b.click(); return !!b; })()`);
    await sleep(500);
    const box = await evaluate(`(() => { const r=document.querySelector("canvas").getBoundingClientRect(); return [r.left,r.top,r.width,r.height]; })()`);
    const [bx, by, bw, bh] = box;
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      pts.push([bx + bw * (0.22 + 0.56 * t), by + bh * (0.55 + Math.sin(t * Math.PI * 2.2) * 0.12)]);
    }
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: pts[0][0], y: pts[0][1], button: "left", buttons: 1, clickCount: 1 });
    for (const [x, y] of pts.slice(1)) {
      await sleep(16);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
    }
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pts[pts.length - 1][0], y: pts[pts.length - 1][1], button: "left", buttons: 0, clickCount: 1 });
    await sleep(900);
    draw = await evaluate(`(() => {
      const cv = document.querySelector("canvas");
      const r = cv.getBoundingClientRect();
      const c2 = cv.getContext("2d");
      const d = cv.width / r.width;
      let red = 0, total = 0;
      for (let y = 0; y < r.height; y += 4) for (let x = 0; x < r.width; x += 4) {
        total++;
        const p = c2.getImageData(Math.round(x*d), Math.round(y*d), 1, 1).data;
        if (p[0] > 130 && p[1] < 95 && p[2] < 95) red++;
      }
      return { redPct: Math.round(1000*red/total)/10, tabText: document.querySelector("[data-bar='1']").innerText.replace(/\\s+/g," ").slice(0,120) };
    })()`);
    await sleep(300);
    await shot("ui-desktop-stitch");
  }

  // 逐 tab：确认二级条内容、横向滚动、完成按钮可达、不遮挡画布
  let tabShots = null;
  if (cfg.tabs) {
    tabShots = [];
    const names = [
      ["页面", "page"],
      ["素材", "assets"],
      ["撕", "tear"],
      ["折", "fold"],
      ["缝", "stitch"],
    ];
    for (const [label, slug] of names) {
      await evaluate(`(() => { const b=[...document.querySelectorAll("nav button")].find(x=>x.textContent.trim().startsWith(${JSON.stringify(label)})); b && b.click(); return !!b; })()`);
      await sleep(500);
      const bm = await evaluate(`(() => {
        const bar = document.querySelector("[data-bar='1']");
        const r = bar.getBoundingClientRect();
        const cv = document.querySelector("canvas").getBoundingClientRect();
        const done = [...bar.querySelectorAll("button")].find(b=>b.textContent.includes("完成"));
        const dr = done ? done.getBoundingClientRect() : null;
        return {
          barH: Math.round(r.height), barTop: Math.round(r.top), barBottom: Math.round(r.bottom),
          canvasBottom: Math.round(cv.bottom), gap: Math.round(r.top - cv.bottom),
          scroll: [bar.clientWidth, bar.scrollWidth],
          done: dr ? [Math.round(dr.left), Math.round(dr.width)] : null,
          text: bar.innerText.replace(/\\s+/g, " ").trim().slice(0, 140),
        };
      })()`);
      const ok2 = await shot(cfg.out + "-" + slug);
      tabShots.push({ tab: label, shot: ok2, ...bm });
    }
  }

  ws.close();
  chrome.kill();
  return { name: cfg.name, shot: ok, metrics, draw, tabShots };
}

const r1 = await run(
  { name: "desktop", w: 1440, h: 900, dpr: 1, out: "ui-desktop", q: "?demo=1", draw: true },
  9351
);
console.log(JSON.stringify(r1, null, 1));

// 手机：390x844，dpr2（截图脚本里用 emulation 会重置页面，所以直接用窗口尺寸 + dpr2 启动）
const r2 = await run(
  { name: "mobile", w: 390, h: 844, dpr: 2, mobile: true, out: "ui-mobile", q: "?demo=1&tear=1", draw: false },
  9352
);
console.log(JSON.stringify(r2, null, 1));

// 手机逐 tab：看五个二级条的内容、是否溢出、是否遮画布
const r3 = await run(
  { name: "mobile-tabs", w: 390, h: 844, dpr: 2, mobile: true, out: "ui-mtab", q: "?demo=1&tear=1", tabs: true },
  9353
);
console.log(JSON.stringify(r3, null, 1));
process.exit(0);
