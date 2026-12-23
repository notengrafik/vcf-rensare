'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = (name, fn, sort) => ({
  name, mimeType: 'text/vcard',
  buffer: Buffer.from(['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + fn,
    'N:Maier;Paul;Max;;', 'EMAIL:paul@example.org', 'UID:' + name,
    'SORT-STRING:' + sort, 'END:VCARD'].join('\r\n'))
});

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    let prompts = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => { prompts++; await d.dismiss(); });
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', 'Paul Maier', 'Paul Maier'),
      file('b.vcf', 'Paul Max Maier', 'Paul Max Maier'),
      file('c.vcf', 'Paul Max Maier', 'Paul Max Maier')
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    const row = name => modal.locator('tr[data-merge-name="' + name + '"]');
    const fn = row('FN'), sort = row('SORT-STRING'), uid = row('UID');
    const toggle = modal.locator('#merge-toggle-matching');
    const values = r => r.locator('.merge-value');
    const checked = r => r.locator('.merge-include:checked');
    assert.ok(await fn.isVisible());
    assert.ok(await row('N').isVisible());
    assert.ok(!await sort.isVisible(), 'Redundant sort keys are hidden initially');
    assert.ok(!await uid.isVisible(), 'Distinct UID fields do not need review');
    assert.equal(await checked(sort).count(), 2);
    assert.equal(await checked(uid).count(), 1);
    assert.equal(await uid.getAttribute('data-agreement'), 'same');

    // Changing the selected name changes the hidden sort selection as well.
    await fn.locator('.merge-include').first().check();
    assert.equal(await checked(sort).count(), 1);
    assert.ok(await sort.locator('.merge-include').first().isChecked());
    assert.ok(!await sort.isVisible());
    await values(fn).first().fill('Paul M. Maier');
    await toggle.click();
    assert.ok(await uid.isVisible(), 'Technical fields can still be inspected');
    assert.ok(await sort.isVisible());
    assert.equal(await values(sort).first().inputValue(), 'Paul M. Maier');
    assert.equal(await checked(sort).count(), 1);

    // Independent keys should remain visible in the focused view, even
    // when the other source cells contain nothing but redundant mirrors.
    await values(sort).first().fill('Maier, Paul M.');
    await toggle.click();
    assert.ok(await sort.isVisible(), 'Distinct sort string remains reviewable');
    assert.ok(!await uid.isVisible());
    assert.equal(await checked(sort).count(), 1);
    await fn.locator('.merge-include').last().check();
    assert.equal(await checked(sort).count(), 2);
    assert.ok(await sort.isVisible(), 'A rejected custom key remains available');

    // Review the actual projected export; automatic UID/sort handling
    // must not erase the selected values just because their row is hidden.
    const details = modal.locator('#merge-output-fields');
    const output = await details.textContent();
    assert.match(output, /Paul Max Maier/);
    assert.match(output, /SORT-STRING/);
    assert.match(output, /UID/);
    assert.ok(!output.includes('Maier, Paul M.'));
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    console.log('PASS default technical field filtering, linked sort keys and custom sort overrides');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
