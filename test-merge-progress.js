'use strict';

// Optional browser regression test. See README.md for Playwright setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const fixture = [
  ['Same Contact', 'same@example.org', 'Old note'],
  ['Same Contact', 'same@example.org', 'New note'],
  ['Different Person', 'other@example.org', 'Other note']
].map(([name, email, note]) => [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:' + name, 'EMAIL:' + email,
  'NOTE:' + note, 'END:VCARD'
].join('\r\n')).join('\r\n');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
    const errors = [];
    let prompts = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => { prompts++; await d.dismiss(); });
    await page.goto(pathToFileURL(path.join(__dirname, 'vcf-rensare.html')).href + '?lang=en');
    await page.locator('#file-input').setInputFiles({
      name: 'duplicates.vcf', mimeType: 'text/vcard', buffer: Buffer.from(fixture)
    });
    await page.locator('#tab-dupes').click();
    await page.getByRole('button', { name: 'Merge selected interactively' }).click();
    const modal = page.locator('#modal'), progress = modal.locator('#merge-progress');
    const before = await page.locator('#stats').innerText();
    const fn = modal.locator('tr[data-merge-name="FN"]');
    await modal.locator('#merge-toggle-matching').click();
    // Open a dirty draft so cancellation protection is also exercised.
    await fn.locator('.merge-value').first().fill('Corrected Contact');

    await page.evaluate(() => {
      // Observe real animation frames while the old list is still displayed.
      // Inject one render failure to verify that retrying cannot duplicate
      // the result or discard the user's draft.
      window.__progressFrames = [];
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => raf(timestamp => {
        const status = document.getElementById('merge-progress');
        if (status && !status.hidden) {
          window.__progressFrames.push({
            text: status.innerText.trim(),
            visible: status.getBoundingClientRect().height > 0,
            stats: document.getElementById('stats').textContent
          });
        }
        callback(timestamp);
      });
      const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      let failOnce = true;
      Object.defineProperty(Element.prototype, 'innerHTML', {
        configurable: true, enumerable: html.enumerable, get: html.get,
        set(value) {
          if (failOnce && this.id === 'view' && !document.getElementById('merge-progress')?.hidden) {
            failOnce = false;
            throw new Error('Simulated one-time list refresh failure');
          }
          html.set.call(this, value);
        }
      });
    });

    async function submitAndInspect() {
      const immediate = await page.evaluate(() => {
        const form = document.getElementById('merge-form');
        const modal = document.getElementById('modal');
        const progress = document.getElementById('merge-progress');
        document.getElementById('merge-submit').click();
        const result = {
          editorHidden: form.closest('.merge-modal').hidden,
          progressVisible: !progress.hidden && progress.getBoundingClientRect().height > 0,
          text: progress.innerText.trim(),
          focused: document.activeElement === progress,
          backgroundLocked: document.querySelector('main').inert,
          stats: document.getElementById('stats').textContent,
          animated: getComputedStyle(progress.querySelector('.merge-spinner')).animationName !== 'none'
        };
        // A second submit, Escape and backdrop click in the same event-loop
        // turn must not commit again or discard the draft.
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        modal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        result.stillWorking = modal.classList.contains('open') && !progress.hidden;
        return result;
      });
      assert.equal(immediate.text, 'Merging contacts…');
      assert.ok(immediate.editorHidden && immediate.progressVisible && immediate.focused);
      assert.ok(immediate.backgroundLocked && immediate.stillWorking);
      assert.equal(immediate.stats, before, 'Progress must appear before the old list is rebuilt');
      return immediate;
    }

    assert.ok((await submitAndInspect()).animated, 'Progress spinner animates normally');
    await progress.waitFor({ state: 'hidden' });
    assert.ok(await modal.isVisible(), 'A failed list refresh restores the draft');
    assert.equal(await fn.locator('.merge-value').first().inputValue(), 'Corrected Contact');
    assert.equal(await page.locator('#stats').innerText(), before);
    assert.equal(await page.locator('#badge-trash').innerText(), '0');
    assert.equal(await page.locator('#badge-dupes').innerText(), '1');
    assert.match(await page.locator('#toast').innerText(), /Could not complete the merge/);
    assert.ok(await modal.locator('#merge-submit').evaluate(el => el === document.activeElement));
    const failedFrames = await page.evaluate(() => window.__progressFrames);
    assert.ok(failedFrames.some(f => f.visible && f.stats === before && f.text === 'Merging contacts…'),
      'At least one real animation frame showed progress before the list refresh');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => { window.__progressFrames = []; });
    assert.ok(!(await submitAndInspect()).animated, 'Reduced motion disables animation, but keeps the text');
    await modal.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#badge-trash').innerText(), '2', 'Only the two original contacts were trashed');
    assert.equal(await page.locator('#badge-dupes').innerText(), '0');
    assert.match(await page.locator('#toast').innerText(), /Merged 2 cards/);
    assert.ok(await page.evaluate(() => !document.querySelector('main').inert &&
      !document.documentElement.classList.contains('modal-open')));
    assert.ok((await page.evaluate(() => window.__progressFrames)).some(f => f.visible && f.stats === before));
    await page.locator('#tab-contacts').click();
    assert.match(await page.locator('#view').innerText(), /Corrected Contact/);
    assert.match(await page.locator('#view').innerText(), /Different Person/);
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 2);
    assert.equal(prompts, 0, 'No discard prompt during an accepted merge');
    assert.deepEqual(errors, []);
    console.log('PASS immediate merge progress paint, single commit, failure recovery and reduced motion');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
