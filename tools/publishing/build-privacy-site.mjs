import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.resolve(root, process.argv[2] ?? "output/privacy-site");
const source = path.join(root, "game/playable-v0.1");
const info = JSON.parse(await readFile(path.join(source, "data/release.json"), "utf8"));
if (!info.privacyReady || !info.developerName || !info.version
    || !/^\d{4}-\d{2}-\d{2}$/.test(info.privacyUpdatedAt)
    || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(info.supportEmail)) {
  throw new Error("Public privacy contact and release information must be complete.");
}
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);
let html = await readFile(path.join(source, "privacy.html"), "utf8");
for (const id of ["policyVersion", "developerName", "supportEmail"]) {
  if (!html.includes(`id="${id}"`)) throw new Error(`Privacy template is missing ${id}.`);
}
// The public policy must work without JavaScript, app assets, or authentication.
html = html.replace(/\s*<script\b[^>]*>[\s\S]*?<\/script>/g, "")
  .replace(/\s*<aside id="policyDraft"[^>]*>[\s\S]*?<\/aside>/, "")
  .replace(/(<small id="policyVersion">)[^<]*(<\/small>)/,
    `$1${escape(info.version)} · 更新于${escape(info.privacyUpdatedAt)}$2`)
  .replace(/(<span id="developerName">)[^<]*(<\/span>)/,
    `$1${escape(info.developerName)}$2`)
  .replace(/<a id="supportEmail"[^>]*>[^<]*<\/a>/,
    `<a id="supportEmail" href="mailto:${escape(info.supportEmail)}">${escape(info.supportEmail)}</a>`)
  .replace("font:15px/1.85", "font:16px/1.85")
  .replace("</head>", '  <link rel="icon" href="data:," />\n</head>');
if (/<script\b|\b(?:src|href)=["']\.\//.test(html)) {
  throw new Error("The public policy must have no scripts or app-relative dependencies.");
}
const redirect = target => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=${target}"><link rel="icon" href="data:,"><title>丝路食肆隐私政策</title></head>
<body><p><a href="${target}">查看《丝路食肆》隐私政策</a></p></body></html>\n`;
await mkdir(path.join(output, "privacy"), { recursive: true });
await writeFile(path.join(output, "privacy/index.html"), html);
await writeFile(path.join(output, "index.html"), redirect("./privacy/"));
await writeFile(path.join(output, "privacy.html"), redirect("./privacy/"));
await writeFile(path.join(output, ".nojekyll"), "");
console.log(JSON.stringify({ output, version: info.version, files: [".nojekyll", "index.html", "privacy.html", "privacy/index.html"] }, null, 2));
