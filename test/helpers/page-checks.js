import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function extractModuleScript(html, pageLabel = 'page') {
  const match = html.match(/<script\s+type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, `expected a <script type="module"> block in ${pageLabel}`);
  return match[1];
}

export function assertValidModuleSyntax(moduleCode, prefix = 'module-syntax-check') {
  const tmpFile = path.join(os.tmpdir(), `${prefix}-${process.pid}-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, moduleCode, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

export function assertInlineHandlersBridged(html, moduleCode, pageLabel = 'page') {
  const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, '');
  const inlineHandlers = new Set();
  const handlerAttrRegex = /\bon[a-z]+\s*=\s*"([^"]+)"/gi;
  let attrMatch;
  while ((attrMatch = handlerAttrRegex.exec(htmlWithoutScripts)) !== null) {
    const expr = attrMatch[1].trim();
    const fnMatch = expr.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    assert.ok(fnMatch, `expected inline handler "${expr}" in ${pageLabel} to call a named function`);
    inlineHandlers.add(fnMatch[1]);
  }
  assert.ok(inlineHandlers.size > 0, `expected inline HTML event handlers in ${pageLabel}`);

  const bridgeMatch = moduleCode.match(/Object\.assign\s*\(\s*window\s*,\s*\{([\s\S]*?)\}\s*\)/);
  assert.ok(bridgeMatch, `expected Object.assign(window, { ... }) handler bridge in ${pageLabel}`);
  const bridgedHandlers = new Set(
    bridgeMatch[1]
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  );

  for (const handlerName of inlineHandlers) {
    assert.ok(
      bridgedHandlers.has(handlerName),
      `inline HTML handler "${handlerName}" in ${pageLabel} is not bridged onto window`,
    );
  }
  for (const bridgedName of bridgedHandlers) {
    assert.ok(
      inlineHandlers.has(bridgedName),
      `bridged window handler "${bridgedName}" in ${pageLabel} is not referenced by any inline HTML on* attribute`,
    );
  }
}
