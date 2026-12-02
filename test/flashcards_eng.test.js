import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const htmlPath = resolve(__dirname, '../utilities/flashcards_eng/index.html');
const html = readFileSync(htmlPath, 'utf8');

function extractModuleScripts(source) {
  const matches = [];
  const regex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(source)) !== null) {
    const attrs = match[1];
    const body = match[2];
    if (/\btype\s*=\s*["']module["']/i.test(attrs)) {
      matches.push(body);
    }
  }
  return matches;
}

function extractInlineHandlerNames(source) {
  // Strip <script> blocks so we only inspect HTML attributes
  const markupOnly = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const handlerNames = new Set();
  const attrRegex = /\bon[a-z]+\s*=\s*"([^"]*)"/gi;
  let match;
  while ((match = attrRegex.exec(markupOnly)) !== null) {
    const expr = match[1];
    const callRegex = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
    let callMatch;
    while ((callMatch = callRegex.exec(expr)) !== null) {
      const fnName = callMatch[1];
      // Skip built-in global method calls like document.getElementById(...)
      const prefix = expr.slice(0, callMatch.index);
      if (/\.\s*$/.test(prefix)) continue;
      handlerNames.add(fnName);
    }
  }
  return [...handlerNames].sort();
}

describe('English flashcards HTML adapter', () => {
  it('loads the shared Deck ES module and parses cleanly as valid ESM', () => {
    const moduleScripts = extractModuleScripts(html);
    assert.equal(moduleScripts.length, 1, 'expected exactly one <script type="module"> block');

    const scriptBody = moduleScripts[0];
    assert.match(
      scriptBody,
      /import\s*\{[^}]*\bcreateDeck\b[^}]*\}\s*from\s*['"]\.\.\/shared\/deck\.js['"]/,
      'expected module script to import createDeck from ../shared/deck.js',
    );

    assert.doesNotThrow(() => {
      execFileSync(process.execPath, ['--input-type=module', '--check'], {
        input: scriptBody,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }, 'module script must parse without syntax errors');
  });

  it('bridges every inline HTML event handler onto window', () => {
    const moduleScripts = extractModuleScripts(html);
    assert.equal(moduleScripts.length, 1, 'expected a module script');
    const scriptBody = moduleScripts[0];

    const inlineHandlers = extractInlineHandlerNames(html);
    assert.ok(inlineHandlers.length > 0, 'expected inline HTML handlers to exist');

    const assignMatch = scriptBody.match(/Object\.assign\(\s*window\s*,\s*\{([\s\S]*?)\}\s*\)/);
    assert.ok(assignMatch, 'expected Object.assign(window, { ... }) handler bridge');

    const boundBlock = assignMatch[1];
    const missing = inlineHandlers.filter((name) => {
      const pattern = new RegExp(`\\b${name}\\b`);
      return !pattern.test(boundBlock);
    });

    assert.deepEqual(missing, [], `missing window bindings for inline handlers: ${missing.join(', ')}`);
  });

  it('preserves existing localStorage keys and removes duplicated deck state logic', () => {
    const moduleScripts = extractModuleScripts(html);
    assert.equal(moduleScripts.length, 1, 'expected a module script');
    const scriptBody = moduleScripts[0];

    assert.match(scriptBody, /['"]toeic_pure_vocab_list['"]/);
    assert.match(scriptBody, /['"]toeic_cards_mastered['"]/);
    assert.match(scriptBody, /['"]toeic_cards_review['"]/);

    for (const legacySymbol of [
      'allVocab',
      'masteredSet',
      'reviewSet',
      'displayedIndices',
      'updateFilterList',
      'shuffleArray',
    ]) {
      assert.doesNotMatch(
        scriptBody,
        new RegExp(`\\b${legacySymbol}\\b`),
        `expected duplicated deck symbol "${legacySymbol}" to be removed`,
      );
    }
  });
});
