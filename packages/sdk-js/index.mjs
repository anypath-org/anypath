import { readFileSync, writeFileSync } from "node:fs";
import { verify } from "../../web/src/platform/sdk.ts";
const [, , dest, ...files] = process.argv;
if (!dest || files.length < 1 || files.length > 50)
  throw Error("用法 index.mjs registry.json plugin1.json [plugin2.json ...]");
const owners = new Map(),
  ids = new Set(),
  items = [];
for (const path of files) {
  const source = JSON.parse(readFileSync(path, "utf8"));
  const { manifest, fingerprint } = await verify(source);
  const key = manifest.id + "@" + manifest.version;
  if (ids.has(key)) throw Error("插件版本重复");
  if (owners.has(manifest.id) && owners.get(manifest.id) !== fingerprint)
    throw Error("发布者变更");
  owners.set(manifest.id, fingerprint);
  ids.add(key);
  items.push(source);
}
const raw = JSON.stringify(items) + "\n";
if (Buffer.byteLength(raw) > 1024 * 1024) throw Error("注册表超过 1 MB");
writeFileSync(dest, raw, { flag: "wx" });
