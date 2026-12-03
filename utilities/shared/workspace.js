/**
 * Pure, in-process Multi-Deck Workspace and Sheet Source ES Module.
 * Composes utilities/shared/deck.js with zero external dependencies and
 * no references to browser globals (DOM, storage, or network).
 */

import { createDeck as createCoreDeck } from './deck.js';

export const WORKSPACE_STORAGE_KEY = 'flashcards_workspace_v1';

export const LEGACY_STORAGE_KEYS = Object.freeze({
  english: Object.freeze({
    cards: 'toeic_pure_vocab_list',
    mastered: 'toeic_cards_mastered',
    review: 'toeic_cards_review',
    sheetUrl: 'toeic_github_url',
  }),
  japanese: Object.freeze({
    cards: 'jp_vocab_list',
    mastered: 'jp_vocab_mastered',
    review: 'jp_vocab_review',
    sheetUrl: 'jp_vocab_sheet_url',
  }),
});

export function getCardKey(card) {
  return String(card?.word ?? '').trim().toLowerCase();
}

const JAPANESE_OR_CJK_RE = /[\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]/;
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;

export function detectTextLanguage(text) {
  return JAPANESE_OR_CJK_RE.test(String(text ?? '')) ? 'ja' : 'en';
}

export function resolveCardLanguage(card, deckLanguage = 'auto') {
  const override = String(deckLanguage ?? 'auto').trim();
  if (override && override !== 'auto') {
    return override;
  }
  if (typeof card === 'string') {
    return detectTextLanguage(card);
  }
  return detectTextLanguage(card?.word || card?.phonetic || '');
}

export function resolveDefaultShowFrontPhonetic(language) {
  return String(language ?? 'auto').trim() !== 'ja';
}

