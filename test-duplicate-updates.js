'use strict';

// Optional integration regression test: runs the actual HTML from file://
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const fixture = [
  ['Same Contact', 'same@example.org'],
  ['Same Contact', 'same@example.org'],
  ['Different Person', 'other@example.org']
].map(([name, email]) => [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:' + name, 'EMAIL:' + email, 'END:VCARD'
].join('\r\n')).join('\r\n');

async function run() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vcf-config-test-'));
  const html = path.join(temp, 'vcf-rensare.html');
  fs.copyFileSync(path.join(__dirname, 'vcf-rensare.html'), html);
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = pathToFileURL(html).href + '?lang=en';
    const load = async () => {
      await page.goto(url);
      await page.locator('#file-input').setInputFiles({
        name: 'contacts.vcf', mimeType:'text/vcard', buffer:Buffer.from(fixture)
      });
      await page.locator('#app').waitFor({state:'visible'});
    };
    await load();
    assert.equal(await page.evaluate(() => VCFCleaner.duplicateConfig.scores.nameExact), 3);
    assert.equal(await page.locator('#badge-dupes').innerText(), '1', 'Defaults work without local config');
    assert.equal(await page.locator('#badge-trash').innerText(), '0');

    fs.writeFileSync(path.join(temp, 'vcf-config.js'),
      'globalThis.VCF_CONFIG = {scores:{nameExact:0,emailExact:1}, similarity:{organization:0.9}};');
    await load();
    assert.deepEqual(await page.evaluate(() => ({
      name:VCFCleaner.duplicateConfig.scores.nameExact,
      email:VCFCleaner.duplicateConfig.scores.emailExact,
      phone:VCFCleaner.duplicateConfig.scores.phoneExact,
      org:VCFCleaner.duplicateConfig.similarity.organization
    })), {name:0,email:1,phone:3,org:0.9});
    assert.equal(await page.locator('#badge-dupes').innerText(), '0', 'Adjacent local script overrides scores');

    fs.unlinkSync(path.join(temp,'vcf-config.js'));
    await load();
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', {name:'Merge selected interactively'}).click();
    const modal = page.locator('#modal');
    await modal.locator('#merge-toggle-matching').click();
    await modal.locator('tr[data-merge-name="FN"] .merge-value').first().fill('Different Person');
    await modal.locator('#merge-submit').click();
    await modal.waitFor({state:'hidden'});
    assert.equal(await page.locator('#badge-trash').innerText(), '2');
    assert.equal(await page.locator('#badge-dupes').innerText(), '1', 'Edited merge creates a different duplicate group');
    assert.equal(await page.locator('.dupe-card').count(), 2);
    assert.ok((await page.locator('.dupe-card .nm').allTextContents()).every(name => name === 'Different Person'));
    await page.locator('#tab-trash').click();
    await page.locator('[data-action="restore"]').first().click();
    assert.equal(await page.locator('#badge-trash').innerText(), '1');
    assert.equal(await page.locator('#badge-dupes').innerText(), '1', 'Restored original joins group by email');
    await page.locator('#tab-dupes').click();
    assert.equal(await page.locator('.dupe-card').count(), 3);
    assert.deepEqual(errors, []);
    console.log('PASS optional file:// configuration, default fallback, new duplicate after merge and restore');
  } finally {
    await browser.close();
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
