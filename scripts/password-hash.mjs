import { randomBytes, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";

const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
if (!password || Buffer.byteLength(password) > 1024) {
  throw Error("密码应为 1 到 1024 字节");
}
const salt = randomBytes(16);
const digest = pbkdf2Sync(password, salt, 600000, 32, "sha256");
console.log(salt.toString("hex") + ":" + digest.toString("hex"));
