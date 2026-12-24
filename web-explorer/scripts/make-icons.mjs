#!/usr/bin/env node
/**
 * Draws app/favicon.ico (16, 32, 48) and app/apple-icon.png (180) from app/icon.svg with Playwright's Chromium.
 * Run it after a change of the icon: node scripts/make-icons.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "app");
const svg = readFileSync(path.join(app, "icon.svg"), "utf8");

const browser = await chromium.launch();
const page = await browser.newPage();

async function draw(size, { isOpaque = false } = {}) {
  await page.setViewportSize({ width: size, height: size });
  // iOS cuts its own corners, so its icon has none.
  const source = isOpaque ? svg.replace('rx="7"', 'rx="0"') : svg;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  return page.screenshot({ omitBackground: !isOpaque });
}

/** An .ico file is a list of images. PNG data is allowed inside. */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.png)]);
}

const small = [];
for (const size of [16, 32, 48]) small.push({ size, png: await draw(size) });
writeFileSync(path.join(app, "favicon.ico"), ico(small));
writeFileSync(path.join(app, "apple-icon.png"), await draw(180, { isOpaque: true }));
await browser.close();
