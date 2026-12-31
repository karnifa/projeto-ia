import { spawn } from "node:child_process";
import { protectProcessTree } from "../../app/server/services/lifecycle/guard.ts";
await protectProcessTree();
const child = spawn(process.execPath, ["-e", `
  const {spawn} = require('node:child_process');
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {stdio:'ignore', windowsHide:true});
  console.log(JSON.stringify({child:process.pid, grandchild:grandchild.pid}));
  setInterval(()=>{},1000);
`], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
child.stdout.pipe(process.stdout);
process.stdin.on("data", () => process.exit(0));
setInterval(() => {}, 1000);
