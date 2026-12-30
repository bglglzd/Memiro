// Published release files on a fresh GitHub-hosted runner: install, start the real
// app, choose the engine in Settings, transcribe the Russian fixture; on Windows
// also with the app cut off from the network.
// Usage: node scripts/release-acceptance.mjs <installer> <version> <engines>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

assert.equal(process.env.GITHUB_ACTIONS, "true", "Use a disposable CI runner only");
assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const [installerArg, version, enginesArg] = process.argv.slice(2);
const installer = path.resolve(installerArg);
const engines = enginesArg.split(",");
const ENGINES = {
  tinyasr: { id: "tinyasr-en-ru-uk", title: "TinyASR" },
  parakeet: { id: "parakeet-tdt-0.6b-v3", title: "Parakeet" },
};
const windows = process.platform === "win32";
const mac = process.platform === "darwin";
assert.ok(windows || mac);
const appData = windows
  ? path.join(process.env.APPDATA, "com.3uxo.app")
  : path.join(os.homedir(), "Library/Application Support/com.3uxo.app");
assert.ok(!existsSync(appData), "Refuse to open a pre-existing Memiro profile");
const work = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP, "memiro-release-")));
const output = path.resolve("release-acceptance-results");
mkdirSync(output, { recursive: true });
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const report = { installer: path.basename(installer), installer_sha256: sha256(installer), version, platform: process.platform, arch: process.arch, os: os.release(), checks: [] };
const check = (name, evidence) => { report.checks.push({ name, evidence }); console.log(`ok ${name}`, JSON.stringify(evidence)); };
const powershell = (command) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8" });

const fixture = path.join(work, "synthetic-ru.wav");
copyFileSync("tests/fixtures/synthetic-ru.wav", fixture);
assert.equal(sha256(fixture), JSON.parse(readFileSync("tests/fixtures/synthetic-ru.json", "utf8")).sha256);
const EXPECTED = ["запись", "проверяем", "импорт", "распознавание", "сохранение", "текста"];

let executable, resources;
if (windows) {
  const target = path.join(work, "installed");
  if (installer.endsWith(".msi")) {
    execFileSync("msiexec.exe", ["/i", installer, "/qn", "/norestart", `INSTALLDIR=${target}`], { stdio: "inherit" });
  } else {
    execFileSync(installer, ["/S", `/D=${target}`], { stdio: "inherit" });
  }
  executable = path.join(target, "Memiro.exe");
  resources = target;
} else {
  const mount = path.join(work, "dmg");
  execFileSync("hdiutil", ["attach", installer, "-nobrowse", "-readonly", "-mountpoint", mount], { stdio: "inherit" });
  const app = path.join("/Applications", "Memiro AI.app");
  assert.ok(!existsSync(app));
  cpSync(path.join(mount, "Memiro AI.app"), app, { recursive: true, verbatimSymlinks: true });
  execFileSync("hdiutil", ["detach", mount, "-force"], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
  executable = path.join(app, "Contents/MacOS/Memiro");
  resources = path.join(app, "Contents/Resources");
  const plist = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", path.join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  assert.equal(plist, version);
  check("architecture and signature", {
    archs: execFileSync("lipo", ["-archs", executable], { encoding: "utf8" }).trim(),
    signature: execFileSync("sh", ["-c", 'codesign -dvv "$0" 2>&1 | grep -E "flags|Signature|Authority"', app], { encoding: "utf8" }).trim(),
  });
}
assert.ok(existsSync(executable), "The installer must install the app");
check("installed from the release file", { executable_sha256: sha256(executable) });
if (engines.includes("tinyasr")) {
  const notices = readFileSync(path.join(resources, "THIRD_PARTY_NOTICES.txt"), "utf8");
  for (const part of ["Apache License", "dkaraush", "Silero", "c2e03f26442ab2e4b9e14c3919a85eede2f86d84", "0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239"]) {
    assert.ok(notices.includes(part), `THIRD_PARTY_NOTICES.txt: ${part}`);
  }
  check("license texts installed with the app", { bytes: notices.length });
}

let app, evaluate, log = "";
const PORT = 9333;
const start = (command, args, env) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (bytes) => { log = (log + bytes).slice(-65536); });
  return child;
};
async function until(what, seconds, probe) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try { const value = await probe(); if (value) return value; } catch (error) { last = error; }
    await delay(500);
  }
  throw new Error(`Timed out: ${what}${last ? ` (${last.message})` : ""}`);
}

