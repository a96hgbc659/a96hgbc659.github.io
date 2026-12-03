import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const linksHtmlPath = path.join(repoRoot, 'links', 'index.html');

function walkFiles(dir, ignoreDirs = new Set(['.git', 'node_modules', 'test', 'docs', '.agents'])) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, ignoreDirs));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Site navigation links', () => {
  it('links cleanly to the unified Flashcards and dedicated Gojuon utilities in links/index.html', () => {
    const html = fs.readFileSync(linksHtmlPath, 'utf8');

    assert.match(
      html,
      /href="\.\.\/utilities\/flashcards\/(?:index\.html)?"/,
      'expected links/index.html to link to ../utilities/flashcards/'
    );
    assert.match(
      html,
      /href="\.\.\/utilities\/gojuon\/(?:index\.html)?"/,
      'expected links/index.html to link to ../utilities/gojuon/'
    );

    assert.equal(
      fs.existsSync(path.join(repoRoot, 'utilities', 'flashcards', 'index.html')),
      true,
      'expected utilities/flashcards/index.html target to exist'
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'utilities', 'gojuon', 'index.html')),
      true,
      'expected utilities/gojuon/index.html target to exist'
    );
  });

  it('has zero remaining references to removed legacy flashcard directories across site files', () => {
    const siteFiles = walkFiles(repoRoot);
    const offenders = [];

    for (const filePath of siteFiles) {
      const ext = path.extname(filePath).toLowerCase();
      if (!['.html', '.js', '.mjs', '.css', '.json', '.md'].includes(ext)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      if (/flashcards_eng|flashcards_jp/.test(content)) {
        offenders.push(path.relative(repoRoot, filePath));
      }
    }

    assert.deepEqual(
      offenders,
      [],
      `unexpected legacy flashcard references in: ${offenders.join(', ')}`
    );
  });
});
