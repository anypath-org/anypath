import { en } from "./en.ts";
import { speak } from "./platform/sdk.ts";

// The interface language. Chinese text in the code is the key; other
// languages look it up. It is settled before any module draws, and changing
// it reloads the page, so constants may be translated where they are written.
export type Language = "zh" | "en";
const setting = "anypath-language";
const saved = (() => {
  try {
    return localStorage.getItem(setting);
  } catch {
    return null; // storage may be unavailable
  }
})();
// Outside a page, in workers and tests, texts stay as written.
const system: Language = (typeof document === "undefined"
  ? "zh"
  : navigator.language
)
  .toLowerCase()
  .startsWith("zh")
  ? "zh"
  : "en";
export const languageChoice: Language | "system" =
  saved === "zh" || saved === "en" ? saved : "system";
export const language: Language =
  languageChoice === "system" ? system : languageChoice;
export const locale = language === "zh" ? "zh-CN" : "en";
if (typeof document !== "undefined") document.documentElement.lang = locale;
// Plugins are named in the interface language.
speak(language === "zh" ? "" : language);

export function chooseLanguage(next: Language | "system") {
  if (next === "system") localStorage.removeItem(setting);
  else localStorage.setItem(setting, next);
  location.reload();
}

type Value = string | number | false | null | undefined;
const fill = (text: string, values: Value[]) =>
  text.replace(/\{\{|\}\}|\{(\d)\}/g, (all, i) =>
    i === undefined ? all[0] : String(values[i] || (values[i] === 0 ? 0 : "")),
  );
// t("还有 {0} 篇", n). An entry may choose by number: "{0} item|{0} items".
export function t(text: string, ...values: Value[]) {
  if (language === "zh") return fill(text, values);
  const found = en[text] ?? text;
  const forms = found.split("|");
  const n = values.find((v) => typeof v === "number");
  return fill(forms.length === 2 && n !== 1 ? forms[1] : forms[0], values);
}

// For errors a plugin may receive. They stay as written, so that plugins can
// tell them apart in any language, and are translated where they are shown.
export const original = (text: string, ...values: Value[]) =>
  fill(text, values);

// Errors come from the space, the device program and plugins as Chinese
// sentences with names and numbers filled in. They are translated here, for
// whoever reads them; one without a translation is shown as it is.
let patterns: [RegExp, string][] | undefined;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function translate(
  message: string,
  list: Record<string, string>,
  depth = 0,
): string {
  if (!/[\u4e00-\u9fff]/.test(message)) return message;
  if (list[message]) return list[message].split("|")[0];
  if (list === en && patterns === undefined) patterns = compile(en);
  for (const [pattern, text] of list === en ? patterns! : compile(list)) {
    const m = message.match(pattern);
    if (m && depth < 3)
      return fill(
        text.split("|")[0],
        m.slice(1).map((v) => translate(v, list, depth + 1)),
      );
  }
  return message;
}
function compile(list: Record<string, string>): [RegExp, string][] {
  return (
    Object.entries(list)
      .filter(([k]) => /\{\d\}/.test(k))
      // More fixed text first, so that a general sentence does not win.
      .sort((a, b) => b[0].length - a[0].length)
      .map(([k, v]) => [
        new RegExp(
          "^" +
            k
              .split(/\{\d\}/)
              .map((s) => escape(s.replace(/\{\{|\}\}/g, (x) => x[0])))
              .join("([\\s\\S]*?)") +
            "$",
        ),
        // Groups are numbered in the order they appear.
        v.replace(/\{(\d)\}/g, (_, i) => {
          const order = [...k.matchAll(/\{(\d)\}/g)].map((x) => x[1]);
          return `{${order.indexOf(i)}}`;
        }),
      ])
  );
}
export const said = (message: string) =>
  language === "zh" ? message : translate(message, en);
// The update notice of the shell runs outside this bundle.
if (typeof window !== "undefined") Object.assign(window, { __said: said });