async function startWindows() {
  // Machine policy: WebView2 ignores the environment variable in elevated apps.
  powershell(`$k='HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'; New-Item -Path $k -Force | Out-Null; Set-ItemProperty -Path $k -Name 'Memiro.exe' -Value '--remote-debugging-port=${PORT} --remote-debugging-address=127.0.0.1'`);
  app = start(executable, [], { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} --remote-debugging-address=127.0.0.1` });
  const target = await until("WebView2 debugging port", 90, async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    return list.find((item) => item.type === "page" && /tauri|localhost/.test(item.url));
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error("CDP socket")); });
  const waiting = new Map();
  let next = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  evaluate = async (body) => {
    const id = ++next;
    const reply = new Promise((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true } }));
    const { result, error } = await Promise.race([reply, delay(180000).then(() => { throw new Error("CDP reply timeout"); })]);
    if (error) throw new Error(error.message);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.exception?.value ?? result.exceptionDetails.text);
    return result.result.value;
  };
}

async function startMac() {
  const dir = path.join(work, "probe");
  mkdirSync(dir);
  const dylib = path.join(work, "probe.dylib");
  execFileSync("clang", ["-dynamiclib", "-fobjc-arc", "-framework", "Cocoa", "-framework", "WebKit", "-o", dylib, "scripts/release-probe-macos.m"], { stdio: "inherit" });
  execFileSync("codesign", ["-s", "-", "-f", dylib], { stdio: "inherit" });
  const raw = async (body, seconds) => {
    const out = path.join(dir, "out.json");
    rmSync(out, { force: true });
    writeFileSync(path.join(dir, "cmd.tmp"), body);
    renameSync(path.join(dir, "cmd.tmp"), path.join(dir, "cmd.js"));
    const reply = await until("reply from the app page", seconds, () => existsSync(out) && JSON.parse(readFileSync(out, "utf8")));
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  };
  const sip = execFileSync("csrutil", ["status"], { encoding: "utf8" }).trim();
  app = start(executable, [], { DYLD_INSERT_LIBRARIES: dylib, MEMIRO_PROBE_DIR: dir });
  let how = "DYLD_INSERT_LIBRARIES";
  try {
    await raw("return 'ready'", 30);
  } catch {
    how = "lldb";
    execFileSync("sudo", ["lldb", "--batch", "-p", String(app.pid), "-o", `expr (void*)dlopen("${dylib}", 2)`, "-o", "detach"], { stdio: "inherit", timeout: 180000 });
    await raw("return 'ready'", 60);
  }
  check("released binary under test, page reached through", { how, sip });
  evaluate = (body) => raw(body, 180);
}

// Shared page helpers; only visible elements are clicked, by their label.
const HELPERS = `
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
  const label = (el) => (el.getAttribute("aria-label") || el.innerText || "").trim();
  const find = (selector, test, root = document) => [...root.querySelectorAll(selector)].find((el) => el.getClientRects().length && test(label(el)));
  const click = async (selector, test, root) => {
    for (let i = 0; i < 60; i++) {
      const el = find(selector, test, root);
      if (el && !el.disabled) { el.click(); await new Promise((r) => setTimeout(r, 400)); return; }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("No element: " + test + " | " + document.body.innerText.slice(0, 1500));
  };
`;
const page = async (body) => evaluate(`${HELPERS}\n${body}`);
const installedModels = async () => JSON.parse(await page(`return JSON.stringify((await invoke("models_status")).filter((m) => m.installed).map((m) => m.id))`));

async function choose(engine) {
  const { id, title } = ENGINES[engine];
  await page(`
    await click("button", (t) => t === "Настройки");
    await click("button", (t) => t === "Распознавание");
    const cell = [...document.querySelectorAll('[role="radiogroup"] .cell')].find((c) => c.innerText.trim().startsWith(${JSON.stringify(title)}));
    if (!cell) throw new Error("No engine in Settings: " + document.body.innerText.slice(0, 1500));
    cell.querySelector("input[type=radio]").click();
    await new Promise((r) => setTimeout(r, 500));
    const button = [...cell.querySelectorAll("button")].find((b) => b.innerText.startsWith("Скачать"));
    if (button) button.click();
    return "ok";`);
  const started = Date.now();
  await until(`${title} download`, 900, async () => (await installedModels()).includes(id));
  const selected = await page(`return document.querySelector('[role="radiogroup"] .cell input[name=whisper-model]:checked')?.closest(".cell").innerText.trim() ?? ""`);
  assert.ok(selected.startsWith(title), `Selected engine: ${selected}`);
  check(`${title} chosen and downloaded in Settings`, { seconds: (Date.now() - started) / 1000, models: await installedModels() });
}

let meeting;
async function transcribe(engine, name) {
  const file = path.join(appData, "meetings", meeting.id, "transcript.json");
  const before = existsSync(file) ? statSync(file).mtimeMs : 0;
  const started = Date.now();
  await page(`
    if (!find("button.m-item", () => true)) await click("button", (t) => t.startsWith("Встречи"));
    await click("button.m-item", () => true);
    const speakers = document.querySelector("select.speaker-count:not(.meeting-lang)");
    if (${!before}) {
      if (speakers) {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(speakers, "1");
        speakers.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await click("button", (t) => t === "Расшифровать");
    } else {
      await click("button", (t) => t === "Действия с этой встречей");
      await click('[role="menuitem"]', (t) => t.startsWith("Расшифровать заново"));
    }
    return "ok";`);
  await until(`${name}: transcript`, 1200, () => existsSync(file) && statSync(file).mtimeMs > before);
  await delay(1500);
  const transcript = JSON.parse(await page(`return JSON.stringify(await invoke("get_transcript", { id: ${JSON.stringify(meeting.id)} }))`));
  const text = transcript.segments.map((segment) => segment.text).join(" ");
  const words = new Set(text.toLocaleLowerCase("ru").match(/\p{L}+/gu));
  assert.ok(EXPECTED.filter((word) => words.has(word)).length >= 5, `${name}: ${text}`);
  const backend = readFileSync(path.join(appData, "3uxo.log"), "utf8").split(/\r?\n/).filter((line) => line.includes("transcribe: model ")).pop() ?? "";
  assert.ok(backend.endsWith(`transcribe: model ${ENGINES[engine].id}`), `Engine in the app log: ${backend}`);
  writeFileSync(path.join(output, `transcript-${name.replace(/[^a-z]+/gi, "-")}.json`), JSON.stringify(transcript, null, 2));
  check(`${name}: Russian recording transcribed`, { text, seconds: (Date.now() - started) / 1000, log: backend.trim() });
}

try {
  if (windows) await startWindows(); else await startMac();
  await until("app page", 60, () => page(`return !!find("button", (t) => t === "Импорт записи") || !!document.querySelector("#root")?.children.length`));
  await page(`localStorage.setItem("3uxo.macsetup.done", "1"); return "ok"`);
  meeting = JSON.parse(await page(`return JSON.stringify(await invoke("import_recording", { path: ${JSON.stringify(fixture)} }))`));
  const running = await page(`return await invoke("plugin:app|version")`);
  assert.equal(running, version);
  check("app started, recording imported", { version: running, duration_secs: meeting.duration_secs });
  await page(`setTimeout(() => location.reload(), 100); return "ok"`);
  await delay(5000);
  for (const engine of engines) {
    await choose(engine);
    await transcribe(engine, `${ENGINES[engine].title} online`);
    if (windows) {
      powershell(`Set-NetFirewallProfile -All -Enabled True -DefaultInboundAction Allow -DefaultOutboundAction Allow; New-NetFirewallRule -DisplayName memiro-offline -Direction Outbound -Action Block -Program '${executable}' | Out-Null`);
      const refused = await page(`return await Promise.race([invoke("download_model", { id: "base" }).then(() => "downloaded", (e) => "failed: " + e), new Promise((r) => setTimeout(() => r("no connection for 60 s"), 60000))])`);
      assert.notEqual(refused, "downloaded", "The app must be offline");
      assert.ok(!(await installedModels()).includes("base"));
      check("app cut off from the network", { download_attempt: refused });
      await transcribe(engine, `${ENGINES[engine].title} offline`);
      powershell("Remove-NetFirewallRule -DisplayName memiro-offline");
    }
  }
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error = String(error.stack ?? error);
  if (evaluate) report.page = await evaluate("return document.body.innerText.slice(0, 4000)").catch(String);
  console.error(report.error, "\n", report.page ?? "", "\n", log);
  process.exitCode = 1;
} finally {
  if (existsSync(path.join(appData, "3uxo.log"))) copyFileSync(path.join(appData, "3uxo.log"), path.join(output, "app.log"));
  report.exit_code = app?.exitCode ?? null;
  if (existsSync(appData)) report.app_data = readdirSync(appData);
  writeFileSync(path.join(output, "result.json"), JSON.stringify(report, null, 2));
  if (app?.pid && app.exitCode === null) {
    if (windows) { try { execFileSync("taskkill.exe", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* disposable runner */ } }
    else app.kill("SIGKILL");
  }
}
process.exit(process.exitCode ?? 0);
