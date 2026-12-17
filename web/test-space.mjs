// Test spaces that replace the removed local space
// (openspec/changes/remove-local-space). Browser tests serve the built client
// as a signed-in self-hosted space; native tests resume a saved space.

import { readFileSync } from "node:fs";

// What the test spaces declare: account mode without mail or device network.
export const spaceInfo = {
  application: "anypath",
  accounts: 1,
  name: "演示空间",
  register: false,
  reset: false,
  mesh: false,
};

// Every space checks the official market by default; serve the bundled copy
// so tests never reach the network.
export function officialMarket(page) {
  return page.route("https://plugins.anypath.org/**", (r) =>
    r.fulfill({
      json: JSON.parse(readFileSync("web/src/platform/catalog.json")),
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
}

// Plugin settings of a same-origin browser space.
export const browserSlot = "anypath.v1.remote";
export const nativeOrigin = "https://demo.example.org";
// Plugin settings of the space a native client resumes.
export const nativeSlot = "anypath.v1.space." + nativeOrigin;

// Serves `dist` at `origin` as a signed-in self-hosted space. Other API
// requests are recorded in `api` and fail like an unreachable service.
export async function serveSpace(
  page,
  origin,
  { dist = "web/dist", api } = {},
) {
  await officialMarket(page);
  return page.route(origin + "/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/workspace/info") return r.fulfill({ json: spaceInfo });
    if (path === "/api/session") return r.fulfill({ status: 204 });
    if (path === "/api/events") return r.abort();
    if (path.startsWith("/api/")) {
      api?.push(path);
      return r.abort();
    }
    return r.fulfill({ path: dist + (path === "/" ? "/index.html" : path) });
  });
}

// A native client that resumes a signed-in self-hosted space at start. Add it
// after the page's own `__TAURI_INTERNALS__` script: it wraps that `invoke`
// to answer `open_workspace` and `workspace_request`. Setting
// `window.signedOut = true` makes the space reject the session.
export async function nativeSpace(page) {
  await officialMarket(page);
  await page.route(nativeOrigin + "/workspace/info", (r) =>
    r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: spaceInfo,
    }),
  );
  await page.addInitScript((origin) => {
    // Plugin frames keep the page's own mock.
    if (window !== top) return;
    if (!localStorage.getItem("anypath.spaces.v1"))
      localStorage.setItem(
        "anypath.spaces.v1",
        JSON.stringify({
          spaces: [{ origin, name: "演示空间" }],
          last: origin,
          resume: true,
        }),
      );
    const inner = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      // macOS and Linux hosts fetch the declaration for the page; tests
      // route it like the page's own request.
      if (cmd === "probe_workspace")
        return (await fetch(args.server + "/workspace/info")).text();
      if (cmd !== "open_workspace" && cmd !== "workspace_request")
        return inner(cmd, args);
      // The page's mock still sees the call, but the space answers it.
      await Promise.resolve(inner(cmd, args)).catch(() => {});
      if (cmd === "open_workspace") return "demo";
      if (window.signedOut) return { status: 401, body: "请登录" };
      if (args.path === "session") return { status: 204, body: "" };
      if (args.path === "logout") {
        window.signedOut = true;
        return { status: 200, body: "" };
      }
      return { status: 404, body: "not found" };
    };
  }, nativeOrigin);
}
