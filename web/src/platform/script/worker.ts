import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import bridge from "./bridge.js?raw";
import { calculatorBytes, type ScriptManifest } from "../sdk";
import { parseView } from "./view";

export type Input =
  | { type: "init"; manifest: ScriptManifest; data: string; language: string }
  | { type: "action"; action: string; fields: Record<string, string> }
  | { type: "result"; value: string | null };

async function start(m: ScriptManifest, data: string, language: string) {
  const engine = await newQuickJSWASMModuleFromVariant(variant);
  const vm = engine.newContext();
  vm.runtime.setMemoryLimit(12 * 1024 * 1024);
  vm.runtime.setMaxStackSize(256 * 1024);
  let deadline = performance.now() + 500;
  vm.runtime.setInterruptHandler(() => performance.now() > deadline);
  if (m.wasm) {
    const code = calculatorBytes(m.wasm);
    if (!code) throw Error();
    const fn = new WebAssembly.Instance(new WebAssembly.Module(code)).exports
      .run as (a: number, b: number) => number;
    const calc = vm.newFunction("calculate", (a, b) =>
      vm.newNumber(fn(vm.getNumber(a), vm.getNumber(b))),
    );
    vm.setProp(vm.global, "calculate", calc);
    calc.dispose();
  }
  const factory = vm.evalCode(bridge);
  if (factory.error) throw Error();
  const initial = vm.newString(
    JSON.stringify({ html: m.html, data, language }),
  );
  const calculate = vm.getProp(vm.global, "calculate");
  const bootstrap = vm.callFunction(
    factory.value,
    vm.undefined,
    initial,
    calculate,
  );
  initial.dispose();
  calculate.dispose();
  factory.value.dispose();
  if (bootstrap.error) throw Error();
  const dispatch = bootstrap.value;
  const program = vm.evalCode(m.js, "plugin.js", { type: "global" });
  if (program.error) throw Error();
  program.value.dispose();
  return (event: Input) => {
    if (event.type !== "init") deadline = performance.now() + 250;
    const message = vm.newString(
      JSON.stringify(event.type === "init" ? { type: "init" } : event),
    );
    const result = vm.callFunction(dispatch, vm.undefined, message);
    message.dispose();
    if (result.error || vm.typeof(result.value) !== "string") throw Error();
    const raw = vm.getString(result.value);
    result.value.dispose();
    if (raw.length > 98304) throw Error();
    const { html, request, data, notice } = JSON.parse(raw);
    if (data !== undefined && (typeof data !== "string" || data.length > 16384))
      throw Error();
    if (
      request !== undefined &&
      (typeof request?.op !== "string" ||
        typeof request.value !== "string" ||
        request.value.length > 16384)
    )
      throw Error();
    self.postMessage({
      notice: typeof notice === "string" ? notice.slice(0, 256) : "",
      parts: html === undefined ? undefined : parseView(html, m.css ?? ""),
      data,
      request: request && { op: request.op, value: request.value },
    });
  };
}

let run: Awaited<ReturnType<typeof start>>;
self.onmessage = async ({ data }: MessageEvent<Input>) => {
  try {
    if (data.type === "init")
      run = await start(data.manifest, data.data, data.language);
    run(data);
  } catch {
    self.postMessage({ failed: true });
  }
};
