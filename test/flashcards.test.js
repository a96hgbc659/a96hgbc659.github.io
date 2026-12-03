import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractModuleScript,
  assertValidModuleSyntax,
  assertInlineHandlersBridged,
} from './helpers/page-checks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const flashcardsHtmlPath = path.join(repoRoot, 'utilities', 'flashcards', 'index.html');
const legacyEngDir = path.join(repoRoot, 'utilities', 'flashcards_eng');

describe('Unified multi-Deck Flashcard utility', () => {
  it('replaces utilities/flashcards_eng with utilities/flashcards/index.html containing a valid ES module script', () => {
    assert.equal(
      fs.existsSync(legacyEngDir),
      false,
      'legacy utilities/flashcards_eng directory should be removed',
    );
    assert.equal(
      fs.existsSync(flashcardsHtmlPath),
      true,
      'utilities/flashcards/index.html should exist',
    );

    const html = fs.readFileSync(flashcardsHtmlPath, 'utf8');
    const moduleCode = extractModuleScript(html, 'utilities/flashcards/index.html');
    assertValidModuleSyntax(moduleCode, 'flashcards-syntax-check');
  });

  it('bridges every inline HTML on* handler 1-to-1 onto window', () => {
    const html = fs.readFileSync(flashcardsHtmlPath, 'utf8');
    const moduleCode = extractModuleScript(html, 'utilities/flashcards/index.html');
    assertInlineHandlersBridged(html, moduleCode, 'utilities/flashcards/index.html');
  });
});
