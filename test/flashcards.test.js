import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const flashcardsHtmlPath = path.join(repoRoot, 'utilities', 'flashcards', 'index.html');
const legacyEngDir = path.join(repoRoot, 'utilities', 'flashcards_eng');

function readFlashcardsHtml() {
  return fs.readFileSync(flashcardsHtmlPath, 'utf8');
}

function extractModuleScript(html) {
  const match = html.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, 'expected a <script type="module"> block in utilities/flashcards/index.html');
  return match[1];
}

describe('Unified multi-Deck Flashcard utility', () => {
  it('replaces utilities/flashcards_eng with utilities/flashcards/index.html containing a valid ES module script', () => {
    assert.equal(
      fs.existsSync(legacyEngDir),
      false,
      'legacy utilities/flashcards_eng directory should be removed'
    );
    assert.equal(
      fs.existsSync(flashcardsHtmlPath),
      true,
      'utilities/flashcards/index.html should exist'
    );

    const html = readFlashcardsHtml();
    const moduleCode = extractModuleScript(html);

    const tmpFile = path.join(os.tmpdir(), `flashcards-syntax-check-${process.pid}.mjs`);
    fs.writeFileSync(tmpFile, moduleCode, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('hydrates Multi-Deck Workspace with legacy migration, header Deck switcher, and Deck CRUD/settings controls', () => {
    const html = readFlashcardsHtml();
    const moduleCode = extractModuleScript(html);

    // Imports Workspace module (which composes Deck + handles legacy migration)
    assert.match(
      moduleCode,
      /import\s*\{[\s\S]*?\bcreateWorkspace\b[\s\S]*?\}\s*from\s*['"]\.\.\/shared\/workspace\.js['"]/
    );
    assert.match(
      moduleCode,
      /createWorkspace\s*\(\s*\{\s*storage:\s*localStorage\s*\}\s*\)/
    );

    // Header Deck switcher
    assert.ok(html.includes('id="deckSwitcher"'), 'expected main-header Deck switcher select');

    // Deck management & per-Deck settings controls in modal
    for (const id of [
      'deckNameInput',
      'deckLangSelect',
      'deckShowFrontPhonetic',
      'newDeckNameInput',
      'deckManagerList',
      'frontSpeakBtn',
      'sheetSourceSection',
      'pasteInput',
      'csvFileInput',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `expected element with id="${id}"`);
    }

    // Local import modes (append & replace)
    assert.ok(html.includes('value="append"'), 'expected append import mode radio');
    assert.ok(html.includes('value="replace"'), 'expected replace import mode radio');

    // Uses workspace CRUD methods
    for (const method of [
      'workspace.switchDeck(',
      'workspace.createDeck(',
      'workspace.renameDeck(',
      'workspace.deleteDeck(',
      'workspace.updateDeckSettings(',
      'workspace.importCardsToActiveDeck(',
    ]) {
      assert.ok(moduleCode.includes(method), `expected module to call ${method}`);
    }
  });

  it('wires multi-tab Sheet Source binding, JSONP sync, and optional Sheets API v4 tab discovery', () => {
    const html = readFlashcardsHtml();
    const moduleCode = extractModuleScript(html);

    // Imports parseSheetSource and fetchSheetTabs from shared workspace module
    assert.match(
      moduleCode,
      /import\s*\{[\s\S]*?\bparseSheetSource\b[\s\S]*?\bfetchSheetTabs\b[\s\S]*?\}\s*from\s*['"]\.\.\/shared\/workspace\.js['"]/
    );

    // Multi-tab Sheet Source inputs, validation error area, and Fetch All Tabs UI
    for (const id of [
      'githubUrlInput',
      'sheetTabNameInput',
      'sheetSourceError',
      'fetchAllTabsBtn',
      'sheetTabsApiHint',
      'sheetTabsPicker',
      'sheetTabsList',
      'addSelectedTabsBtn',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `expected element with id="${id}"`);
    }

    // Passes tabName into parseSheetSource for zero-key sheet=<tabName> binding
    assert.match(
      moduleCode,
      /parseSheetSource\s*\([^,]+,\s*\{\s*tabName\b/
    );

    // Syncs only the active Deck via workspace.syncActiveDeck with fetchText + fetchJsonp fallback
    assert.match(
      moduleCode,
      /workspace\.syncActiveDeck\s*\(\s*\{[\s\S]*?fetchText[\s\S]*?fetchJsonp[\s\S]*?\}\s*\)/
    );

    // Optional Sheets API v4 tab discovery reuses google_tts_api_key and registers Decks via addDecksFromSheetTabs
    assert.ok(moduleCode.includes('fetchSheetTabs('), 'expected fetchSheetTabs() call for optional tab discovery');
    assert.ok(
      moduleCode.includes('workspace.addDecksFromSheetTabs('),
      'expected workspace.addDecksFromSheetTabs() call to add selected tabs as independent Decks'
    );
  });

  it('wires unified adaptive multi-language TTS with per-Card detection, extractKanaReading, and bridges all inline HTML handlers onto window', () => {
    const html = readFlashcardsHtml();
    const moduleCode = extractModuleScript(html);

    // Adaptive TTS helpers from shared workspace module
    assert.ok(moduleCode.includes('resolveCardLanguage('), 'expected resolveCardLanguage usage for adaptive TTS');
    assert.ok(moduleCode.includes('extractKanaReading('), 'expected extractKanaReading usage for Japanese word pronunciation');
    assert.ok(moduleCode.includes('resolveDefaultShowFrontPhonetic('), 'expected resolveDefaultShowFrontPhonetic usage');

    // Preserved TTS controls & three-tier endpoints
    assert.ok(html.includes('id="ttsSpeedSlider"'), 'expected speech-rate slider');
    assert.ok(html.includes('id="ttsVoiceSelect"'), 'expected Google Cloud TTS voice selector');
    assert.ok(moduleCode.includes('texttospeech.googleapis.com/v1/text:synthesize'), 'expected Google Cloud TTS tier');
    assert.ok(moduleCode.includes('translate.googleapis.com/translate_tts'), 'expected Google Translate TTS fallback tier');
    assert.ok(moduleCode.includes('speechSynthesis'), 'expected browser SpeechSynthesis fallback tier');

    // Extract every inline HTML on* handler function name (e.g., onclick="foo(...)" -> foo)
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, '');
    const inlineHandlers = new Set();
    const handlerAttrRegex = /\bon[a-z]+\s*=\s*"([^"]+)"/gi;
    let attrMatch;
    while ((attrMatch = handlerAttrRegex.exec(htmlWithoutScripts)) !== null) {
      const expr = attrMatch[1].trim();
      const fnMatch = expr.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
      assert.ok(fnMatch, `expected inline handler "${expr}" to call a named function`);
      inlineHandlers.add(fnMatch[1]);
    }
    assert.ok(inlineHandlers.size > 0, 'expected inline HTML event handlers in utilities/flashcards/index.html');

    // Extract bridged handlers from Object.assign(window, { ... })
    const bridgeMatch = moduleCode.match(/Object\.assign\s*\(\s*window\s*,\s*\{([\s\S]*?)\}\s*\)/);
    assert.ok(bridgeMatch, 'expected Object.assign(window, { ... }) handler bridge');
    const bridgedHandlers = new Set(
      bridgeMatch[1]
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
    );

    for (const handlerName of inlineHandlers) {
      assert.ok(
        bridgedHandlers.has(handlerName),
        `inline HTML handler "${handlerName}" is not bridged onto window`
      );
    }
    for (const bridgedName of bridgedHandlers) {
      assert.ok(
        inlineHandlers.has(bridgedName),
        `bridged window handler "${bridgedName}" is not referenced by any inline HTML on* attribute`
      );
    }
  });
});
