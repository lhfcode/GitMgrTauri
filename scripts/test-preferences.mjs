import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/preferences.ts', import.meta.url), 'utf8');
const ctx = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, ctx);
const { normalizeUi, effectiveLanguage, shortcutAction, DEFAULT_SHORTCUTS, LIBRARY_VIEWS, APPEARANCE_PRESETS, isAppearancePreset } = ctx.exports;
const press = (keys, code, mods = {}) => shortcutAction(keys, { code, ctrlKey: true, ...mods });

test('legacy defaults survive and partial preferences do not mutate shared nested defaults', () => {
  const current = normalizeUi({ appearance: { theme: 'dark', zoom: 420 }, shortcuts: { palette: 'off' } });
  assert.equal(current.appearance.theme, 'dark');
  assert.equal(current.appearance.zoom, 100);
  assert.equal(current.shortcuts.settings, 'comma');
  assert.equal(current.closeToTray, 'tray');
  assert.equal(current.startHidden, false);
  current.appearance.font = 'mono';
  assert.equal(normalizeUi().appearance.font, 'system');
  assert.equal(normalizeUi({ appearance: { zoom: 115 } }).appearance.zoom, 115);
});

test('sidebar width defaults, rounds and clamps without affecting compact mode', () => {
  const load = width => normalizeUi({ appearance: { sidebarWidth: width, compactNav: true } }).appearance;
  assert.equal(normalizeUi().appearance.sidebarWidth, 208);
  for (const [input, width] of [[undefined, 208], [NaN, 208], [null, 208], ['250', 208], [140, 180], [290.7, 291], [900, 420]]) {
    assert.equal(load(input).sidebarWidth, width);
    assert.equal(load(input).compactNav, true);
  }
});

test('working copy list width defaults, rounds and clamps independently of the navigation width', () => {
  assert.equal(normalizeUi().projectListWidth, 288);
  for (const [input, width] of [[NaN, 288], [null, 288], ['350', 288], [160, 220], [349.8, 350], [800, 520]]) {
    const ui = normalizeUi({ projectListWidth: input, appearance: { sidebarWidth: 246 } });
    assert.equal(ui.projectListWidth, width);
    assert.equal(ui.appearance.sidebarWidth, 246);
  }
});

test('library layout defaults to list and preserves recognized saved modes', () => {
  assert.equal(normalizeUi().libraryView, 'list');
  for (const view of LIBRARY_VIEWS) {
    assert.equal(normalizeUi({ libraryView: view }).libraryView, view);
  }
  const unknown = normalizeUi({ libraryView: 'future-view', language: 'en' });
  assert.equal(unknown.libraryView, 'list');
  assert.equal(unknown.language, 'en');
});

test('language supports explicit overrides and follows Chinese locales', () => {
  assert.equal(effectiveLanguage('system', 'zh-TW'), 'zh');
  assert.equal(effectiveLanguage('system', 'en-US'), 'en');
  assert.equal(effectiveLanguage('en', 'zh-CN'), 'en');
});

test('default workbench shortcuts preserve both palette bindings and ignore modifiers and repeats', () => {
  assert.equal(press(DEFAULT_SHORTCUTS, 'KeyP'), 'palette');
  assert.equal(press(DEFAULT_SHORTCUTS, 'KeyK'), 'palette');
  assert.equal(press(DEFAULT_SHORTCUTS, 'Comma'), 'settings');
  assert.equal(press(DEFAULT_SHORTCUTS, 'Digit3'), 'acquire');
  assert.equal(press(DEFAULT_SHORTCUTS, 'KeyR', { shiftKey: true }), 'refresh');
  for (const mods of [{ ctrlKey: false }, { shiftKey: true }, { altKey: true }, { repeat: true }, { isComposing: true }, { defaultPrevented: true }]) {
    assert.equal(press(DEFAULT_SHORTCUTS, 'KeyP', mods), undefined);
  }
});

