// English for every Chinese text of the interface, and for the errors the
// space, the device program and the shell return
// (openspec/changes/english-interface).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseSync } from "vite";
import { en } from "./src/en.ts";
import { translate } from "./src/i18n.ts";

const chinese = /[\u4e00-\u9fff]/;
const root = new URL("../", import.meta.url);
const files = (...paths) =>
  execFileSync("git", ["ls-files", "-co", "--exclude-standard", ...paths], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
const read = (f) => readFileSync(new URL(f, root), "utf8");
const used = new Set(),
  problems = [];
const need = (text, where) => {
  if (en[text] === undefined) problems.push(`${where}: ${text}`);
  used.add(text);
};

// Texts that stay Chinese in the code: names of pages, tabs and states that
// are translated where they are drawn, and the name of the language itself.
const names = new Set(["简体中文"]);
for (const f of files("web/src/**.ts", "web/src/**.tsx", "web/src/*.ts*")) {
  // bundle.ts is a tool for plugin authors, not part of the interface.
  if (/en\.ts$|bridge\.ts$|bundle\.ts$/.test(f)) continue;
  const { program } = parseSync(f, read(f));
  (function walk(node, inT) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, inT));
    if (
      node.type === "CallExpression" &&
      ["t", "original"].includes(node.callee.name)
    ) {
      const [first, ...rest] = node.arguments;
      // t(a ? "x" : "y") names both.
      const literals = (n) =>
        n.type === "Literal"
          ? [n.value]
          : n.type === "ConditionalExpression"
            ? [...literals(n.consequent), ...literals(n.alternate)]
            : [];
      for (const text of literals(first)) need(text, f);
      if (first.type !== "Literal") walk(first, true);
      return rest.forEach((n) => walk(n, false));
    }
    if (node.type === "Literal" && typeof node.value === "string") {
      if (chinese.test(node.value) && !names.has(node.value) && !inT) {
        const text =
          en[node.value] === undefined && en[node.value + "{0}"] !== undefined
            ? node.value + "{0}"
            : node.value;
        need(text, f);
      }
      return;
    }
    if (node.type === "TemplateLiteral" || node.type === "JSXText") {
      const raw =
        node.type === "JSXText"
          ? node.value
          : node.quasis.map((q) => q.value.raw).join("");
      if (chinese.test(raw) && !names.has(raw.trim()))
        problems.push(`${f}: not translated: ${raw}`);
    }
    for (const key in node) if (key !== "parent") walk(node[key], inT);
  })(program, false);
}
need("脚本错误", "bridge.ts");

// Go, Rust and Kotlin return Chinese sentences; the interface translates
// them when it shows them. Log lines, mail and the command line are not
// shown in the interface.
const quiet =
  /\blog\.|\b[lL]ogf\(|\bPrintln|\bPrintf|warn!|error!|\blanguage\.\w+\(/;
for (const f of files(
  "cmd/server",
  "internal",
  "cmd/agent/host.go",
  "web/src-tauri",
)) {
  if (!/\.(go|rs|kt)$/.test(f) || /_test\.go$|\/gen\/|\/tests?\//.test(f))
    continue;
  if (
    /internal\/language\/|cmd\/server\/(commands|relays|letters)\.go$/.test(f)
  )
    continue;
  const source = read(f)
    .split(/#\[cfg\(test\)\]\s*mod/)[0]
    .replace(/^\s*\/\/.*$/gm, "");
  for (const m of source.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    if (!chinese.test(m[1])) continue;
    const before = source.slice(Math.max(0, m.index - 120), m.index);
    if (
      quiet.test(before.split(/(?<![(,])\n/).at(-1)) ||
      /text\([^()]*$/.test(before)
    )
      continue;
    if (/language\.\w+\([^()]*$/.test(before)) continue;
    // A setting that stops the server at start.
    if (m[1].includes("docs/platform.md")) continue;
    let n = 0;
    const text = m[1].replace(/%[a-z]|\{\w*\}/g, () => `{${n++}}`);
    need(en[text] === undefined && en[text + "{0}"] ? text + "{0}" : text, f);
  }
}
assert.deepEqual(problems, [], "texts without English");
assert.deepEqual(
  Object.keys(en).filter((k) => !used.has(k)),
  [],
  "English that nothing uses",
);
const holes = (s) => [...new Set(s.match(/\{\d\}/g))].sort().join();
for (const [k, v] of Object.entries(en)) {
  assert(v && !chinese.test(v), k);
  for (const form of v.split("|")) assert.equal(holes(form), holes(k), k);
}

// Errors with names and numbers in them, one inside another.
assert.equal(translate("请登录", en), "Please sign in");
assert.equal(
  translate("请求过于频繁，请 30 秒后再试", en),
  "Too many requests. Try again in 30 seconds.",
);
assert.equal(
  translate("无法下载插件程序：插件未运行", en),
  "Could not download the plugin program: The plugin is not running",
);
assert.equal(translate("没有英文的错误", en), "没有英文的错误");
assert.equal(translate("plain (text)", en), "plain (text)");
console.log(`language OK: ${Object.keys(en).length} texts`);
