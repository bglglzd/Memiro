// Published release: every updater link opens, versions agree, signatures match
// the public key built into the app. Usage: node scripts/check-release-files.mjs vX.Y.Z
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

const tag = process.argv[2];
assert.match(tag ?? "", /^v\d+\.\d+\.\d+$/);
const version = tag.slice(1);
const base = `https://github.com/bglglzd/Memiro/releases/download/${tag}/`;
const get = async (url) => {
  const response = await fetch(url);
  assert.equal(response.status, 200, `${response.status} ${url}`);
  return Buffer.from(await response.arrayBuffer());
};

// minisign: base64 text file → second line is "alg(2) keyid(8) data".
const lines = (base64) => Buffer.from(base64, "base64").toString("utf8").split("\n");
const { pubkey } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins.updater;
const pub = Buffer.from(lines(pubkey)[1], "base64");
const key = createPublicKey({
  key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pub.subarray(10)]),
  format: "der", type: "spki",
});
function checkSignature(bytes, signature, name) {
  const [, main, trusted, global] = lines(signature);
  const sig = Buffer.from(main, "base64");
  assert.deepEqual(sig.subarray(2, 10), pub.subarray(2, 10), `${name}: another key`);
  const prehashed = sig.subarray(0, 2).toString() === "ED";
  const message = prehashed ? createHash("blake2b512").update(bytes).digest() : bytes;
  assert.ok(verify(null, message, key, sig.subarray(10)), `${name}: bad signature`);
  const comment = trusted.replace(/^trusted comment: /, "").replace(/\r$/, "");
  assert.ok(verify(null, Buffer.concat([sig.subarray(10), Buffer.from(comment)]), key, Buffer.from(global, "base64")), `${name}: bad trusted comment`);
  return comment;
}

const latest = JSON.parse((await get(`${base}latest.json`)).toString("utf8"));
assert.equal(latest.version, version);
assert.ok(latest.notes?.trim(), "Release notes are shown in the update dialog");
const seen = new Map();
for (const platform of ["windows-x86_64", "darwin-aarch64", "darwin-x86_64"]) assert.ok(latest.platforms[platform], platform);
for (const [platform, { url, signature }] of Object.entries(latest.platforms)) {
  assert.ok(url.startsWith(base), url);
  if (!seen.has(url)) seen.set(url, await get(url));
  const bytes = seen.get(url);
  const comment = checkSignature(bytes, signature, platform);
  const attached = (await get(`${url}.sig`)).toString("utf8").trim();
  assert.equal(attached, signature.trim(), `${platform}: .sig differs from latest.json`);
  console.log(`ok ${platform} ${url.split("/").pop()} ${bytes.length} sha256=${createHash("sha256").update(bytes).digest("hex")} [${comment}]`);
}
for (const name of [
  `Memiro.AI_${version}_aarch64.dmg`, `Memiro.AI_${version}_x64.dmg`,
  `Memiro.AI_${version}_x64-setup.exe`, `Memiro.AI_${version}_x64_en-US.msi`,
  `Memiro.AI_${version}_amd64.deb`,
]) {
  const bytes = seen.get(base + name) ?? (await get(base + name));
  console.log(`ok ${name} ${bytes.length} sha256=${createHash("sha256").update(bytes).digest("hex")}`);
}
const current = JSON.parse((await get("https://github.com/bglglzd/Memiro/releases/latest/download/latest.json")).toString("utf8"));
console.log(`latest release for the updater: ${current.version}`);