export function extractKanaReading(word, phonetic) {
  const fallback = String(word ?? '');
  if (!phonetic) return fallback;
  const stripped = String(phonetic).replace(/[\[\]()（）]/g, '');
  for (const segment of stripped.split('/')) {
    const trimmed = segment.trim();
    if (KANA_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

function isHeaderRow(firstCell) {
  const val = String(firstCell ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase();
  return (
    val.includes('單字') ||
    val.includes('単語') ||
    val === 'word' ||
    val.includes('(word)') ||
    val === 'vocabulary'
  );
}

function tokensToCard(tokens) {
  const word = String(tokens[0] ?? '').trim();
  if (tokens.length < 2 || !word) return null;
  return {
    word,
    phonetic: String(tokens[1] ?? '').trim(),
    pos: String(tokens[2] ?? '').trim(),
    meaning: String(tokens[3] ?? '').trim(),
    example: String(tokens[4] ?? '').trim(),
    example_zh: String(tokens[5] ?? '').trim(),
    related: String(tokens[6] ?? '').trim(),
    tag: String(tokens[7] ?? '').trim() || 'Imported',
  };
}

function parseCsvLine(line) {
  const tokens = [];
  let insideQuote = false;
  let token = '';

  for (let j = 0; j < line.length; j += 1) {
    const c = line[j];
    if (c === '"') {
      if (insideQuote && line[j + 1] === '"') {
        token += '"';
        j += 1;
      } else {
        insideQuote = !insideQuote;
      }
    } else if (c === ',' && !insideQuote) {
      tokens.push(token.trim());
      token = '';
    } else {
      token += c;
    }
  }
  tokens.push(token.trim());
  return tokens;
}

export function parseDelimitedCards(text) {
  const cleanedText = String(text ?? '').replace(/^\uFEFF/, '');
  const lines = cleanedText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const results = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const tokens = line.includes('\t')
      ? line.split('\t').map((t) => t.trim().replace(/^"|"$/g, ''))
      : parseCsvLine(line);

    if (i === 0 && isHeaderRow(tokens[0])) {
      continue;
    }

    const card = tokensToCard(tokens);
    if (card) {
      results.push(card);
    }
  }

  return results;
}

export function parseGvizTableCards(gvizResponse) {
  if (!gvizResponse || gvizResponse.status === 'error' || !gvizResponse.table) {
    const msg =
      gvizResponse?.errors?.[0]?.detailed_message ||
      'Google Sheets returned an error. Ensure sharing is set to "Anyone with the link can view".';
    throw new Error(msg);
  }

  const { table } = gvizResponse;
  const rows = [];

  const colLabels = (table.cols || []).map((col) =>
    col && col.label ? String(col.label).trim() : '',
  );
  const nonEmptyLabels = colLabels.filter(Boolean);
  if (nonEmptyLabels.length >= 2 && !isHeaderRow(colLabels[0])) {
    rows.push(colLabels);
  }

  for (const row of table.rows || []) {
    if (!row || !Array.isArray(row.c)) continue;
    const cells = row.c.map((cell) => {
      if (!cell) return '';
      if (cell.f !== undefined && cell.f !== null) return String(cell.f).trim();
      if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
      return '';
    });
    if (cells.length >= 2 && cells[0].length > 0) {
      rows.push(cells);
    }
  }

  const parsed = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (i === 0 && isHeaderRow(rows[i][0])) continue;
    const card = tokensToCard(rows[i]);
    if (card) {
      parsed.push(card);
    }
  }
  return parsed;
}

const PUBLISHED_SHEET_RE =
  /docs\.google\.com\/(?:a\/[^/]+\/)?spreadsheets\/(?:u\/\d+\/)?d\/e\/([a-zA-Z0-9-_]+)/;
const STANDARD_SHEET_RE =
  /docs\.google\.com\/(?:a\/[^/]+\/)?spreadsheets\/(?:u\/\d+\/)?d\/(?!e\/)([a-zA-Z0-9-_]+)/;

function assertPublishedSourceHasNoTabName(tabName) {
  if (tabName) {
    throw new Error(
      'Published Google Sheets (/d/e/) links do not support tab names (sheet=). Provide a gid instead or use a standard /spreadsheets/d/<id>/ link.',
    );
  }
}

export function parseSheetSource(rawUrl, { tabName = '', gid = '' } = {}) {
  const url = String(rawUrl ?? '').trim();
  if (!url) return null;

  const urlGidMatch = url.match(/[#?&]gid=(\d+)/);
  const urlSheetMatch = url.match(/[?&]sheet=([^&#]+)/);
  const resolvedGid = String(gid ?? '').trim() || (urlGidMatch ? urlGidMatch[1] : null);
  const resolvedTabName =
    String(tabName ?? '').trim() ||
    (urlSheetMatch ? decodeURIComponent(urlSheetMatch[1]).trim() : null);

  const pubMatch = url.match(PUBLISHED_SHEET_RE);
  if (pubMatch) {
    assertPublishedSourceHasNoTabName(resolvedTabName);
    return {
      type: 'published',
      url,
      pubId: pubMatch[1],
      tabName: null,
      gid: resolvedGid || null,
    };
  }

  const stdMatch = url.match(STANDARD_SHEET_RE);
  if (stdMatch) {
    return {
      type: 'standard',
      url,
      spreadsheetId: stdMatch[1],
      tabName: resolvedTabName || null,
      gid: resolvedTabName ? null : resolvedGid || '0',
    };
  }

  return {
    type: 'direct',
    url,
  };
}

export function isSheetTabBound(decks, spreadsheetId, tab) {
  if (!Array.isArray(decks) || !spreadsheetId || !tab) return false;
  const targetGid =
    tab.gid != null && String(tab.gid).trim() !== '' ? String(tab.gid).trim() : null;
  const targetTitle = String(tab.title ?? '').trim().toLowerCase();

  return decks.some((deckOrEntry) => {
    const src = deckOrEntry?.sheetSource;
    if (!src || src.type !== 'standard' || src.spreadsheetId !== spreadsheetId) {
      return false;
    }
    const existingTabName = String(src.tabName ?? '').trim().toLowerCase();
    if (existingTabName) {
      return Boolean(targetTitle) && existingTabName === targetTitle;
    }
    return targetGid !== null && src.gid != null && String(src.gid).trim() === targetGid;
  });
}

export function buildSheetCsvUrl(sheetSource) {
  if (!sheetSource || !sheetSource.type) {
    throw new Error('A valid Sheet Source is required.');
  }

  if (sheetSource.type === 'standard') {
    const id = encodeURIComponent(sheetSource.spreadsheetId);
    if (sheetSource.tabName) {
      return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetSource.tabName)}`;
    }
    return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(sheetSource.gid || '0')}`;
  }

  if (sheetSource.type === 'published') {
    assertPublishedSourceHasNoTabName(sheetSource.tabName);
    const gidPart = sheetSource.gid
      ? `&gid=${encodeURIComponent(sheetSource.gid)}&single=true`
      : '';
    return `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(sheetSource.pubId)}/pub?output=csv${gidPart}`;
  }

  return sheetSource.url;
}

export function buildSheetJsonpUrl(sheetSource, callbackName) {
  if (!sheetSource || sheetSource.type !== 'standard') {
    return null;
  }
  const id = encodeURIComponent(sheetSource.spreadsheetId);
  const cb = encodeURIComponent(callbackName);
  if (sheetSource.tabName) {
    return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?sheet=${encodeURIComponent(sheetSource.tabName)}&tqx=responseHandler:${cb}`;
  }
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?gid=${encodeURIComponent(sheetSource.gid || '0')}&tqx=responseHandler:${cb}`;
}

export function buildSheetsApiTabsUrl(sheetSourceOrUrl, apiKey) {
  const key = String(apiKey ?? '').trim();
  if (!key) {
    throw new Error('A Google Cloud API key is required to fetch all tabs.');
  }
  const source =
    typeof sheetSourceOrUrl === 'string'
      ? parseSheetSource(sheetSourceOrUrl)
      : sheetSourceOrUrl;
  if (!source || source.type !== 'standard' || !source.spreadsheetId) {
    throw new Error(
      'Fetching all tabs requires a standard Google Sheets (/spreadsheets/d/<id>/) link.',
    );
  }
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(source.spreadsheetId)}?fields=sheets.properties(sheetId,title)&key=${encodeURIComponent(key)}`;
}

export function parseSheetsApiTabs(payload) {
  if (!payload || payload.error) {
    const msg = payload?.error?.message || 'Google Sheets API v4 returned an error.';
    throw new Error(msg);
  }
  if (!Array.isArray(payload.sheets)) {
    throw new Error('Unexpected Google Sheets API v4 response: missing sheets list.');
  }
  return payload.sheets
    .filter((sheet) => sheet && sheet.properties && sheet.properties.title != null)
    .map((sheet) => ({
      title: String(sheet.properties.title),
      gid: String(sheet.properties.sheetId ?? '0'),
    }));
}

function isHtmlPayload(text) {
  const trimmed = String(text ?? '').trim();
  return (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML') ||
    trimmed.includes('og:type content=Google Docs')
  );
}

export async function fetchSheetCards(sheetSource, { fetchText, fetchJsonp } = {}) {
  if (!sheetSource) {
    throw new Error('A valid Sheet Source is required.');
  }
  if (typeof fetchText !== 'function') {
    throw new TypeError('fetchSheetCards requires a fetchText function');
  }

  const csvUrl = buildSheetCsvUrl(sheetSource);
  let directError = null;

  try {
    const csvText = await fetchText(csvUrl);
    if (isHtmlPayload(csvText)) {
      throw new Error(
        'Fetched content is an HTML page instead of CSV data. Ensure Google Sheets sharing is set to "Anyone with the link can view".',
      );
    }
    return parseDelimitedCards(csvText);
  } catch (err) {
    directError = err;
    if (sheetSource.type === 'standard' && typeof fetchJsonp === 'function') {
      const gvizPayload = await fetchJsonp((callbackName) =>
        buildSheetJsonpUrl(sheetSource, callbackName),
      );
      return parseGvizTableCards(gvizPayload);
    }
  }

  throw directError;
}

export async function fetchSheetTabs(sheetSourceOrUrl, apiKey, { fetchJson } = {}) {
  if (typeof fetchJson !== 'function') {
    throw new TypeError('fetchSheetTabs requires a fetchJson function');
  }
  const url = buildSheetsApiTabsUrl(sheetSourceOrUrl, apiKey);
  const payload = await fetchJson(url);
  return parseSheetsApiTabs(payload);
}

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function cloneSheetSource(source) {
  return source ? { ...source } : null;
}

function normalizeSheetSourceInput(input) {
  if (input == null || input === '') return null;
  if (typeof input === 'string') return parseSheetSource(input);
  if (typeof input === 'object') {
    if (input.type === 'standard' || input.type === 'published' || input.type === 'direct') {
      if (input.type === 'published') {
        assertPublishedSourceHasNoTabName(input.tabName);
      }
      return { ...input };
    }
    if (input.url) {
      return parseSheetSource(input.url, {
        tabName: input.tabName ?? '',
        gid: input.gid ?? '',
      });
    }
  }
  return null;
}

function normalizeLegacyKeys(rawKeys) {
  if (!Array.isArray(rawKeys)) return [];
  const normalized = [];
  const seen = new Set();
  for (const rawKey of rawKeys) {
    const key = String(rawKey ?? '').trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      normalized.push(key);
    }
  }
  return normalized;
}

function createDefaultIdGenerator() {
  let counter = 0;
  return () => {
    counter += 1;
    return `deck_${Date.now().toString(36)}_${counter}`;
  };
}

export function createWorkspace({
  storage = null,
  random = Math.random,
  createId = createDefaultIdGenerator(),
} = {}) {
  const entries = [];
  let activeDeckId = null;

  function makeEntry({
    id,
    name,
    cards = [],
    mastered = [],
    review = [],
    sheetSource = null,
    language = 'auto',
    showFrontPhonetic,
  }) {
    const resolvedLanguage = String(language ?? 'auto').trim() || 'auto';
    const resolvedShowFront =
      typeof showFrontPhonetic === 'boolean'
        ? showFrontPhonetic
        : resolveDefaultShowFrontPhonetic(resolvedLanguage);
    return {
      id: id ? String(id) : String(createId()),
      name: String(name ?? '').trim() || 'Untitled Deck',
      language: resolvedLanguage,
      showFrontPhonetic: resolvedShowFront,
      sheetSource: normalizeSheetSourceInput(sheetSource),
      deck: createCoreDeck({
        cards,
        getCardKey,
        mastered,
        review,
        random,
      }),
    };
  }

  function toPublicRecord(entry) {
    return {
      id: entry.id,
      name: entry.name,
      cardCount: entry.deck.totalCount,
      language: entry.language,
      showFrontPhonetic: entry.showFrontPhonetic,
      sheetSource: cloneSheetSource(entry.sheetSource),
      stats: entry.deck.stats,
    };
  }

  function findEntry(id) {
    return entries.find((entry) => entry.id === id) || null;
  }

  function getSnapshot() {
    return {
      version: 1,
      activeDeckId,
      decks: entries.map((entry) => {
        const deckSnap = entry.deck.getSnapshot();
        return {
          id: entry.id,
          name: entry.name,
          language: entry.language,
          showFrontPhonetic: entry.showFrontPhonetic,
          sheetSource: cloneSheetSource(entry.sheetSource),
          cards: deckSnap.cards,
          mastered: deckSnap.mastered,
          review: deckSnap.review,
        };
      }),
    };
  }

  function save() {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(getSnapshot()));
    }
  }

  function readLegacyDataset(keys) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    const rawCards = safeJsonParse(storage.getItem(keys.cards), []);
    const cards = Array.isArray(rawCards) ? rawCards : [];
    const rawMastered = safeJsonParse(storage.getItem(keys.mastered), []);
    const mastered = normalizeLegacyKeys(rawMastered);
    const rawReview = safeJsonParse(storage.getItem(keys.review), []);
    const review = normalizeLegacyKeys(rawReview);
    const sheetUrl = String(storage.getItem(keys.sheetUrl) ?? '').trim();

    if (cards.length === 0 && mastered.length === 0 && review.length === 0 && !sheetUrl) {
      return null;
    }

    let sheetSource = null;
    if (sheetUrl) {
      try {
        sheetSource = parseSheetSource(sheetUrl);
      } catch {
        sheetSource = null;
      }
    }

    return { cards, mastered, review, sheetSource };
  }

  function hydrate() {
    const rawSaved =
      storage && typeof storage.getItem === 'function'
        ? storage.getItem(WORKSPACE_STORAGE_KEY)
        : null;
    const saved = safeJsonParse(rawSaved, null);

    if (saved && Array.isArray(saved.decks) && saved.decks.length > 0) {
      for (const item of saved.decks) {
        entries.push(makeEntry(item));
      }
      activeDeckId = findEntry(saved.activeDeckId) ? saved.activeDeckId : entries[0].id;
      return;
    }

    const legacyEnglish = readLegacyDataset(LEGACY_STORAGE_KEYS.english);
    if (legacyEnglish) {
      entries.push(
        makeEntry({
          name: 'English',
          language: 'en',
          showFrontPhonetic: true,
          ...legacyEnglish,
        }),
      );
    }

    const legacyJapanese = readLegacyDataset(LEGACY_STORAGE_KEYS.japanese);
    if (legacyJapanese) {
      entries.push(
        makeEntry({
          name: '日本語',
          language: 'ja',
          showFrontPhonetic: false,
          ...legacyJapanese,
        }),
      );
    }

    if (entries.length === 0) {
      entries.push(
        makeEntry({
          name: 'Default',
          language: 'auto',
          showFrontPhonetic: true,
          sheetSource: null,
        }),
      );
    }

    activeDeckId = entries[0].id;
    save();
  }

  hydrate();

  return {
    get decks() {
      return entries.map(toPublicRecord);
    },
    get activeDeckId() {
      return activeDeckId;
    },
    get activeDeckRecord() {
      const entry = findEntry(activeDeckId);
      return entry ? toPublicRecord(entry) : null;
    },
    get activeDeck() {
      const entry = findEntry(activeDeckId);
      return entry ? entry.deck : null;
    },
    getDeck(id) {
      const entry = findEntry(id);
      return entry ? entry.deck : null;
    },
    getDeckRecord(id) {
      const entry = findEntry(id);
      return entry ? toPublicRecord(entry) : null;
    },
    createDeck(options = {}) {
      const entry = makeEntry(options);
      entries.push(entry);
      save();
      return toPublicRecord(entry);
    },
    switchDeck(id) {
      const entry = findEntry(id);
      if (!entry) {
        throw new RangeError(`Deck not found: ${id}`);
      }
      activeDeckId = entry.id;
      save();
      return toPublicRecord(entry);
    },
    renameDeck(id, nextName) {
      const entry = findEntry(id);
      if (!entry) {
        throw new RangeError(`Deck not found: ${id}`);
      }
      const trimmed = String(nextName ?? '').trim();
      if (!trimmed) {
        throw new RangeError('Deck name cannot be empty.');
      }
      entry.name = trimmed;
      save();
      return toPublicRecord(entry);
    },
    updateDeckSettings(id, { name, sheetSource, language, showFrontPhonetic } = {}) {
      const entry = findEntry(id);
      if (!entry) {
        throw new RangeError(`Deck not found: ${id}`);
      }
      if (name !== undefined) {
        const trimmed = String(name ?? '').trim();
        if (!trimmed) {
          throw new RangeError('Deck name cannot be empty.');
        }
        entry.name = trimmed;
      }
      if (sheetSource !== undefined) {
        entry.sheetSource = normalizeSheetSourceInput(sheetSource);
      }
      if (language !== undefined) {
        entry.language = String(language ?? 'auto').trim() || 'auto';
      }
      if (typeof showFrontPhonetic === 'boolean') {
        entry.showFrontPhonetic = showFrontPhonetic;
      }
      save();
      return toPublicRecord(entry);
    },
    deleteDeck(id) {
      const idx = entries.findIndex((entry) => entry.id === id);
      if (idx === -1) {
        throw new RangeError(`Deck not found: ${id}`);
      }
      entries.splice(idx, 1);

      if (entries.length === 0) {
        const fallback = makeEntry({
          name: 'Default',
          language: 'auto',
          showFrontPhonetic: true,
          sheetSource: null,
        });
        entries.push(fallback);
        activeDeckId = fallback.id;
      } else if (activeDeckId === id) {
        const nextIdx = Math.min(idx, entries.length - 1);
        activeDeckId = entries[nextIdx].id;
      }

      save();
      return toPublicRecord(findEntry(activeDeckId));
    },
    importCardsToActiveDeck(textOrCards, mode = 'append') {
      const entry = findEntry(activeDeckId);
      const cards =
        typeof textOrCards === 'string'
          ? parseDelimitedCards(textOrCards)
          : Array.isArray(textOrCards)
            ? textOrCards
            : [];
      if (cards.length === 0) {
        throw new Error('No valid vocabulary Cards found to import.');
      }
      entry.deck.mergeCards(cards, mode);
      save();
      return {
        importedCount: cards.length,
        totalCount: entry.deck.totalCount,
      };
    },
    async syncActiveDeck({ mode = 'append', fetchText, fetchJsonp } = {}) {
      const entry = findEntry(activeDeckId);
      if (!entry || !entry.sheetSource) {
        throw new Error('The active Deck has no Sheet Source configured.');
      }
      const cards = await fetchSheetCards(entry.sheetSource, { fetchText, fetchJsonp });
      if (cards.length === 0) {
        throw new Error('Sheet Source returned no valid vocabulary Cards.');
      }
      entry.deck.mergeCards(cards, mode);
      save();
      return {
        importedCount: cards.length,
        totalCount: entry.deck.totalCount,
        cards,
      };
    },
    addDecksFromSheetTabs(sheetUrlOrSource, tabs = [], { language = 'auto', showFrontPhonetic } = {}) {
      const baseSource =
        typeof sheetUrlOrSource === 'string'
          ? parseSheetSource(sheetUrlOrSource)
          : normalizeSheetSourceInput(sheetUrlOrSource);
      if (!baseSource || baseSource.type !== 'standard' || !baseSource.spreadsheetId) {
        throw new Error(
          'Adding tabs requires a standard Google Sheets (/spreadsheets/d/<id>/) link.',
        );
      }

      const added = [];
      const skipped = [];

      for (const tab of tabs) {
        if (!tab || tab.title == null) continue;
        const title = String(tab.title).trim();
        const gid = String(tab.gid ?? '0').trim();
        if (!title) continue;

        const duplicate = isSheetTabBound(entries, baseSource.spreadsheetId, { title, gid });

        if (duplicate) {
          skipped.push({ title, gid });
          continue;
        }

        const tabUrl = `https://docs.google.com/spreadsheets/d/${baseSource.spreadsheetId}/edit#gid=${gid}`;
        const entry = makeEntry({
          name: title,
          language,
          showFrontPhonetic,
          sheetSource: {
            type: 'standard',
            url: tabUrl,
            spreadsheetId: baseSource.spreadsheetId,
            tabName: null,
            gid,
          },
        });
        entries.push(entry);
        added.push(toPublicRecord(entry));
      }

      if (added.length > 0) {
        save();
      }

      return { added, skipped };
    },
    save,
    getSnapshot,
  };
}
