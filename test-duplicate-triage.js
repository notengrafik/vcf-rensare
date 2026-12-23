'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const card = (name,email,note) => [
  'BEGIN:VCARD','VERSION:3.0','FN:' + name,'EMAIL:' + email,
  'NOTE:' + note,'END:VCARD'
].join('\r\n');

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(__dirname,'vcf-rensare.html')).href + '?lang=en');
    const load = async (name,cards) => {
      await page.locator('#file-input').setInputFiles({
        name,mimeType:'text/vcard',buffer:Buffer.from(cards.join('\r\n'))
      });
      // Wait until the loading lifecycle (including comparison) finishes.
      await page.locator('#app').waitFor({state:'visible'});
      await page.waitForFunction(() => !document.getElementById('app').inert);
    };
    const tab = async expected => assert.ok(await page.locator('#tab-' + expected)
      .evaluate(el => el.classList.contains('active')), 'Expected active tab: ' + expected);
    const badges = async (dupes, trash) => {
      assert.equal(await page.locator('#badge-dupes').innerText(), String(dupes));
      assert.equal(await page.locator('#badge-trash').innerText(), String(trash));
    };
    await load('first.vcf',[
      card('Alpha Person','alpha@example.org','First source'),
      card('Unique Other','unique@example.org','Only contact')
    ]);
    await tab('contacts');
    await badges(0,0);

    await load('second.vcf',[
      card('Alpha Person','alpha@example.org','Second source'),
      card('Alpha Person','alpha@example.org','Third source'),
      card('Beta Person','beta@example.org','First Beta'),
      card('Beta Person','beta@example.org','Second Beta')
    ]);
    await page.waitForFunction(() => document.getElementById('badge-dupes').innerText === '2');
    await tab('dupes');
    await badges(2,0);
    const alpha = page.locator('.group-card').filter({hasText:'Alpha Person'});
    const beta = page.locator('.group-card').filter({hasText:'Beta Person'});
    assert.equal(await alpha.locator('.dupe-card').count(),3);
    const firstAlpha = alpha.locator('.dupe-card').filter({hasText:'First source'});
    await firstAlpha.locator('.dupe-check').uncheck();
    await firstAlpha.getByRole('button',{name:'Move to trash: Alpha Person'}).click();
    await badges(2,1);
    assert.equal(await alpha.locator('.dupe-card').count(),2);
    assert.equal(await beta.locator('.dupe-card').count(),2);
    await tab('dupes');

    // The whole-group action deliberately ignores the merge checkboxes.
    await alpha.locator('.dupe-check').first().uncheck();
    await alpha.getByRole('button',{name:'Trash entire group'}).click();
    await badges(1,3);
    assert.equal(await alpha.count(),0);
    assert.equal(await beta.locator('.dupe-card').count(),2);
    await tab('dupes');

    // Removing only one card from the last group must not remove its peer,
    // and the empty Suggested duplicates tab should no longer be active.
    await beta.locator('.dupe-card').filter({hasText:'First Beta'})
      .getByRole('button',{name:'Move to trash: Beta Person'}).click();
    await badges(0,4);
    await tab('contacts');
    assert.equal(await page.locator('#view tbody tr').count(),2);
    assert.match(await page.locator('#view').innerText(),/Beta Person/);
    assert.match(await page.locator('#view').innerText(),/Unique Other/);

    await page.locator('#tab-trash').click();
    const oldAlpha = page.locator('.trash-row').filter({hasText:'Alpha Person'});
    assert.equal(await oldAlpha.count(),3);
    await oldAlpha.first().getByRole('button',{name:'Restore'}).click();
    await badges(0,3);
    await tab('trash');
    await oldAlpha.first().getByRole('button',{name:'Restore'}).click();
    await badges(1,2);
    await tab('trash'); // Don't interrupt explicit Trash review.
    await page.locator('#tab-dupes').click();
    assert.equal(await alpha.locator('.dupe-card').count(),2);
    await alpha.locator('[data-action="dismiss-group"]').click();
    await badges(0,2);
    await tab('contacts');

    // A later import can once again reveal an actionable suggestion.
    await load('third.vcf',[card('Beta Person','beta@example.org','New Beta')]);
    await page.waitForFunction(() => document.getElementById('badge-dupes').innerText === '1');
    await tab('dupes');
    await badges(1,2);
    assert.equal(await beta.locator('.dupe-card').count(),2);
    assert.deepEqual(errors,[]);
    console.log('PASS default duplicate tab, individual trash, entire-group trash, restore and empty-view fallback');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