test('reassigned and disabled shortcuts replace defaults immediately', () => {
  const keys = { palette: 'k', settings: 'period', navigation: 'off', refresh: 'shift-u' };
  assert.equal(press(keys, 'KeyP'), undefined);
  assert.equal(press(keys, 'KeyK'), 'palette');
  assert.equal(press(keys, 'Comma'), undefined);
  assert.equal(press(keys, 'Period'), 'settings');
  assert.equal(press(keys, 'Digit2'), undefined);
  assert.equal(press(keys, 'KeyR', { shiftKey: true }), undefined);
  assert.equal(press(keys, 'KeyU', { shiftKey: true }), 'refresh');
});

test('appearance tuning normalizes opacity, text scale and only accepts hex colors', () => {
  const defaults = normalizeUi().appearance;
  assert.equal(defaults.pageOpacity, 90);
  assert.equal(defaults.panelOpacity, 100);
  assert.equal(defaults.controlOpacity, 100);
  assert.equal(defaults.fontScale, 100);
  assert.equal(defaults.panelColor, null);
  assert.equal(defaults.borderOpacity, 100);
  assert.equal(defaults.borderColor, null);
  const tuned = normalizeUi({ appearance: {
    pageOpacity: -5, panelOpacity: 52.5, controlOpacity: 101, fontScale: 160, zoom: 115,
    panelColor: '#AABBCC', borderOpacity: 34.5, borderColor: '#C0D6EE', textColor: 'transparent', mutedColor: '#62748e',
  } }).appearance;
  assert.equal(tuned.pageOpacity, 0);
  assert.equal(tuned.panelOpacity, 53);
  assert.equal(tuned.controlOpacity, 100);
  assert.equal(normalizeUi({ appearance: { controlOpacity: 0 } }).appearance.controlOpacity, 0);
  assert.equal(tuned.fontScale, 135);
  assert.equal(tuned.zoom, 115);
  assert.equal(tuned.panelColor, '#aabbcc');
  assert.equal(tuned.borderOpacity, 35);
  assert.equal(tuned.borderColor, '#c0d6ee');
  assert.equal(normalizeUi({ appearance: { borderOpacity: -1 } }).appearance.borderOpacity, 0);
  assert.equal(tuned.textColor, null);
  assert.equal(tuned.mutedColor, '#62748e');
  const invalid = normalizeUi({ appearance: {
    pageOpacity: '35', panelOpacity: NaN, controlOpacity: '60', fontScale: 20, panelColor: 'url(test.png)', borderOpacity: '40', borderColor: '#cde', mutedColor: '#fff',
  } }).appearance;
  assert.equal(invalid.pageOpacity, 90);
  assert.equal(invalid.panelOpacity, 100);
  assert.equal(invalid.controlOpacity, 100);
  assert.equal(invalid.fontScale, 85);
  assert.equal(invalid.panelColor, null);
  assert.equal(invalid.borderOpacity, 100);
  assert.equal(invalid.borderColor, null);
  assert.equal(invalid.mutedColor, null);
});

test('appearance presets are valid and do not alter theme, font family or interface zoom', () => {
  for (const preset of APPEARANCE_PRESETS) {
    const look = normalizeUi({ appearance: { ...preset.values, theme: 'dark', font: 'mono', zoom: 115 } }).appearance;
    assert.equal(look.theme, 'dark');
    assert.equal(look.font, 'mono');
    assert.equal(look.zoom, 115);
    assert.ok(isAppearancePreset(look, preset.values));
    assert.ok(!isAppearancePreset({ ...look, controlOpacity: look.controlOpacity - 1 }, preset.values));
    assert.ok(!isAppearancePreset({ ...look, textColor: '#ffffff' }, preset.values));
    assert.ok(!isAppearancePreset({ ...look, borderOpacity: look.borderOpacity - 1 }, preset.values));
    assert.ok(!isAppearancePreset({ ...look, borderColor: '#c0d6ee' }, preset.values));
  }
});

test('favorite commands default to an independent array and keep unique saved names', () => {
  const current = normalizeUi({ gitCommandFavorites: ['fetch', 'status', 'fetch', '', null] });
  assert.deepEqual(Array.from(current.gitCommandFavorites), ['fetch', 'status']);
  current.gitCommandFavorites.push('pull');
  assert.equal(normalizeUi().gitCommandFavorites.length, 0);
});
