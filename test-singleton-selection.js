'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    const cards = ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'].map((uid, i) => [
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:' + (i ? 'Second Name' : 'First Name'),
      'N:Name;' + (i ? 'Second' : 'First') + ';;;', 'EMAIL:same@example.org',
      'UID:urn:uuid:' + uid, 'item1.TEL;TYPE=WORK:+49 123 45678',
      'item1.X-ABLABEL:' + (i ? 'Office' : 'Reception'), 'END:VCARD'
    ].join('\r\n')).join('\r\n');
    await page.locator('#file-input').setInputFiles({
      name: 'same-source.vcf', mimeType: 'text/vcard', buffer: Buffer.from(cards)
    });
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    await modal.locator('#merge-toggle-matching').click();
    const rows = modal.locator('.merge-comparison tbody tr');
    const row = name => rows.filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const uid = row('UID');
    const uidCheck = uid.locator('.merge-include');
    const tel = row('TEL');
    const labels = row('X-ABLABEL');
    const labelCheck = labels.locator('.merge-include');
    const assertSelection = async (r, checked, omitted) => {
      assert.equal(await r.locator('.merge-include:checked').count(), checked);
      assert.equal(await r.locator('td.omitted').count(), omitted);
    };
    assert.deepEqual(await modal.locator('.merge-column-source').allTextContents(), ['same-source.vcf','same-source.vcf']);
    await assertSelection(uid, 1, 1);
    assert.ok(await uidCheck.first().isChecked());
    await assertSelection(row('FN – Formatted name'), 1, 1);
    await assertSelection(rows.filter({ has: page.getByRole('rowheader', { name: /^N – Structured name/ }) }), 1, 1);
    await uidCheck.last().check();
    await assertSelection(uid, 1, 1);
    assert.ok(!await uidCheck.first().isChecked());
    await uidCheck.last().uncheck();
    await assertSelection(uid, 0, 2);
    const correctedUID = 'urn:uuid:33333333-3333-4333-8333-333333333333';
    await uid.locator('.merge-value').last().fill(correctedUID);
    await assertSelection(uid, 1, 1);
    assert.ok(await uidCheck.last().isChecked());

    // Omitted labels show their effective (unchecked) selection, without
    // forgetting their underlying preference when a parent is reselected.
    await assertSelection(labels, 1, 1);
    assert.ok(await labelCheck.last().isDisabled());
    await tel.locator('.merge-variant-choice').last().check();
    await assertSelection(labels, 1, 1);
    assert.ok(await labelCheck.first().isDisabled());
    assert.ok(await labelCheck.last().isChecked());
    await tel.locator('.merge-include').last().uncheck();
    assert.ok(!await labelCheck.last().isChecked());
    assert.ok(await labelCheck.last().isDisabled());
    await tel.locator('.merge-include').last().check();
    assert.ok(await labelCheck.last().isChecked());
    assert.ok(!await labelCheck.last().isDisabled());
    assert.equal(await modal.locator('td.omitted .merge-include:checked').count(), 0);

    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const exported = fs.readFileSync(await (await download).path(), 'utf8').replace(/\r\n /g, '');
    assert.ok(exported.includes('\r\nUID:' + correctedUID + '\r\n'));
    assert.equal((exported.match(/\r\nUID:/g) || []).length, 1);
    assert.match(exported, /\.X-ABLABEL:Office\r\n/);
    assert.ok(!exported.includes('Reception'));
    assert.deepEqual(errors, []);
    console.log('PASS exclusive UID choices and dependent-label checkbox states');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
