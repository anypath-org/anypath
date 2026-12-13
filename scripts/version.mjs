import { readFileSync, writeFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const { version } = JSON.parse(read("package.json"));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("需要 x.y.z 格式版本号");
const write = process.argv.includes("--write");
function update(p, content) {
  if (write) writeFileSync(p, content);
  else if (read(p) !== content)
    throw Error(p + " 版本不一致，请运行 npm run version:sync");
}
for (const file of [
  "web/package.json",
  "web/src-tauri/tauri.conf.json",
  "package-lock.json",
  "web/package-lock.json",
]) {
  const obj = JSON.parse(read(file));
  if (
    obj.version === version &&
    (!obj.packages || obj.packages[""].version === version)
  )
    continue;
  obj.version = version;
  if (obj.packages) obj.packages[""].version = version;
  update(file, JSON.stringify(obj, null, 2) + "\n");
}
const cargo = "web/src-tauri/Cargo.toml";
update(
  cargo,
  read(cargo).replace(/^version = ".*"$/m, 'version = "' + version + '"'),
);
const lock = "web/src-tauri/Cargo.lock";
update(
  lock,
  read(lock).replace(
    /(name = "app"\nversion = ")[^"]+/,
    (_, prefix) => prefix + version,
  ),
);
console.log("AnyPath v" + version);
