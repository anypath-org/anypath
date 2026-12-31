// Icons for the tray menu (openspec/changes/tray-plugin-menu). The shell takes
// the opacity of each pixel and colors the icon to suit the system.
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Entry } from "./modules";
import { target } from "./target";

// Windows shows menu icons at 16 pixels, macOS at 18 points.
const side = target.platform === "windows" ? 16 : 36;
const drawn = new Map<Entry["icon"], Promise<number[]>>();

async function draw(icon: Entry["icon"]) {
  await undefined; // flushSync does not work while React renders
  const box = document.createElement("div");
  const root = createRoot(box);
  flushSync(() =>
    root.render(createElement(icon, { size: side, color: "#000" })),
  );
  const svg = box.innerHTML;
  root.unmount();
  const image = new Image();
  await new Promise((done, failed) => {
    image.onload = done;
    image.onerror = failed;
    image.src = "data:image/svg+xml," + encodeURIComponent(svg);
  });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const c = canvas.getContext("2d")!;
  c.drawImage(image, 0, 0, side, side);
  const { data } = c.getImageData(0, 0, side, side);
  return Array.from({ length: side * side }, (_, i) => data[i * 4 + 3]);
}

// Without an icon the menu still shows the name.
export function trayIcon(icon: Entry["icon"]) {
  let made = drawn.get(icon);
  if (!made) drawn.set(icon, (made = draw(icon).catch(() => [])));
  return made;
}
