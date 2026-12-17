// Reading the plugin market over slow and broken connections.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { download } from "./src/platform/registry.ts";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const list = Array.from({ length: 8 }, (_, i) => ({ payload: "插件" + i }));
const bytes = Buffer.from(JSON.stringify(list));
const server = createServer(async (q, r) => {
  const send = async (parts, gap) => {
    const size = Math.ceil(bytes.length / 8);
    for (let i = 0; i < parts; i++) {
      r.write(bytes.subarray(i * size, (i + 1) * size));
      await wait(gap);
    }
  };
  switch (q.url) {
    case "/slow": // longer than the limit in all, never silent for long
      await send(8, 60);
      return r.end();
    case "/stalls":
      return send(3, 0);
    case "/silent":
      return;
    case "/broken":
      await send(3, 10);
      return r.destroy();
    case "/missing":
      return r.writeHead(404).end();
    case "/html":
      return r.end("<!doctype html>");
    case "/huge":
      return r.end(Buffer.alloc(1024 * 1024 + 1, 32));
    case "/many":
      return r.end(JSON.stringify(Array(51).fill({})));
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
// The market is HTTPS only; the test server is not.
const real = globalThis.fetch;
globalThis.fetch = (url, init) =>
  real(
    String(url).replace(
      "https://market.test",
      "http://127.0.0.1:" + server.address().port,
    ),
    init,
  );
const read = (path) => download("https://market.test" + path, 200);
try {
  assert.deepEqual(await read("/slow"), list);
  await assert.rejects(read("/stalls"), { message: "下载插件目录超时" });
  await assert.rejects(read("/silent"), { message: "下载插件目录超时" });
  await assert.rejects(read("/broken"), { message: "无法连接插件市场" });
  await assert.rejects(read("/missing"), { message: "无法读取注册表" });
  await assert.rejects(read("/html"), { message: "注册表内容无效" });
  await assert.rejects(read("/huge"), { message: "注册表超过 1 MB" });
  await assert.rejects(read("/many"), {
    message: "注册表最多支持 50 个插件",
  });
  for (const url of ["http://x.test/", "https://a:b@x.test/", "nothing"])
    await assert.rejects(download(url), {
      message: "请填写 HTTPS 注册表地址",
    });
  console.log("registry: ok");
} finally {
  server.closeAllConnections();
  server.close();
}
