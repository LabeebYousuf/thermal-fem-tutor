#!/usr/bin/env node
/*
 * Builds a single self-contained HTML file from index.html by inlining the
 * local stylesheet and scripts. The result can be opened by double-clicking
 * (no server, no install) or hosted on any static web host.
 *
 *   node tools/build-standalone.js [output.html]
 *
 * Default output: dist/index.html
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'dist', 'index.html'));
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const safe = (code, tag) => code.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);

let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="(lib\/[^"]+\.css)">/g, (_, f) => `<style>\n${safe(read(f), 'style')}\n</style>`);
html = html.replace(/<script src="([^":]+\.js)"><\/script>/g, (_, f) => `<script>\n/* ---- ${f} ---- */\n${safe(read(f), 'script')}\n</script>`);
html = html.replace(/<meta name="claude:search"[^>]*>\n?/, '');

if (/(src|href)="(?!https?:)[^"#]+\.(js|css)"/.test(html)) throw new Error('A local file reference was not inlined.');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
