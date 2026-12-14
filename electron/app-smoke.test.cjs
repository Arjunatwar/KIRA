'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appRoot = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(appRoot, relativePath), 'utf8');

describe('desktop app release smoke checks', () => {
  it('has a runnable Electron entry point and a mounted renderer', () => {
    const pkg = JSON.parse(read('package.json'));
    const html = read('dist/index.html');
    assert.equal(pkg.main, 'electron/main.cjs');
    assert.match(html, /<div id="root"><\/div>/);
    assert.ok(fs.existsSync(path.join(appRoot, pkg.main)));
    assert.ok(fs.existsSync(path.join(appRoot, 'dist/server.cjs')));
  });

  it('connects the performance profile UI to hardware detection', () => {
    const main = read('electron/main.cjs');
    const preload = read('electron/preload.cjs');
    const html = read('dist/index.html');
    const profileUiPath = fs.existsSync(path.join(appRoot, 'dist/assets/performance-profile-ui.js'))
      ? 'dist/assets/performance-profile-ui.js'
      : 'dist/assets/protocol1-dashboard.js';
    const profileUi = read(profileUiPath);
    assert.match(main, /graphics:get-hardware/);
    assert.match(preload, /getGraphicsHardware/);
    assert.match(html, /performance-profile|protocol1-dashboard/);
    assert.match(profileUi, /data-open-profile|performance profile/i);
    for (const mode of ['auto', 'low', 'balanced', 'high']) assert.match(profileUi, new RegExp(mode, 'i'));
  });

  it('applies the selected or detected graphics budget to the desktop companion', () => {
    const preload = read('electron/preload.cjs');
    const budgetHelper = require('./companion-render-budget.cjs');
    const companion = read('dist/assets/CompanionApp-DrNO8jo_.js');
    assert.match(preload, /getCompanionRenderBudget/);
    assert.match(companion, /getGraphicsHardware/);
    assert.match(companion, /getCompanionRenderBudget/);
    assert.match(companion, /targetFps=budget\.fps,o\.setFrameRateCap\(budget\.fps\)/);
    assert.match(companion, /maxPixelRatio=Math\.min\(budget\.maxPixelRatio/);
    assert.doesNotMatch(companion, /targetFps=60,o\.setFrameRateCap\(60\)/);
    assert.deepEqual(budgetHelper.getCompanionRenderBudget('auto', 'low'), { profile: 'low', fps: 30, maxPixelRatio: 0.72 });
    assert.deepEqual(budgetHelper.getCompanionRenderBudget('auto', 'balanced'), { profile: 'balanced', fps: 45, maxPixelRatio: 0.9 });
    assert.deepEqual(budgetHelper.getCompanionRenderBudget('high', 'low'), { profile: 'high', fps: 60, maxPixelRatio: 1 });
  });

  it('includes the repeatable local check command', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.equal(pkg.scripts?.test, 'node --test electron/*.test.cjs');
    assert.match(read('TESTING.md'), /npm test/);
    assert.match(read('TESTING.md'), /do not imitate real/i);
  });
});
