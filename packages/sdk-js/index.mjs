import { readFileSync, writeFileSync } from "node:fs";
import { verify } from "../../web/src/platform/sdk.ts";
const [, , dest, ...files] = process.argv;
if (!dest || files.length < 1 || files.length > 50)
  throw Error("用法 index.mjs registry.json plugin1.json [plugin2.json ...]");
const ids = new Set(),
  items = [];
for (const path of files) {
  const source = JSON.parse(readFileSync(path, "utf8"));
  const { manifest } = await verify(source);
  if (ids.has(manifest.id)) throw Error("重复的插件 ID");
  ids.add(manifest.id);
  items.push(source);
}
const raw = JSON.stringify(items) + "\n";
if (Buffer.byteLength(raw) > 1024 * 1024) throw Error("注册表超过 1 MB");
writeFileSync(dest, raw, { flag: "wx" });
