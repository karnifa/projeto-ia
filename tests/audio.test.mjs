import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { AudioService } from "../app/server/services/audio/audio.ts";

async function until(predicate, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for process state");
    await new Promise(resolve => setTimeout(resolve, 40));
  }
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

const fixture = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test("audio: framing, single instance, disable, restart and shutdown", async t => {
  const audio = new AudioService(true, { python: process.execPath, args: [fixture("audio-worker.mjs")] });
  t.after(() => audio.shutdown());
  audio.start();
  await until(() => audio.status().state === "ready");
  const first = audio.status().pid;
  audio.start();
  assert.equal(audio.status().pid, first);
  await audio.setEnabled(false);
  assert.equal(alive(first), false);
  assert.equal(audio.status().state, "disabled");
  await audio.setEnabled(true);
  await until(() => audio.status().state === "ready");
  const second = audio.status().pid;
  assert.notEqual(second, first);
  await Promise.all([audio.shutdown(), audio.shutdown()]);
  assert.equal(alive(second), false);
  audio.start();
  assert.equal(audio.status().pid, null);
});

test("audio: missing Python becomes a recoverable error", async () => {
  const audio = new AudioService(true, { python: "visium-python-does-not-exist.exe", args: [] });
  audio.start();
  await until(() => audio.status().state === "error" && audio.status().pid === null);
  assert.match(audio.status().lastError, /Não foi possível iniciar/);
  await audio.shutdown();
});

test("audio: unresponsive worker is terminated after the grace period", { timeout: 10000 }, async t => {
  const audio = new AudioService(true, { python: process.execPath, args: [fixture("audio-worker.mjs"), "--ignore-stop"] });
  t.after(() => audio.shutdown());
  audio.start();
  await until(() => audio.status().state === "ready");
  const pid = audio.status().pid;
  await audio.shutdown();
  assert.equal(alive(pid), false);
});

for (const mode of ["normal", "forced"]) {
  test(`Windows job: ${mode} parent exit cleans children and grandchildren`, { skip: process.platform !== "win32", timeout: 20000 }, async t => {
    const independent = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore", windowsHide: true });
    t.after(() => independent.kill());
    const parent = spawn(process.execPath, [fixture("guard-tree.mjs")], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    t.after(() => parent.kill());
    let output = "";
    let errors = "";
    parent.stdout.on("data", data => { output += data; });
    parent.stderr.on("data", data => { errors += data; });
    await until(() => output.includes("\n") || parent.exitCode !== null);
    assert.ok(output.includes("\n"), errors);
    const { child, grandchild } = JSON.parse(output.trim());
    t.after(() => { for (const pid of [child, grandchild]) if (alive(pid)) process.kill(pid); });
    assert.ok(alive(child) && alive(grandchild));
    const closed = once(parent, "close");
    if (mode === "normal") parent.stdin.end("exit\n");
    else parent.kill();
    await closed;
    await until(() => !alive(child) && !alive(grandchild));
    assert.ok(alive(independent.pid), "Unrelated process must survive");
  });
}
