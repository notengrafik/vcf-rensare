'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = (name, lines) => ({
  name, mimeType: 'text/vcard',
  buffer: Buffer.from(['BEGIN:VCARD', 'VERSION:3.0', 'FN:Same Contact',
    'N:Contact;Same;;;', ...lines, 'END:VCARD'].join('\r\n'))
});

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', ['TEL;TYPE=HOME,CELL:+4912345678', 'EMAIL:User@EXAMPLE.COM',
        'EMAIL;TYPE=WORK;X-CN=Office:Office@example.com', 'EMAIL;TYPE=HOME:labels@example.com',
        'NOTE:Same note', 'TITLE:Manager', 'ORG:Example', 'ROLE:Lead', 'URL:https://example.com']),
      file('b.vcf', ['TEL;TYPE=cell,home:0123 45678', 'EMAIL:user@example.COM',
        'EMAIL;TYPE=HOME;X-CN=Old Office:office@example.com', 'NOTE:Same note', 'TITLE:Director']),
      file('c.vcf', ['TEL;TYPE=HOME,CELL:+49 123 45678', 'EMAIL:user@example.com',
        'EMAIL;TYPE=WORK;X-CN=Office:office@example.com', 'EMAIL;TYPE=WORK:LABELS@example.com',
        'NOTE:Same note', 'TITLE:Manager', 'ORG:Example', 'ROLE:Support'])
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    await modal.locator('#merge-toggle-matching').click();
    const rows = modal.locator('.merge-comparison tbody tr');
    const row = name => rows.filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const mail = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'User@EXAMPLE.COM' }) });
    const office = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'Office@example.com' }) });
    const labels = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'labels@example.com' }) });
    const phone = row('TEL');
    const title = row('TITLE');
    const org = rows.filter({ has: page.getByRole('rowheader', { name: /^ORG/ }) });
    async function agreement(r, value, label) {
      assert.equal(await r.getAttribute('data-agreement'), value);
      assert.equal(await r.locator('.merge-agreement').innerText(), label);
      if (value === 'same') {
        assert.ok(!await r.locator('.merge-agreement').isVisible(), 'Neutral rows have no message');
        assert.equal(await r.locator('td[data-agreement]').count(), 0, 'Neutral rows have no highlighting');
      }
    }
    await agreement(mail, 'same', '');
    await agreement(phone, 'same', '');
    await agreement(row('NOTE'), 'same', '');
    await agreement(office, 'metadata', 'Different metadata');
    await agreement(labels, 'labels', 'Different TYPE labels');
    await agreement(title, 'different', 'Different values');
    await agreement(org, 'same', '');
    await agreement(row('URL'), 'same', '');
    await agreement(row('ROLE'), 'different', 'Different values');
    assert.equal(await org.locator('td.merge-missing').count(), 1);
    assert.equal(await row('URL').locator('td.merge-missing').count(), 2);
    assert.equal(await row('ROLE').locator('td[data-agreement="different"]').count(), 2);
    assert.equal(await row('ROLE').locator('td.merge-missing[data-agreement]').count(), 0);
    assert.equal(await labels.locator('td[data-agreement="labels"]').count(), 2);
    assert.equal(await labels.locator('td.merge-missing[data-agreement]').count(), 0);
    assert.equal(await office.locator('td[data-agreement="metadata"]').count(), 3);
    assert.equal(await title.locator('td[data-agreement="different"]').count(), 3);
    const bg = cell => cell.evaluate(el => getComputedStyle(el).backgroundColor);
    const border = input => input.evaluate(el => getComputedStyle(el).borderTopColor);
    for (const scheme of ['light','dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      const colors = await Promise.all([
        bg(mail.locator('td').first()), bg(title.locator('td').first()),
        bg(office.locator('.merge-field-label[data-param-review="metadata"]').first()),
        bg(labels.locator('.merge-types[data-param-review="labels"]').first())
      ]);
      assert.equal(new Set(colors).size, 4, 'Neutral, value, metadata and TYPE-only fills are visibly distinct');
      assert.equal(await bg(office.locator('td').first()), colors[0], 'Metadata conflict leaves the value cell neutral');
      assert.equal(await bg(labels.locator('td').first()), colors[0], 'TYPE conflict leaves the value cell neutral');
      assert.equal(await bg(office.locator('.merge-value').first()), await bg(mail.locator('.merge-value').first()));
      assert.equal(await bg(labels.locator('.merge-value').first()), await bg(mail.locator('.merge-value').first()));
      assert.equal(await bg(labels.locator('td.merge-missing')), colors[0], 'Missing cells stay neutral');
      assert.notEqual(await border(title.locator('.merge-value').first()), await border(mail.locator('.merge-value').first()));
      assert.equal(await border(office.locator('.merge-value').first()), await border(mail.locator('.merge-value').first()),
        'Metadata-only difference does not emphasize the value text box');
      assert.notEqual(await border(labels.locator('.merge-types').first()), await border(phone.locator('.merge-types').first()));
    }
    await page.emulateMedia({ colorScheme: 'light' });
    assert.deepEqual(await modal.locator('.merge-column-source').allTextContents(), ['a.vcf', 'b.vcf', 'c.vcf']);
    for (const [r, value] of [[mail, 'user@example.com'], [phone, '+49 123 45678']]) {
      const marker = r.locator('.merge-field').filter({ has: page.getByText('Exported spelling', { exact: true }) });
      assert.equal(await marker.count(), 1);
      assert.equal(await marker.locator('.merge-value').inputValue(), value);
      await r.locator('.merge-include').nth(1).uncheck();
      assert.equal(await r.locator('.merge-include:checked').count(), 0);
      assert.equal(await r.locator('td.omitted').count(), 3);
      await agreement(r, 'same', '');
      await r.locator('.merge-include').last().check();
      assert.equal(await r.locator('.merge-include:checked').count(), 3);
      assert.equal(await r.locator('td.omitted').count(), 0);
    }
    // Same metadata is linked despite formatting, but a different label/variant
    // remains independently selectable.
    await office.locator('.merge-include').first().uncheck();
    assert.equal(await office.locator('.merge-include:checked').count(), 1);
    assert.equal(await office.locator('td.omitted').count(), 2);
    await office.locator('.merge-include').last().check();
    assert.equal(await office.locator('.merge-include:checked').count(), 3);
    const input = mail.locator('.merge-value').nth(1);
    await input.fill('different@example.com');
    await agreement(mail, 'different', 'Different values');
    assert.equal(await mail.locator('td[data-agreement="different"]').count(), 3);
    assert.ok(await input.evaluate(el => document.activeElement === el));
    await input.fill('');
    await agreement(mail, 'same', '');
    await input.fill('user@example.COM');
    await agreement(mail, 'same', '');
    const valueColor = await bg(title.locator('td').nth(1));
    await title.locator('.merge-include').nth(1).uncheck();
    assert.equal(await title.locator('td.omitted').count(), 1);
    assert.notEqual(await bg(title.locator('td.omitted')), valueColor, 'Omitted conflict stays grey');
    await agreement(title, 'alternative', 'Alternatives');
    assert.equal(await title.locator('td.omitted[data-agreement="alternative"]').count(), 1,
      'Resolved conflict uses lower-emphasis alternatives styling');
    assert.notEqual(await bg(title.locator('td').first()), valueColor);
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const exported = fs.readFileSync(await (await download).path(), 'utf8').replace(/\r\n /g, '');
    assert.match(exported, /\r\nEMAIL:user@example\.com\r\n/);
    assert.match(exported, /\r\nTEL;TYPE=HOME,CELL:\+49 123 45678\r\n/);
    assert.match(exported, /X-CN=Office:office@example\.com\r\n/);
    assert.ok(!exported.includes('Director'));
    assert.deepEqual(errors, []);
    console.log('PASS source agreement, linked formatting choices and exported spelling');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
