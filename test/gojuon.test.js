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
const gojuonHtmlPath = path.join(repoRoot, 'utilities', 'gojuon', 'index.html');
const legacyJpDir = path.join(repoRoot, 'utilities', 'flashcards_jp');

describe('Gojuon utility extraction', () => {
  it('replaces utilities/flashcards_jp with utilities/gojuon/index.html containing a valid ES module script', () => {
    assert.equal(
      fs.existsSync(legacyJpDir),
      false,
      'legacy utilities/flashcards_jp directory should be removed',
    );
    assert.equal(
      fs.existsSync(gojuonHtmlPath),
      true,
      'utilities/gojuon/index.html should exist',
    );

    const html = fs.readFileSync(gojuonHtmlPath, 'utf8');
    const moduleCode = extractModuleScript(html, 'utilities/gojuon/index.html');
    assertValidModuleSyntax(moduleCode, 'gojuon-syntax-check');
  });

  it('bridges every inline HTML on* handler 1-to-1 onto window', () => {
    const html = fs.readFileSync(gojuonHtmlPath, 'utf8');
    const moduleCode = extractModuleScript(html, 'utilities/gojuon/index.html');
    assertInlineHandlersBridged(html, moduleCode, 'utilities/gojuon/index.html');
  });
});
