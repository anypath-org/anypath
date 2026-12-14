// Run in a fresh copy of the review source. Never accept keys or endpoints from plugins.
import { readFileSync, writeFileSync } from "node:fs";
const [hostname, publicFile] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error("需要域名和验签公钥文件");

if (
  !/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname) ||
  hostname.endsWith(".invalid") ||
  hostname.length > 253
)
  throw Error("需要 HTTPS 主机名，不包含端口、协议或路径");
const file = "web/src-tauri/tauri.windows.conf.json";
const settings = JSON.parse(readFileSync(file, "utf8"));
const before = new URL(settings.plugins.updater.endpoints[0]).hostname;
if (!before.endsWith(".invalid")) throw Error("请在全新的脱敏源码包中运行");
const pubkey = readFileSync(publicFile, "utf8").trim();
const decoded = Buffer.from(pubkey, "base64").toString("utf8");
if (
  !/^untrusted comment: [^\n]+\nRW[A-Za-z0-9+/]{54}\s*$/.test(decoded) ||
  decoded.includes("secret")
)
  throw Error("仅接受 Tauri .pub 公钥");
const files = [
  file,
  "scripts/windows-release.test.mjs",
  "scripts/update-release.test.mjs",
  "scripts/publish-updates.sh",
  "deploy/anypath.nginx.conf",
];
const changed = files.map((path) => {
  const old = readFileSync(path, "utf8");
  if (!old.includes(before)) throw Error("发行配置不一致 " + path);
  let value = old.replaceAll(before, hostname);
  if (path === file) {
    const obj = JSON.parse(value);
    obj.plugins.updater.pubkey = pubkey;
    value = JSON.stringify(obj, null, 2) + "\n";
  }
  return [path, value];
});
const app = JSON.parse(readFileSync("web/src-tauri/tauri.conf.json", "utf8"));
if (
  app.identifier !== "org.anypath.app" ||
  !settings.plugins.updater.endpoints[0].endsWith(
    "/updates/windows/latest.json",
  )
)
  throw Error("应用标识或更新路径不符");
for (const [path, value] of changed) writeFileSync(path, value);
console.log("已配置发行目标", hostname);
