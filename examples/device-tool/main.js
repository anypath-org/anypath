// 打包时本文件内联进 index.html。宿主代为访问设备，插件只拿到结果。
const status = document.getElementById("status");
const list = document.getElementById("list");

anypath.ready.then(async (info) => {
  if (!info.mesh) {
    status.textContent = "此空间未启用设备组网";
    return;
  }
  const devices = (await anypath.devices()).filter((d) =>
    d.services.includes("files"),
  );
  status.textContent = devices.length ? "" : "还没有设备提供文件服务";
  for (const d of devices) {
    const li = document.createElement("li");
    li.textContent = d.name + (d.online ? "" : "（离线）");
    list.append(li);
    if (!d.online) continue;
    const r = await anypath.call(d.id, "files", "v1/");
    const shares = JSON.parse(new TextDecoder().decode(r.body));
    const small = document.createElement("small");
    small.textContent =
      " · " + shares.map((s) => s.name + (s.mode === "rw" ? "（读写）" : "")).join("、");
    li.append(small);
  }
});
