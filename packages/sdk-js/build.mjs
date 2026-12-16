// Parse the author bundle without executing plugin code in Node.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { validate, webLimit } from "../../web/src/platform/sdk.ts";
import { bundle } from "../../web/src/platform/web/bundle.ts";
const [dir, output] = process.argv.slice(2);
if (!dir || !output) throw Error("用法 build.mjs <插件目录> <清单文件>");
const read = (name) => readFileSync(join(dir, name), "utf8");
const manifest = JSON.parse(read("manifest.json"));
let m;
if (manifest.view === "web" || manifest.view === "native") {
  // One self-contained document: local scripts, styles and images inlined.
  const html = bundle(read("index.html"), (name) =>
    readFileSync(join(dir, name)),
  );
  if (html.length > webLimit) throw Error("页面超过 512 KiB");
  m = validate({ ...manifest, html });
} else {
  m = validate({
    ...manifest,
    html: read("index.html"),
    css: read("style.css"),
    js: read("main.js"),
  });
  new Script(m.js, { filename: "main.js" });
}
const raw = JSON.stringify(m);
if (m.view !== "web" && m.view !== "native" && Buffer.byteLength(raw) > 49152)
  throw Error("清单超过 48 KiB");
writeFileSync(output, raw + "\n", { flag: "wx" });
