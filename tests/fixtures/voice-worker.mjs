import { createInterface } from "node:readline";
const lines = createInterface({ input: process.stdin });
const ready = new Promise(resolve => setTimeout(() => { console.log(JSON.stringify({ ready: true })); resolve(); }, 100));
let queue = ready;
lines.on("line", line => {
  const r = JSON.parse(line);
  queue = queue.then(async () => {
    console.log("diagnostic, not completion");
    console.log(JSON.stringify({ id: -1, ok: true }));
    await new Promise(resolve => setTimeout(resolve, 40));
    console.log(JSON.stringify({ id: r.id, phase: "speaking" }));
    await new Promise(resolve => setTimeout(resolve, r.text.includes("LONG") ? 10000 : 60));
    console.log(JSON.stringify({ id: r.id, ok: true }));
  });
});
