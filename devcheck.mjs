// 开发服务器冒烟检查：dev 模式下 StrictMode 会二次挂载，确认画布/五 tab 正常
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const URL = "http://127.0.0.1:5173/?demo=1";
const PORT = 9361;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  ["--headless=new", `--remote-debugging-port=${PORT}`, "--user-data-dir=D:\\_shots\\cdp-dev",
   "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,900", "about:blank"],
  { stdio: "ignore" }
);

let tabs = [];
for (let i = 0; i < 40; i++) {
  try {
    tabs = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    if (tabs.length) break;
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map();
const errs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  } else if (m.method === "Runtime.exceptionThrown") {
    errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 200) || "exception");
  } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
    errs.push(m.params.args.map((a) => a.value || a.description || "").join(" ").slice(0, 200));
  }
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const n = ++id;
    pend.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });
await sleep(3500);

const info = await evaluate(`(() => {
  const cv = document.querySelector("canvas");
  const r = cv.getBoundingClientRect();
  const c2 = cv.getContext("2d");
  const d = cv.width / r.width;
  let painted = 0, total = 0;
  for (let y = 0; y < r.height; y += 6) for (let x = 0; x < r.width; x += 6) {
    total++;
    if (c2.getImageData(Math.round(x*d), Math.round(y*d), 1, 1).data[3] > 8) painted++;
  }
  const bar = document.querySelector("[data-bar='1']").getBoundingClientRect();
  const nav = document.querySelector("nav").getBoundingClientRect();
  return {
    vp: [innerWidth, innerHeight],
    paintedPct: Math.round(1000*painted/total)/10,
    bar: [Math.round(bar.top), Math.round(bar.height)],
    nav: [Math.round(nav.top), Math.round(nav.height)],
    tabs: [...document.querySelectorAll("nav button")].map(b=>b.textContent.trim()),
    text: document.body.innerText.replace(/\\s+/g," ").slice(0,150),
  };
})()`);

const s = await send("Page.captureScreenshot", { format: "png" });
writeFileSync("D:\\_shots\\dev-check.png", Buffer.from(s.result.data, "base64"));
ws.close();
chrome.kill();
console.log(JSON.stringify({ info, errors: errs }, null, 1));
process.exit(0);
