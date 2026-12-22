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
        'EMAIL;TYPE=WORK;X-CN=Office:Office@example.com', 'NOTE:Same note', 'TITLE:Manager', 'ORG:Example']),
      file('b.vcf', ['TEL;TYPE=cell,home:0123 45678', 'EMAIL:user@example.COM',
        'EMAIL;TYPE=HOME:office@example.com', 'NOTE:Same note', 'TITLE:Director']),
      file('c.vcf', ['TEL;TYPE=HOME,CELL:+49 123 45678', 'EMAIL:user@example.com',
        'EMAIL;TYPE=WORK;X-CN=Office:office@example.com', 'NOTE:Same note', 'TITLE:Manager', 'ORG:Example'])
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    const rows = modal.locator('.merge-comparison tbody tr');
    const row = name => rows.filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const mail = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'User@EXAMPLE.COM' }) });
    const office = row('EMAIL').filter({ has: page.locator('textarea').filter({ hasText: 'Office@example.com' }) });
    const phone = row('TEL');
    const title = row('TITLE');
    const org = rows.filter({ has: page.getByRole('rowheader', { name: /^ORG/ }) });
    async function agreement(r, value, label) {
      assert.equal(await r.getAttribute('data-agreement'), value);
      assert.equal(await r.locator('.merge-agreement').innerText(), label);
    }
    await agreement(mail, 'same', 'Same in all cards');
    await agreement(phone, 'same', 'Same in all cards');
    await agreement(row('NOTE'), 'same', 'Same in all cards');
    await agreement(office, 'metadata', 'Labels/parameters differ');
    await agreement(title, 'different', 'Values differ or are missing');
    await agreement(org, 'different', 'Values differ or are missing');
    assert.equal(await org.locator('td.merge-missing').count(), 1);
    assert.deepEqual(await modal.locator('.merge-column-source').allTextContents(), ['a.vcf', 'b.vcf', 'c.vcf']);
    for (const [r, value] of [[mail, 'user@example.com'], [phone, '+49 123 45678']]) {
      const marker = r.locator('.merge-field').filter({ has: page.getByText('Exported spelling', { exact: true }) });
      assert.equal(await marker.count(), 1);
      assert.equal(await marker.locator('.merge-value').inputValue(), value);
      await r.locator('.merge-include').nth(1).uncheck();
      assert.equal(await r.locator('.merge-include:checked').count(), 0);
      assert.equal(await r.locator('td.omitted').count(), 3);
      await agreement(r, 'same', 'Same in all cards');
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
    await agreement(mail, 'different', 'Values differ or are missing');
    assert.ok(await input.evaluate(el => document.activeElement === el));
    await input.fill('user@example.COM');
    await agreement(mail, 'same', 'Same in all cards');
    await title.locator('.merge-include').nth(1).uncheck();
    assert.equal(await title.locator('td.omitted').count(), 1);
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
