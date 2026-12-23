'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const names = ['Ada Lovelace', 'Grace Hopper', 'Katherine Johnson', 'Alan Turing',
  'Mary Jackson', 'John von Neumann', 'Hedy Lamarr', 'Dorothy Vaughan'];
const cards = names.flatMap((name, i) => [0, 1].map(copy => [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:' + name,
  'EMAIL:person' + i + '@example.com',
  ...Array.from({ length: 10 }, (_, j) => 'NOTE:Note ' + j + ' from copy ' + copy),
  'END:VCARD'
].join('\r\n'))).join('\r\n');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 580 } });
    const modal = page.locator('#modal');
    const grid = modal.locator('#merge-grid');
    const scrollY = () => page.evaluate(() => window.scrollY);
    // Real wheel input, not a synthetic wheel event: exercise native scrolling.
    async function wheel(x, y, delta) {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, delta);
      await page.waitForTimeout(200);
    }
    async function unchanged(y, message) {
      assert.equal(await scrollY(), y, message);
    }
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles({
      name: 'duplicates.vcf', mimeType: 'text/vcard', buffer: Buffer.from(cards)
    });
    await page.locator('#tab-dupes').click();
    const trigger = page.getByRole('button', { name: 'Merge selected interactively' }).nth(3);
    await trigger.scrollIntoViewIfNeeded();
    const y = await scrollY();
    assert.ok(y > 0, 'Fixture must have a scrollable background');
    await trigger.click();
    await unchanged(y, 'Opening merge preserves the page position');
    await modal.locator('#merge-toggle-matching').click();

    await wheel(3, 3, -1200);
    await unchanged(y, 'Wheel over backdrop at top must not scroll background');
    const box = await grid.boundingBox();
    assert.ok(box);
    await wheel(box.x + 25, box.y + 70, 180);
    assert.ok(await grid.evaluate(el => el.scrollTop > 0), 'Comparison grid still scrolls');
    await unchanged(y, 'Scrolling comparison grid must not scroll background');

    // At the grid boundary, wheel input may continue into the outer dialog,
    // but never into the page.
    await grid.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await wheel(box.x + 25, box.y + 70, 1500);
    await wheel(3, 3, 1500);
    assert.ok(await modal.evaluate(el => el.scrollTop > 0), 'Merge dialog itself still scrolls');
    await unchanged(y, 'Scrolling past the bottom must not scroll background');

    // Test the unsaved-changes path: declining discard must keep the lock.
    await modal.locator('.merge-value').first().fill('Corrected name');
    page.once('dialog', d => d.dismiss());
    await page.keyboard.press('Escape');
    assert.ok(await modal.isVisible());
    await wheel(3, 3, -1500);
    await unchanged(y, 'Declining discard must not unlock background');
    page.once('dialog', d => d.accept());
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await unchanged(y, 'Closing merge restores original page position');
    await wheel(3, 3, -500);
    assert.ok(await scrollY() < y, 'Background scrolls again after closing');

    // The ordinary editor uses the same modal. It must scroll on its own
    // and release the lock on save as well as Cancel/Escape.
    await page.locator('#tab-contacts').click();
    const edit = page.getByRole('button', { name: 'Edit', exact: true }).nth(7);
    await edit.scrollIntoViewIfNeeded();
    await edit.click();
    const editY = await scrollY();
    await wheel(3, 3, -1000);
    await unchanged(editY, 'Edit dialog locks background too');
    await wheel(3, 3, 1000);
    assert.ok(await modal.evaluate(el => el.scrollTop > 0), 'Outer editor still scrolls');
    await unchanged(editY, 'Scrolling outer editor must not scroll background');
    await modal.getByRole('button', { name: 'Save', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
    const savedY = await scrollY();
    await wheel(3, 3, -500);
    assert.ok(await scrollY() < savedY, 'Background scrolls again after saving');
    console.log('PASS dialog scroll isolation and restoration');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
