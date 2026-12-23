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
    const exampleMail = 'l.muster@example.org';
    const exampleName = 'Prof. Dr. Liese Muster - Example University (' + exampleMail + ')';
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', [
        'FN;CHARSET=UTF-8;ENCODING=8BIT:Paul Maier',
        'N;CHARSET=UTF-8:Maier;Paul;;;',
        'EMAIL;TYPE=HOME;CHARSET=utf8:paul@example.org',
        'EMAIL;X-CN=' + exampleName + ';TYPE=PREF:' + exampleMail,
        'TEL;TYPE=HOME:+49 123 45678',
        'ADR;LABEL="Office address A":;;;;;;',
        'KEY;ENCODING=BASE64;TYPE=X509:YWJj',
        'NOTE;CHARSET=UTF-8:Same note'
      ]),
      file('b.vcf', [
        'FN:Paul Maier',
        'N:Maier;Paul;;;',
        'EMAIL;TYPE=HOME:paul@example.org',
        'EMAIL;TYPE=work:' + exampleMail,
        'TEL;TYPE=WORK:+49 123 45678',
        'ADR;LABEL="Office address B":;;;;;;',
        'KEY;ENCODING=B;TYPE=X509:YWJj',
        'NOTE;ENCODING=7BIT:Same note'
      ]),
      file('c.vcf', [
        'FN:Paul Maier',
        'N;LANGUAGE=en:Maier;Paul;;;',
        'EMAIL;TYPE=HOME;X-UNKNOWN=Reception:paul@example.org',
        'TEL;TYPE=HOME:+49 123 45678'
      ])
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    const row = name => modal.locator('tr[data-merge-name="' + name + '"]');
    const n = row('N'), tel = row('TEL'), note = row('NOTE'), key = row('KEY');
    const email = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'paul@example.org' }) });
    const compatible = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: exampleMail }) });
    const nFamily = n.locator('..').locator('tr[data-merge-component="0"]');
    const toggle = modal.locator('#merge-toggle-matching');
    const bg = cell => cell.evaluate(el => getComputedStyle(el).backgroundColor);
    const color = el => el.evaluate(el => getComputedStyle(el).color);
    const label = r => r.locator('.merge-field-label');
    const value = r => r.locator('.merge-value');

    for (const r of [row('FN'),note,key]) {
      assert.equal(await r.getAttribute('data-agreement'), 'same');
      assert.ok(!await r.isVisible(), 'Transport-only differences are hidden in the focused view');
    }
    assert.equal(await n.getAttribute('data-agreement'), 'metadata');
    assert.equal(await n.locator('.merge-include:checked').count(), 2);
    assert.equal(await email.getAttribute('data-agreement'), 'metadata');
    assert.equal(await tel.getAttribute('data-agreement'), 'labels');
    assert.equal(await email.locator('.merge-variant-choice:visible').count(), 3);
    assert.equal(await email.locator('.merge-variant-choice:checked').count(), 2);
    for (const r of [n,email,tel]) assert.ok(await r.isVisible());
    assert.match(await label(n).last().innerText(), /LANGUAGE=en/);
    assert.match(await label(email).last().innerText(), /X-UNKNOWN=Reception/);
    assert.equal(await label(email).first().innerText(), '—');
    assert.equal(await label(email).first().getAttribute('aria-label'), 'No additional parameters');

    assert.equal(await compatible.getAttribute('data-agreement'), 'supplemental');
    assert.equal(await compatible.locator('.merge-agreement').innerText(), 'Compatible parameters');
    assert.equal(await compatible.locator('.merge-variant-choice:visible').count(), 0, 'No false mutually exclusive metadata choices');
    assert.equal(await compatible.locator('.merge-include:checked').count(), 2);
    const combined = modal.locator('.merge-label-result').filter({ hasText: 'EMAIL · ' + exampleMail });
    const pref = combined.locator('.merge-label-choice[value="PREF"]');
    const work = combined.locator('.merge-label-choice[value="WORK"]');
    const cn = combined.locator('.merge-parameter-choice[value="X-CN"]');
    assert.ok(await pref.isChecked() && await work.isChecked() && await cn.isChecked());
    assert.match(await combined.innerText(), /X-CN=Prof. Dr. Liese Muster/);
    await pref.uncheck();
    assert.ok(await work.isChecked() && await cn.isChecked(), 'Removing PREF leaves WORK and X-CN selected');
    await pref.check();
    await cn.uncheck();
    assert.ok(await pref.isChecked() && await work.isChecked(), 'Removing X-CN leaves both TYPE labels selected');
    assert.equal(await compatible.locator('.merge-field-label[data-param-review="omitted"]').count(), 1);
    await cn.check();
    assert.equal(await compatible.locator('.merge-field-label[data-param-review="omitted"]').count(), 0);
    // Source checkboxes are not linked to alternative metadata choices.
    await compatible.locator('.merge-include').first().uncheck();
    assert.ok(await compatible.locator('.merge-include').last().isChecked());
    await compatible.locator('.merge-include').first().check();
    assert.ok(await compatible.locator('.merge-include').last().isChecked());

    for (const scheme of ['light','dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      const base = await bg(note.locator('td').first());
      const baseInput = await bg(value(note).first());
      for (const r of [email,tel,compatible]) {
        for (const cell of await r.locator('td').all()) assert.equal(await bg(cell), base);
        assert.equal(await bg(value(r).first()), baseInput, 'Equal contact values are not shaded');
      }
      assert.equal(await bg(n.locator('td').last()), base, 'Omitted parameter variant does not shade the retained name value');
      assert.equal(await bg(nFamily.locator('td').last()), base);
      assert.equal(await color(nFamily.locator('textarea').last()), await color(nFamily.locator('textarea').first()));
      assert.notEqual(await bg(label(n).last()), base, 'Omitted name parameter is visibly distinguished');
      assert.notEqual(await bg(label(email).last()), base, 'Non-TYPE metadata is highlighted');
      assert.notEqual(await bg(tel.locator('.merge-types').first()), baseInput, 'TYPE-only differences highlight the TYPE box');
      assert.equal(await email.locator('.merge-types[data-param-review]').count(), 0, 'Identical TYPE labels stay neutral');
      assert.equal(await compatible.locator('.merge-field-label[data-param-review="labels"]').count(), 1,
        'Only the source providing a supplemental parameter gets soft parameter highlighting');
      assert.equal(await compatible.locator('.merge-field-label[data-param-review="metadata"]').count(), 0);
      assert.equal(await compatible.locator('.merge-types[data-param-review="labels"]').count(), 2);

      // Blank structured addresses with real data in LABEL still need
      // attention, but the blank sub-fields should never glow red.
      const adrRows = row('ADR');
      const adrWithConflict = adrRows.filter({has: page.locator('.merge-field-label').filter({hasText:'Office address A'})});
      assert.equal(await adrWithConflict.getAttribute('data-agreement'), 'different');
      assert.equal(await bg(adrWithConflict.locator('td').first()), base);
      assert.notEqual(await bg(adrWithConflict.locator('.merge-field-label').first()), base);
    }
    await page.emulateMedia({ colorScheme: 'light' });

    // A real omission still tints the value if all copies are removed.
    await tel.locator('.merge-include').first().uncheck();
    await tel.locator('.merge-include').nth(1).uncheck();
    assert.equal(await tel.locator('.merge-include:checked').count(), 0);
    assert.notEqual(await bg(tel.locator('td').first()), await bg(note.locator('td').first()));
    await tel.locator('.merge-include').last().check();
    await tel.locator('.merge-include').nth(1).check();

    await toggle.click();
    assert.ok(await note.isVisible());
    assert.ok(await key.isVisible());
    assert.doesNotMatch(await modal.locator('#merge-grid').innerText(), /CHARSET=|ENCODING=/i);
    // Inspect the exact produced VCF, rather than relying on browser file I/O.
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const exported = await page.evaluate(() => window.__generatedVcf);
    assert.doesNotMatch(exported, /CHARSET=|ENCODING=[78]BIT/i);
    assert.match(exported, /\r\nKEY;ENCODING=b;TYPE=X509:YWJj\r\n/);
    assert.match(exported, /\r\nEMAIL;TYPE=HOME:paul@example.org\r\n/);
    const mergedMail = await page.evaluate(async (address) => {
      const props = VCFCleaner.parseVCF(await window.__generatedVcf)[0].props;
      return props.filter(p => p.name === 'EMAIL' && p.value === address);
    }, exampleMail);
    assert.equal(mergedMail.length, 1);
    assert.deepEqual(mergedMail[0].params['X-CN'], [exampleName]);
    assert.deepEqual(mergedMail[0].params.TYPE.map(v => v.toUpperCase()).sort(), ['PREF','WORK']);
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    console.log('PASS transport-only parameters hidden; parameter conflicts localized in light and dark modes');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
