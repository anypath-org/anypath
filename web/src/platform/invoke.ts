import { Channel, invoke as call, type InvokeArgs } from "@tauri-apps/api/core";
import { said } from "../i18n";

export { Channel };
// Commands of the native shell. It reports errors in Chinese; they are
// translated on their way to the page (openspec english-interface).
export const invoke = <T>(command: string, args?: InvokeArgs) =>
  call<T>(command, args).catch((e): never => {
    throw typeof e === "string" ? said(e) : e;
  });
