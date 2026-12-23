'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = (name, fn, lines) => ({
  name, mimeType: 'text/vcard',
  buffer: Buffer.from(['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + fn,
    ...(name === 'c.vcf' ? [] : ['N:Maier;Paul;Max;;']), 'EMAIL:paul@example.org', 'TEL;TYPE=HOME:555555555',
    ...lines, 'END:VCARD'].join('\r\n'))
});

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const errors = [];
    let prompts = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => { prompts++; await d.dismiss(); });
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', 'Paul Max Maier', ['ORG:Maier GmbH', 'NOTE:Only here',
        'URL:https://example.org', 'TEL;TYPE=WORK:+49 123 45678']),
      file('b.vcf', 'Paul Max Maier', ['ORG:Müller GmbH', 'TEL;TYPE=VOICE:+4912345678']),
      file('c.vcf', 'Paul Maier', ['URL:https://example.org'])
    ]);
    await page.locator('#tab-dupes').click();
    const open = () => page.getByRole('button', { name: 'Merge selected interactively' }).click();
    await open();
    const modal = page.locator('#modal');
    const rows = modal.locator('.merge-comparison tbody tr');
    // Data selectors also locate intentionally hidden rows.
    const row = name => modal.locator('.merge-comparison tbody tr[data-merge-name="' + name + '"]');
    const fn = row('FN'), n = row('N'), org = row('ORG'), email = row('EMAIL'), note = row('NOTE'), url = row('URL');
    const orgComponent = org.locator('..').locator('tr[data-merge-component="0"]');
    const tel = row('TEL').filter({ has: page.locator('textarea').filter({ hasText: '+49 123 45678' }) });
    const sharedTel = row('TEL').filter({ has: page.locator('textarea').filter({ hasText: '555555555' }) });
    const toggle = modal.locator('#merge-toggle-matching');
    const bg = cell => cell.evaluate(el => getComputedStyle(el).backgroundColor);
    const border = input => input.evaluate(el => getComputedStyle(el).borderTopColor);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'Focused view is the default');
    assert.ok(!await email.isVisible());
    assert.ok(await n.isVisible());
    assert.equal(await fn.getAttribute('data-agreement'), 'alternative');
    assert.equal(await fn.locator('.merge-include:checked').count(), 2);
    assert.equal(await fn.locator('td.omitted').count(), 1);
    assert.equal(await org.getAttribute('data-agreement'), 'different');
    assert.equal(await org.locator('.merge-include:checked').count(), 2);
    assert.equal(await org.locator('td[data-agreement="different"]').count(), 2);
    for (const scheme of ['light','dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      assert.equal(await bg(fn.locator('td:not(.omitted)').first()), await bg(n.locator('td').first()),
        'Retained alternatives have the ordinary panel background');
      assert.notEqual(await bg(fn.locator('td.omitted')), await bg(fn.locator('td:not(.omitted)').first()),
        'Only omitted alternatives have the muted reddish background');
      const [red, green, blue] = (await bg(fn.locator('td.omitted'))).match(/\d+/g).map(Number);
      assert.ok(red > green && red > blue, 'Omitted values are visibly red-tinted');
      assert.equal(await fn.locator('td.omitted-value').count(), 1);
      assert.equal(await n.locator('td.omitted').count(), 1, 'Missing N has an empty placeholder');
      assert.equal(await n.locator('td.omitted-value').count(), 0, 'Empty placeholders do not signal data loss');
      assert.notEqual(await bg(n.locator('td.omitted')), await bg(fn.locator('td.omitted')));
      const rejected = fn.locator('td.omitted-value .merge-include');
      await rejected.check();
      assert.equal(await fn.locator('td.omitted-value').count(), 2, 'Tint follows the selection immediately');
      assert.equal(await bg(fn.locator('td:not(.omitted)')), await bg(n.locator('td').first()));
      await fn.locator('.merge-include').first().check();
      assert.equal(await bg(fn.locator('td').first()), await bg(org.locator('td').first()),
        'Structured header stays neutral when only the components disagree');
      assert.notEqual(await bg(fn.locator('td').first()), await bg(orgComponent.locator('td').first()));
      assert.equal(await border(fn.locator('.merge-value').first()), await border(email.locator('.merge-value').first()),
        'Alternative values have no strong warning outline');
      assert.notEqual(await border(orgComponent.locator('.merge-value').first()), await border(fn.locator('.merge-value').first()));
    }
    await page.emulateMedia({ colorScheme: 'light' });
    const originalNames = await rows.evaluateAll(rr => rr.map(r => r.dataset.mergeName + ':' + r.dataset.mergeIndices));
    const originallyChecked = await modal.locator('.merge-include:checked').count();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    async function checkHiddenCount() {
      const count = await modal.locator('.merge-comparison tbody tr[hidden]').count();
      assert.equal(await toggle.innerText(), 'Show all fields (' + count + ' hidden)');
      return count;
    }
    const hidden = await checkHiddenCount();
    assert.ok(hidden >= 4);
    const sharedPanel = modal.locator('.merge-label-result').filter({ hasText: 'TEL · 555555555' });
    const conflictPanel = modal.locator('.merge-label-result').filter({ hasText: 'TEL · +49 123 45678' });
    assert.ok(!await sharedPanel.isVisible(), 'Matching consolidated summary is hidden too');
    assert.ok(await conflictPanel.isVisible(), 'Consolidated labels needing review remain available');
    for (const r of [email,note,url,sharedTel]) assert.ok(!await r.isVisible(), 'Non-conflicting row hidden');
    for (const r of [n,fn,org,tel]) assert.ok(await r.isVisible(), 'Names and disagreements remain accessible');
    assert.equal(await n.getAttribute('data-agreement'), 'same');
    assert.equal(await modal.locator('.merge-include:checked').count(), originallyChecked);
    // Toggling the view alone is not an edit; remember it on reopening.
    await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
    assert.equal(prompts, 0);
    await open();
    assert.equal(await checkHiddenCount(), hidden);
    assert.ok(await n.isVisible());
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await modal.locator('.merge-comparison tbody tr[hidden]').count(), 0);
    assert.deepEqual(await rows.evaluateAll(rr => rr.map(r => r.dataset.mergeName + ':' + r.dataset.mergeIndices)), originalNames);
    assert.equal(await modal.locator('.merge-include:checked').count(), originallyChecked);
    assert.ok(await sharedPanel.isVisible(), 'Showing all restores the consolidated summary');
    // Omit-all and undo still work after restoring matching fields.
    await sharedPanel.getByRole('button', { name: 'Omit all copies' }).click();
    assert.ok(await sharedTel.isVisible());
    assert.equal(await sharedTel.locator('.merge-include:checked').count(), 0);
    assert.ok(await sharedTel.locator('.merge-include').first().evaluate(el => document.activeElement === el));
    await sharedTel.locator('.merge-include').first().check();
    await toggle.click();
    await sharedTel.waitFor({ state: 'hidden' });
    assert.equal(await checkHiddenCount(), hidden);

    // Manual resolution lowers urgency, but does not hide differing source
    // values. Editing to agreement hides the row only once focus leaves it.
    await org.locator('.merge-include').last().uncheck();
    assert.equal(await org.getAttribute('data-agreement'), 'alternative');
    assert.ok(await org.isVisible());
    await org.locator('.merge-include').last().check();
    assert.equal(await org.getAttribute('data-agreement'), 'different');
    const edit = orgComponent.locator('.merge-value').last();
    await edit.fill('Maier GmbH');
    assert.equal(await org.getAttribute('data-agreement'), 'same');
    assert.ok(await edit.isVisible());
    assert.ok(await edit.evaluate(el => document.activeElement === el));
    await modal.locator('#merge-title').focus();
    await org.waitFor({ state: 'hidden' });
    assert.equal(await checkHiddenCount(), hidden + 1);

    // A blank new custom label must be editable even with filtering enabled.
    await tel.locator('.merge-add-label').first().click();
    const label = row('X-ABLABEL').locator('.merge-value');
    assert.ok(await label.isVisible());
    assert.ok(await label.evaluate(el => document.activeElement === el));
    await label.fill('Office');
    await modal.locator('#merge-title').focus();
    await row('X-ABLABEL').waitFor({ state: 'hidden' });
    await toggle.click();
    assert.equal(await label.inputValue(), 'Office');
    assert.ok(await label.isVisible());
    assert.ok(await org.isVisible());
    await toggle.click();

    // The filter must not affect export.
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const exported = fs.readFileSync(await (await download).path(), 'utf8').replace(/\r\n /g, '');
    assert.match(exported, /\r\nFN:Paul Max Maier\r\n/);
    assert.match(exported, /\r\nN:Maier;Paul;Max;;\r\n/);
    assert.match(exported, /\r\nEMAIL:paul@example\.org\r\n/);
    assert.match(exported, /\r\nNOTE:Only here\r\n/);
    assert.match(exported, /\r\nORG:Maier GmbH\r\n/);
    assert.match(exported, /\.X-ABLABEL:Office\r\n/);
    assert.ok(!exported.includes('Müller GmbH'));
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    console.log('PASS alternative urgency, non-conflicting row filter, focus and unchanged export');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
