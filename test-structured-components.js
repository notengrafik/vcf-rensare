'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = (name, fn, lines, emailType = '') => ({
  name, mimeType: 'text/vcard',
  buffer: Buffer.from(['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + fn,
    'EMAIL' + (emailType ? ';TYPE=' + emailType : '') + ':paul@example.org', 'NOTE:Same note', ...lines, 'END:VCARD'].join('\r\n'))
});

// Regression for an automatically rejected title-in-given-name alternative
// and for manually omitted address/organization alternatives.
async function testOmittedComponents(page) {
  await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
  const fn = 'Prof. Dr. Liese Muster';
  await page.locator('#file-input').setInputFiles([
    file('a.vcf', fn, ['N:Muster;Prof. Dr. Liese;;;',
      'ADR;TYPE=WORK:;;Old Street;Dresden;;01067;DE', 'ORG:Example;Old Department']),
    file('b.vcf', fn, ['N:Muster;Liese;;Prof. Dr.;',
      'ADR;TYPE=WORK:;;New Street;Dresden;;01067;DE', 'ORG:Example;Current Department']),
    file('c.vcf', fn, ['N:Muster;Liese;;Prof. Dr.;',
      'ADR;TYPE=WORK:;;New Street;Leipzig;;04109;DE', 'ORG:Example;Current Department'])
  ]);
  await page.locator('#tab-dupes').click();
  await page.getByRole('button', { name: 'Merge selected interactively' }).click();
  const modal = page.locator('#modal');
  const group = name => modal.locator('tbody').filter({ has: page.locator('tr[data-merge-name="' + name + '"]') });
  const n = group('N'), adr = group('ADR'), org = group('ORG');
  const component = (g, i) => g.locator('tr[data-merge-component="' + i + '"]');
  const cell = (g, i, col) => component(g,i).locator('td').nth(col);
  const input = (g, i, col) => cell(g,i,col).locator('textarea');
  const include = (g, col) => g.locator('.merge-include').nth(col);
  const agreements = (g, i) => component(g,i).locator('td').evaluateAll(cells => cells.map(c => c.dataset.agreement || 'same'));
  const bg = el => el.evaluate(e => getComputedStyle(e).backgroundColor);
  const border = el => el.evaluate(e => getComputedStyle(e).borderTopColor);
  const color = el => el.evaluate(e => getComputedStyle(e).color);
  assert.ok(!await include(n,0).isChecked());
  assert.ok(await include(n,1).isChecked() && await include(n,2).isChecked());
  assert.deepEqual(await agreements(n,0), ['same','same','same']);
  assert.deepEqual(await agreements(n,1), ['alternative','same','same']);
  assert.deepEqual(await agreements(n,3), ['alternative','same','same']);
  assert.deepEqual(await agreements(n,4), ['same','same','same']);

  await include(adr,0).uncheck();
  await include(org,0).uncheck();
  assert.deepEqual(await agreements(adr,2), ['alternative','same','same']);
  assert.deepEqual(await agreements(adr,3), ['same','different','different']);
  assert.deepEqual(await agreements(org,0), ['same','same','same']);
  assert.deepEqual(await agreements(org,1), ['alternative','same','same']);

  for (const scheme of ['light','dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [g, baseIndex, alternativeIndex] of [[n,0,1],[n,0,3],[adr,0,2],[org,0,1]]) {
      const matched = cell(g,baseIndex,0), alternative = cell(g,alternativeIndex,0);
      assert.equal(await bg(alternative), await bg(matched), 'Rejected component keeps the omission background');
      assert.equal(await color(input(g,alternativeIndex,0)), await color(input(g,baseIndex,0)), 'Rejected component text remains muted');
      assert.notEqual(await border(input(g,alternativeIndex,0)), await border(input(g,baseIndex,0)), 'Differing rejected component has a visible outline');
      assert.notEqual(await alternative.evaluate(e => getComputedStyle(e).boxShadow), 'none');
      assert.equal(await matched.evaluate(e => getComputedStyle(e).boxShadow), 'none', 'Matching omitted component has no difference marker');
    }
    assert.equal(await border(input(n,1,1)), await border(input(n,0,1)), 'Retained name is not an urgent conflict');
    assert.equal(await border(input(adr,2,1)), await border(input(adr,0,1)), 'Retained streets agree');
    assert.notEqual(await bg(cell(adr,3,1)), await bg(cell(adr,0,1)), 'Disagreeing retained cities still have strong emphasis');
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // Moving the selection changes which exact components are highlighted.
  await include(n,0).check();
  assert.deepEqual(await agreements(n,1), ['same','alternative','alternative']);
  assert.deepEqual(await agreements(n,3), ['same','alternative','alternative']);
  await include(n,1).check();
  assert.deepEqual(await agreements(n,1), ['alternative','same','same']);
  await include(adr,2).uncheck();
  assert.deepEqual(await agreements(adr,3), ['same','same','alternative']);
  assert.deepEqual(await agreements(adr,5), ['same','same','alternative']);
  await input(adr,2,0).fill('New Street');
  assert.deepEqual(await agreements(adr,2), ['same','same','same'], 'Correcting a rejected component removes its highlight');
}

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
    // Inspect the exact blob produced by Download cleaned VCF, without
    // depending on the browser's filesystem download destination.
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => {
        if (blob instanceof Blob) window.__generatedVcf = blob.text();
        return create(blob);
      };
    });
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    const originalName = String.raw`N:Maier\;Smith;Paul,Max;;Dr.;`;
    await page.locator('#file-input').setInputFiles([
      file('a.vcf', 'Paul Max Maier', [
        originalName,
        String.raw`ADR;TYPE=WORK;X-CN=Office:;Suite\, 2;Old Street\nAnnex;Dresden;Sachsen;01067;DE`,
        'ORG:Maier GmbH;Sales;Europe'
      ], 'WORK'),
      file('b.vcf', 'Paul Max Maier', [
        originalName,
        'ADR;TYPE=WORK,PREF;X-CN=Office:;;New Street;Dresden;Sachsen;01067;DE',
        'ORG:Müller GmbH;Sales'
      ], 'PREF'),
      file('c.vcf', 'Paul Maier', ['N:Maier;Paul;;;'])
    ]);
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal');
    const group = name => modal.locator('tbody').filter({ has: page.locator('tr[data-merge-name="' + name + '"]') });
    const n = group('N'), adr = group('ADR'), org = group('ORG');
    const component = (g, i) => g.locator('tr[data-merge-component="' + i + '"]');
    const labels = g => g.locator('tr[data-merge-component] th').allTextContents();
    const value = (g, i, col, item = 0) => component(g, i).locator('td').nth(col).locator('textarea').nth(item);
    const keep = g => g.locator('.merge-include');
    const backgrounds = r => r.locator('td').evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor));

    assert.deepEqual(await labels(n), ['Family name','Given name','Additional names','Prefix','Suffix']);
    assert.deepEqual(await labels(adr), ['PO box','Extended address','Street','City','Region','Postal code','Country']);
    assert.deepEqual(await labels(org), ['Organization','Department','Unit 2']);
    assert.equal(await value(n,0,0).inputValue(), 'Maier;Smith');
    assert.equal(await value(n,1,0,0).inputValue(), 'Paul');
    assert.equal(await value(n,1,0,1).inputValue(), 'Max');
    assert.equal(await value(adr,1,0).inputValue(), 'Suite, 2');
    assert.equal(await value(adr,2,0).inputValue(), 'Old Street\nAnnex');
    assert.equal(await component(adr,2).locator('td').nth(2).locator('textarea').count(), 0, 'Missing whole ADR has no redundant editor');
    assert.equal(await component(org,0).locator('td').nth(2).locator('textarea').count(), 0, 'Missing ORG remains absent');
    assert.equal(await value(org,2,1).inputValue(), '', 'Short ORG has aligned empty unit');
    assert.equal(await component(org,0).locator('td[data-agreement="different"]').count(), 2);
    assert.equal(await component(org,1).locator('td[data-agreement]').count(), 0, 'Identical departments are not highlighted');
    assert.equal(await component(adr,3).locator('td[data-agreement]').count(), 0, 'Identical cities are not highlighted');

    // A real street conflict must not color the unrelated TYPE controls.
    // Individual differing components still get a strong value warning.
    const adrHeader = adr.locator('tr[data-merge-name="ADR"]');
    const email = group('EMAIL');
    assert.equal(await adrHeader.getAttribute('data-agreement'), 'different');
    assert.equal(await email.locator('tr[data-merge-name="EMAIL"]').getAttribute('data-agreement'), 'labels');
    assert.equal(await email.locator('.merge-variant-choice:visible').count(), 0);
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      const base = (await backgrounds(component(adr,3)))[0];
      const headerColors = await backgrounds(adrHeader);
      const streetColors = await backgrounds(component(adr,2));
      assert.deepEqual(headerColors.slice(0,2), [base,base], 'Address headers have no street-conflict tint');
      assert.notEqual(streetColors[0], base);
      assert.equal(streetColors[0], streetColors[1], 'Both disagreeing streets are highlighted');
      assert.equal(await adrHeader.locator('[data-param-review]').count(), 0, 'TYPE labels on distinct addresses are not competing metadata');
    }
    await page.emulateMedia({ colorScheme: 'light' });

    // WORK and PREF are independently retainable labels of the same email.
    assert.equal(await email.locator('.merge-include:visible').count(), 3);
    const emailResult = modal.locator('.merge-label-result').filter({hasText:'EMAIL · paul@example.org'});
    assert.deepEqual(await emailResult.locator('.merge-label-choice:checked').evaluateAll(inputs => inputs.map(i => i.value)), ['WORK','PREF']);
    await keep(email).first().uncheck();
    assert.ok(await keep(email).nth(1).isChecked(), 'Removing WORK must not toggle the PREF source');
    await keep(email).first().check();
    assert.ok(await keep(email).nth(1).isChecked(), 'Restoring WORK must not toggle the PREF source');

    // Native table rows align first input and subsequent components even
    // when an earlier component has list items or multiline text.
    for (const [g, count] of [[n,5],[adr,7],[org,3]]) {
      for (let i = 0; i < count; i++) {
        const tops = await component(g,i).locator('td').evaluateAll(cells => cells.flatMap(cell => {
          const input = cell.querySelector('textarea');
          return input ? [input.getBoundingClientRect().top] : [];
        }));
        assert.ok(tops.length >= 2 && Math.max(...tops) - Math.min(...tops) < 1, 'Component inputs align across cards');
      }
    }

    // Revealing an additional empty unit is a view operation, not an edit.
    await org.getByRole('button', {name:'+ Unit', exact:true}).click();
    assert.equal(await labels(org).then(items => items.length), 4);
    await modal.getByRole('button', { name:'Cancel', exact:true }).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(prompts, 0);
    await page.getByRole('button', { name:'Merge selected interactively' }).click();
    assert.deepEqual(await labels(org), ['Organization','Department','Unit 2']);

    assert.equal(await n.locator('.merge-include:checked').count(), 2);
    const nColors = await backgrounds(component(n,0));
    assert.equal(nColors[0], nColors[1], 'Identical retained names share a neutral fill');
    assert.notEqual(nColors[0], nColors[2], 'Rejected name components are tinted too');
    await value(n,0,0).fill('Maier; Jr., Test');
    assert.equal(await n.locator('.merge-include:checked').count(), 1, 'Editing a name component explicitly selects the resulting N');
    assert.ok(await keep(n).first().isChecked());
    assert.equal(await value(n,1,0,1).inputValue(), 'Max', 'Editing family name preserves other list items');
    assert.ok(await value(n,0,0).evaluate(el => el === document.activeElement), 'Input focus is retained during editing');

    await value(adr,2,1).fill('New Street, 12; Building\nRear');
    await keep(adr).first().uncheck();
    assert.equal(await adr.locator('.merge-include:checked').count(), 1);
    assert.equal(await component(adr,2).locator('td').first().getAttribute('class'), 'omitted omitted-value');
    const omittedHeader = await backgrounds(adrHeader);
    assert.notEqual(omittedHeader[0], omittedHeader[1], 'A deliberately omitted whole address is still tinted');
    assert.equal(await adr.locator('.merge-types').last().inputValue(), 'WORK, PREF');

    await org.getByRole('button', {name:'+ Unit', exact:true}).click();
    assert.deepEqual(await labels(org), ['Organization','Department','Unit 2','Unit 3']);
    await value(org,3,0).fill('North; West');
    await keep(org).last().uncheck();
    assert.equal(await org.locator('.merge-include:checked').count(), 1);

    // All subrows remain visible for N. Hiding/showing an otherwise
    // non-conflicting group counts it once and doesn't affect selections.
    const toggle = modal.locator('#merge-toggle-matching');
    await toggle.click();
    assert.ok(await component(n,4).isVisible());
    await toggle.click();
    assert.ok(await component(n,4).isVisible());
    await modal.getByRole('button', { name: 'Merge contacts', exact: true }).click();
    await page.locator('#tab-contacts').click();
    await page.getByRole('button', { name: 'Download cleaned VCF' }).click();
    const result = await page.evaluate(async () => {
      const exported = await window.__generatedVcf;
      return VCFCleaner.parseVCF(exported)[0].props;
    });
    const raw = name => result.filter(p => p.name === name).map(p => p.value);
    assert.deepEqual(raw('N'), [String.raw`Maier\; Jr.\, Test;Paul,Max;;Dr.;`]);
    assert.deepEqual(raw('ADR'), [String.raw`;;New Street\, 12\; Building\nRear;Dresden;Sachsen;01067;DE`]);
    assert.deepEqual(result.find(p => p.name === 'ADR').params, {TYPE:['WORK','PREF'],'X-CN':['Office']});
    assert.deepEqual(result.find(p => p.name === 'EMAIL').params, {TYPE:['WORK','PREF']});
    assert.deepEqual(raw('ORG'), [String.raw`Maier GmbH;Sales;Europe;North\; West`]);
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    await testOmittedComponents(page);
    assert.deepEqual(errors, []);
    assert.equal(prompts, 0);
    console.log('PASS aligned components, lists, export, and retained/omitted component highlights in light and dark modes');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
