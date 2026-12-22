// Draws the PNG icons from public/icon.svg. Run by hand when the icon changes.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const dir = new URL('../public/', import.meta.url);
const svg = await readFile(new URL('icon.svg', dir), 'utf8');
const browser = await chromium.launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await page.screenshot({ path: new URL(`icon-${size}.png`, dir).pathname });
}
await browser.close();
