import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const gojuonHtmlPath = path.join(repoRoot, 'utilities', 'gojuon', 'index.html');
const legacyJpDir = path.join(repoRoot, 'utilities', 'flashcards_jp');

function readGojuonHtml() {
  return fs.readFileSync(gojuonHtmlPath, 'utf8');
}

function extractModuleScript(html) {
  const match = html.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, 'expected a <script type="module"> block in utilities/gojuon/index.html');
  return match[1];
}

describe('Gojuon utility extraction', () => {
  it('replaces utilities/flashcards_jp with utilities/gojuon/index.html containing a valid ES module script', () => {
    assert.equal(fs.existsSync(legacyJpDir), false, 'legacy utilities/flashcards_jp directory should be removed');
    assert.equal(fs.existsSync(gojuonHtmlPath), true, 'utilities/gojuon/index.html should exist');

    const html = readGojuonHtml();
    const moduleCode = extractModuleScript(html);

    const tmpFile = path.join(os.tmpdir(), `gojuon-syntax-check-${process.pid}.mjs`);
    fs.writeFileSync(tmpFile, moduleCode, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('removes all Japanese vocabulary mode UI, storage keys, and CSV/Google Sheets sync flows', () => {
    const html = readGojuonHtml();

    const forbiddenVocabTokens = [
      // Legacy vocabulary localStorage keys
      'jp_flashcard_mode',
      'jp_vocab_list',
      'jp_vocab_mastered',
      'jp_vocab_review',
      'jp_vocab_sheet_url',
      // Mode switcher & vocabulary UI ids/classes
      'mode-switcher',
      'modeTabKana',
      'modeTabVocab',
      'vocabControlsSection',
      'vocabFrontCenter',
      'vocabBackWrapper',
      'emptyBtnGroup',
      // Vocabulary Deck, sync, and CSV/Sheets import/export logic
      'vocabDeck',
      'switchAppMode',
      'fetchVocabularyFile',
      'parseCSVText',
      'exportVocabCSV',
      'downloadTemplateCsv',
      'clearAllVocab',
      'processImport',
      'syncFromSource',
      'gviz/tq'
    ];

    for (const token of forbiddenVocabTokens) {
      assert.equal(
        html.includes(token),
        false,
        `expected utilities/gojuon/index.html not to contain removed vocabulary token "${token}"`
      );
    }
  });

  it('preserves shared Deck wiring, Gojuon progress/TTS keys, kana toggles, and bridges all inline HTML handlers onto window', () => {
    const html = readGojuonHtml();
    const moduleCode = extractModuleScript(html);

    // Shared Deck ES module import & setCards wiring
    assert.match(moduleCode, /import\s*\{\s*createDeck\s*\}\s*from\s*['"]\.\.\/shared\/deck\.js['"]/);
    assert.match(moduleCode, /kanaDeck\.setCards\s*\(/);

    // Preserved localStorage keys (zero data loss)
    for (const key of ['jp_cards_mastered', 'jp_cards_review', 'google_tts_api_key', 'google_tts_voice_jp', 'theme']) {
      assert.ok(moduleCode.includes(`'${key}'`), `expected module to preserve storage key "${key}"`);
    }

    // Kana toggles & Japanese TTS
    for (const toggleVal of ['hira', 'kata', 'seion', 'dakuon', 'yoon']) {
      assert.ok(html.includes(`data-val="${toggleVal}"`), `expected kana toggle button for "${toggleVal}"`);
    }
    assert.ok(moduleCode.includes('ja-JP'), 'expected Japanese TTS language code ja-JP');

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
    assert.ok(inlineHandlers.size > 0, 'expected inline HTML event handlers in utilities/gojuon/index.html');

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
