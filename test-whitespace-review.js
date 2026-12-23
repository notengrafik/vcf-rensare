'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = (name, lines) => ({
  name, mimeType: 'text/vcard',
  buffer: Buffer.from(['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n'))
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
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => {
        if (blob instanceof Blob) window.__generatedVcf = blob.text();
        return create(blob);
      };
    });
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', [
        'FN:  Paul   Max Maier  ', 'N: Maier  ; Paul  ; Max ; ; ',
        'SORT-STRING:Paul   Max Maier',
        'ORG: Maier   GmbH ; Sales ', 'NOTE:  Same   note  ',
        'EMAIL;TYPE=WORK;X-CN=Main  Office: paul@example.org  ',
        'TEL;TYPE=HOME: +49  123 45678 ',
        'ADR;TYPE=HOME:;; Main   Street ;Dresden;;01067;DE'
      ]),
      file('b.vcf', [
        'FN:Paul Max Maier', 'N:Maier;Paul;Max;;', 'SORT-STRING:Paul Max Maier',
        'ORG:Maier GmbH;Sales', 'NOTE:Same note',
        'EMAIL;TYPE=WORK;X-CN=Main Office:paul@example.org',
        'TEL;TYPE=HOME:+49 123 45678',
        'ADR;TYPE=HOME:;;Main Street;Berlin;;01067;DE'
      ])
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    const row = name => modal.locator('tr[data-merge-name="' + name + '"]');
    const n = row('N'), adr = row('ADR'), note = row('NOTE');
    const toggle = modal.locator('#merge-toggle-matching');

    assert.ok(await n.isVisible(), 'Structured name is always visible');
    assert.equal(await n.getAttribute('data-agreement'), 'same');
    assert.equal(await n.locator('.merge-include:checked').count(), 2);
    assert.ok(await n.locator('.merge-include').last().isChecked());
    assert.match(await n.locator('.merge-status').last().innerText(), /^Retained$/);
    for (const name of ['FN','SORT-STRING','ORG','NOTE','EMAIL','TEL']) {
      const r = row(name);
      assert.equal(await r.getAttribute('data-agreement'), 'same', name + ': whitespace-only changes are neutral');
      assert.ok(!await r.isVisible(), name + ' hidden in default focus view');
      assert.equal(await r.locator('.merge-include:checked').count(), 2);
      assert.equal(await r.locator('td.omitted').count(), 0);
    }
    assert.equal(await adr.getAttribute('data-agreement'), 'different');
    const component = index => adr.locator('..').locator('tr[data-merge-component="' + index + '"]');
    assert.equal(await component(2).locator('td[data-agreement]').count(), 0, 'Whitespace-equivalent street components are not emphasized');
    assert.equal(await component(3).locator('td[data-agreement="different"]').count(), 2, 'Real city disagreement is emphasized');
    await toggle.click();
    for (const name of ['EMAIL','TEL']) {
      assert.equal(await row(name).locator('.merge-spelling-note:visible').count(), 0, 'No extra whitespace-only notice');
    }
    await note.locator('.merge-include').last().uncheck();
    assert.equal(await note.locator('.merge-include:checked').count(), 0);
    assert.equal(await note.locator('td.omitted-value').count(), 2);
    await note.locator('.merge-include').first().check();
    assert.equal(await note.locator('.merge-include:checked').count(), 2);

    // Correcting the actual city disagreement makes the whole address
    // group equivalent, and the shorter original spelling wins on export.
    await component(3).locator('.merge-component-value').first().fill('Berlin');
    assert.equal(await adr.getAttribute('data-agreement'), 'same');
    await toggle.click();
    assert.ok(!await adr.isVisible(), 'Resolved structured address group becomes non-conflicting');
    assert.ok(await n.isVisible());
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const props = await page.evaluate(async () => VCFCleaner.parseVCF(await window.__generatedVcf)[0].props);
    const values = name => props.filter(p => p.name === name).map(p => p.value);
    for (const [name,value] of [
      ['FN','Paul Max Maier'], ['N','Maier;Paul;Max;;'], ['SORT-STRING','Paul Max Maier'],
      ['ORG','Maier GmbH;Sales'], ['NOTE','Same note'], ['EMAIL','paul@example.org'],
      ['TEL','+49 123 45678'], ['ADR',';;Main Street;Berlin;;01067;DE']
    ]) assert.deepEqual(values(name), [value], name + ': shortest existing spelling exported exactly once');
    assert.equal(props.find(p=>p.name==='EMAIL').params['X-CN'][0], 'Main Office');
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    console.log('PASS whitespace-only equivalence, shortest retained values, linked controls and component highlighting');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
