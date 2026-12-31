// Fake dictation with split JSON to exercise pipe framing without a microphone.
process.stdout.write('{"sta');
setTimeout(() => process.stdout.write('te":"ready","error":null}\n'), 20);
process.stdin.on("data", data => {
  if (data.toString().includes('"stop"') && !process.argv.includes("--ignore-stop")) process.exit(0);
});
setInterval(() => {}, 1000);
