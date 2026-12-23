'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const fixture = [
  ['Same Contact','TEL;TYPE=HOME:0123 45678'],
  ['Same Contact','TEL;TYPE=WORK:+49 12345678'],
  ['Same Contact','TEL:+49 12345679']
].map(([name,tel]) => [
  'BEGIN:VCARD','VERSION:3.0','FN:' + name,'EMAIL:same@example.org',
  tel,'END:VCARD'
].join('\r\n')).join('\r\n');

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(__dirname,'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles({
      name:'duplicates.vcf',mimeType:'text/vcard',buffer:Buffer.from(fixture)
    });
    await page.locator('#tab-dupes').click();
    const group = page.locator('.group-card');
    const quick = group.locator('[data-action="merge-group"]');
    const interactive = group.locator('[data-action="merge-group-interactive"]');
    const checks = group.locator('.dupe-check');
    const assertPrimary = async (recommended, other) => {
      assert.ok(await recommended.evaluate(el => el.classList.contains('primary')));
      assert.ok(!(await other.evaluate(el => el.classList.contains('primary'))));
    };
    await assertPrimary(interactive,quick);
    assert.equal(await page.locator('[data-action="merge-safe"]').count(),0,
      'Strong duplicate evidence does not make differing fields safe for unattended merge');
    await checks.last().uncheck();
    await assertPrimary(quick,interactive);
    assert.match(await quick.innerText(), /\(2\)/);
    await checks.first().uncheck();
    assert.ok(await quick.isDisabled() && await interactive.isDisabled());
    await checks.first().check();
    await assertPrimary(quick,interactive);
    await checks.last().check();
    await assertPrimary(interactive,quick);
    await interactive.click();
    assert.ok(await page.locator('#modal').isVisible());
    await page.locator('#modal [data-action="close-modal"]').click();
    assert.ok(!(await page.locator('#modal').isVisible()));
    assert.deepEqual(errors,[]);
    console.log('PASS recommendation tracks selected cards and excludes conflicting groups from bulk auto-merge');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
