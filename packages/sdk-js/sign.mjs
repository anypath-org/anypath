import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  createHash,
} from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
// Every client downloads the whole catalog, so large pages are compressed.
// Clients before 1.0.11-beta.7 do not accept such a package.
const large = 256 * 1024;
function compact(manifest) {
  if (
    !["web", "native"].includes(manifest.view) ||
    !(manifest.html?.length > large)
  )
    return manifest;
  const { html, ...rest } = manifest;
  return { ...rest, htmlGzip: gzipSync(html, { level: 9 }).toString("base64") };
}
export function pack(source, key) {
  const manifest = compact(source);
  const payload = Buffer.from(JSON.stringify(manifest));
  const publisher = createPublicKey(key)
    .export({ format: "der", type: "spki" })
    .toString("base64");
  return {
    publisher,
    payload: payload.toString("base64"),
    signature: sign("sha256", payload, {
      key,
      dsaEncoding: "ieee-p1363",
    }).toString("base64"),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, file, input, out] = process.argv.slice(2);
  if (command === "keygen") {
    const { privateKey } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), {
      mode: 0o600,
      flag: "wx",
    });
  } else if (command === "pack") {
    const { verify, validate } = await import("../../web/src/platform/sdk.ts");
    const bundle = pack(
      validate(JSON.parse(readFileSync(input))),
      createPrivateKey(readFileSync(file)),
    );
    await verify(bundle);
    writeFileSync(out, JSON.stringify(bundle) + "\n", { flag: "wx" });
    console.log(
      "SHA-256",
      createHash("sha256")
        .update(Buffer.from(bundle.publisher, "base64"))
        .digest("hex"),
    );
  } else throw Error("keygen <key> | pack <key> <manifest.json> <plugin.json>");
}
