// Parse the author bundle without executing plugin code in Node.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { validate } from "../../web/src/platform/sdk.ts";
const [dir, output] = process.argv.slice(2);
if (!dir || !output) throw Error("用法 build.mjs <插件目录> <清单文件>");
const read = (name) => readFileSync(join(dir, name), "utf8");
const m = validate({
  ...JSON.parse(read("manifest.json")),
  html: read("index.html"),
  css: read("style.css"),
  js: read("main.js"),
});
new Script(m.js, { filename: "main.js" });
const raw = JSON.stringify(m);
if (Buffer.byteLength(raw) > 49152) throw Error("清单超过 48 KiB");
writeFileSync(output, raw + "\n", { flag: "wx" });
