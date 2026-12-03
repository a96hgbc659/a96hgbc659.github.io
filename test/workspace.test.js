import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTextLanguage,
  resolveCardLanguage,
  resolveDefaultShowFrontPhonetic,
  extractKanaReading,
  parseDelimitedCards,
  parseGvizTableCards,
  parseSheetSource,
  isSheetTabBound,
  buildSheetCsvUrl,
  buildSheetJsonpUrl,
  buildSheetsApiTabsUrl,
  parseSheetsApiTabs,
  fetchSheetCards,
  fetchSheetTabs,
  WORKSPACE_STORAGE_KEY,
  createWorkspace,
} from '../utilities/shared/workspace.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    snapshot() {
      return Object.fromEntries(store.entries());
    },
  };
}

describe('Language & pronunciation helpers', () => {
  it('detects Japanese vs English text and respects per-Deck language overrides', () => {
    assert.equal(detectTextLanguage('航空'), 'ja');
    assert.equal(detectTextLanguage('こうくう'), 'ja');
    assert.equal(detectTextLanguage('カタカナ'), 'ja');
    assert.equal(detectTextLanguage('Negotiate'), 'en');
    assert.equal(detectTextLanguage('12345'), 'en');
    assert.equal(detectTextLanguage(''), 'en');

    // Auto mode detects from Card word (ignoring Chinese meaning)
    assert.equal(
      resolveCardLanguage({ word: 'Negotiate', meaning: '協商' }, 'auto'),
      'en',
    );
    assert.equal(
      resolveCardLanguage({ word: '航空', phonetic: '[こうくう]', meaning: '航空' }, 'auto'),
      'ja',
    );

    // Explicit per-Deck override wins over text detection
    assert.equal(
      resolveCardLanguage({ word: 'Negotiate', meaning: '協商' }, 'ja'),
      'ja',
    );
    assert.equal(
      resolveCardLanguage({ word: '航空', meaning: '航空' }, 'en'),
      'en',
    );
    assert.equal(
      resolveCardLanguage({ word: 'Bonjour', meaning: '你好' }, 'fr'),
      'fr',
    );
  });

  it('resolves default showFrontPhonetic per language (hidden for ja, visible otherwise)', () => {
    assert.equal(resolveDefaultShowFrontPhonetic('ja'), false);
    assert.equal(resolveDefaultShowFrontPhonetic('en'), true);
    assert.equal(resolveDefaultShowFrontPhonetic('auto'), true);
    assert.equal(resolveDefaultShowFrontPhonetic('fr'), true);
  });

  it('extracts pure kana reading from phonetic field across edge cases', () => {
    assert.equal(extractKanaReading('航空', '[こうくう / koukuu]'), 'こうくう');
    assert.equal(extractKanaReading('食べる', '（たべる）'), 'たべる');
    assert.equal(extractKanaReading('カメラ', 'カメラ / camera'), 'カメラ');
    assert.equal(extractKanaReading('日本', '[nihon / にほん]'), 'にほん');
    // Falls back to word when phonetic is empty, IPA, or romaji-only
    assert.equal(extractKanaReading('航空', ''), '航空');
    assert.equal(extractKanaReading('航空', null), '航空');
    assert.equal(extractKanaReading('Apple', '/ˈæp.əl/'), 'Apple');
    assert.equal(extractKanaReading('東京', '[tokyo]'), '東京');
  });
});

describe('Unified 8-column Card parsing (CSV, TSV, GViz)', () => {
  it('parses CSV with quoted commas, escaped quotes, BOM, and skips header rows', () => {
    const csv = [
      '\uFEFF單字 (Word),音標,詞性,中文釋義,例句,例句翻譯,相關字,標籤',
      'Negotiate,/nɪˈɡoʊ.ʃi.eɪt/,v.,"協商, 談判","We must ""negotiate"", calmly.",我們必須冷靜協商。,negotiation,TOEIC',
      'Resilient,/rɪˈzɪl.jənt/,adj.,有韌性的,She is resilient.,她很有韌性。,,',
      'SingleColumnOnly',
    ].join('\r\n');

    const cards = parseDelimitedCards(csv);
    assert.deepEqual(cards, [
      {
        word: 'Negotiate',
        phonetic: '/nɪˈɡoʊ.ʃi.eɪt/',
        pos: 'v.',
        meaning: '協商, 談判',
        example: 'We must "negotiate", calmly.',
        example_zh: '我們必須冷靜協商。',
        related: 'negotiation',
        tag: 'TOEIC',
      },
      {
        word: 'Resilient',
        phonetic: '/rɪˈzɪl.jənt/',
        pos: 'adj.',
        meaning: '有韌性的',
        example: 'She is resilient.',
        example_zh: '她很有韌性。',
        related: '',
        tag: 'Imported',
      },
    ]);
  });

  it('parses TSV text and skips English header rows', () => {
    const tsv = [
      'Word\tPhonetic\tPOS\tMeaning\tExample\tExample_ZH\tRelated\tTag',
      '航空\t[こうくう / koukuu]\t名詞\t航空\t航空券を買う。\t買機票。\t空港\tN3',
    ].join('\n');

    const cards = parseDelimitedCards(tsv);
    assert.deepEqual(cards, [
      {
        word: '航空',
        phonetic: '[こうくう / koukuu]',
        pos: '名詞',
        meaning: '航空',
        example: '航空券を買う。',
        example_zh: '買機票。',
        related: '空港',
        tag: 'N3',
      },
    ]);
  });

  it('parses GViz JSONP payloads including promoted cols labels and formatted values', () => {
    const gvizWithPromotedFirstRow = {
      status: 'ok',
      table: {
        cols: [
          { label: 'Apple' },
          { label: '/ˈæp.əl/' },
          { label: 'n.' },
          { label: '蘋果' },
          { label: 'An apple a day.' },
          { label: '一天一蘋果。' },
          { label: 'fruit' },
          { label: 'Basic' },
        ],
        rows: [
          {
            c: [
              { v: 'Banana' },
              { v: '/bəˈnæn.ə/' },
              { v: 'n.' },
              { v: '香蕉' },
              { f: 'Eat 1 banana', v: 1 },
              { v: '吃一根香蕉' },
              null,
              { v: '' },
            ],
          },
        ],
      },
    };

    const cards = parseGvizTableCards(gvizWithPromotedFirstRow);
    assert.deepEqual(cards, [
      {
        word: 'Apple',
        phonetic: '/ˈæp.əl/',
        pos: 'n.',
        meaning: '蘋果',
        example: 'An apple a day.',
        example_zh: '一天一蘋果。',
        related: 'fruit',
        tag: 'Basic',
      },
      {
        word: 'Banana',
        phonetic: '/bəˈnæn.ə/',
        pos: 'n.',
        meaning: '香蕉',
        example: 'Eat 1 banana',
        example_zh: '吃一根香蕉',
        related: '',
        tag: 'Imported',
      },
    ]);

    // Header row in cols is skipped, not emitted as a Card
    const gvizWithHeaderCols = {
      status: 'ok',
      table: {
        cols: [{ label: 'Word' }, { label: 'Phonetic' }],
        rows: [
          { c: [{ v: 'Cherry' }, { v: '/ˈtʃer.i/' }, { v: 'n.' }, { v: '櫻桃' }] },
        ],
      },
    };
    const headerSkippedCards = parseGvizTableCards(gvizWithHeaderCols);
    assert.equal(headerSkippedCards.length, 1);
    assert.equal(headerSkippedCards[0].word, 'Cherry');

    // Error payload throws descriptive Error
    assert.throws(
      () =>
        parseGvizTableCards({
          status: 'error',
          errors: [{ detailed_message: 'Access denied' }],
        }),
      /Access denied/,
    );
  });
});

describe('Sheet Source URL parsing, builders, and Sheets API v4 metadata', () => {
  const stdUrl = 'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/edit#gid=12345';
  const pubUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTestPubId/pubhtml?gid=67890&single=true';

  it('parses standard Google Sheets URLs with tab name (sheet=) or gid and builds CSV/JSONP URLs', () => {
    const byTabName = parseSheetSource(stdUrl, { tabName: 'JLPT N3' });
    assert.deepEqual(byTabName, {
      type: 'standard',
      url: stdUrl,
      spreadsheetId: '1AbC_xYz-99',
      tabName: 'JLPT N3',
      gid: null,
    });
    assert.equal(
      buildSheetCsvUrl(byTabName),
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?tqx=out:csv&sheet=JLPT%20N3',
    );
    assert.equal(
      buildSheetJsonpUrl(byTabName, 'cb_42'),
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?sheet=JLPT%20N3&tqx=responseHandler:cb_42',
    );

    const byGid = parseSheetSource(stdUrl);
    assert.deepEqual(byGid, {
      type: 'standard',
      url: stdUrl,
      spreadsheetId: '1AbC_xYz-99',
      tabName: null,
      gid: '12345',
    });
    assert.equal(
      buildSheetCsvUrl(byGid),
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?tqx=out:csv&gid=12345',
    );
    assert.equal(
      buildSheetJsonpUrl(byGid, 'cb_99'),
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?gid=12345&tqx=responseHandler:cb_99',
    );

    // Standard URL without gid defaults to gid '0'
    const noGid = parseSheetSource('https://docs.google.com/spreadsheets/d/1AbC_xYz-99/edit');
    assert.equal(noGid.gid, '0');
    assert.equal(
      buildSheetCsvUrl(noGid),
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?tqx=out:csv&gid=0',
    );
  });

  it('parses published /d/e/ URLs with gid and rejects tab names with a clear validation error', () => {
    const pubSource = parseSheetSource(pubUrl);
    assert.deepEqual(pubSource, {
      type: 'published',
      url: pubUrl,
      pubId: '2PACX-1vTestPubId',
      tabName: null,
      gid: '67890',
    });
    assert.equal(
      buildSheetCsvUrl(pubSource),
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vTestPubId/pub?output=csv&gid=67890&single=true',
    );
    assert.equal(buildSheetJsonpUrl(pubSource, 'cb_1'), null);

    // Tab name on published /d/e/ URL must throw clear validation error
    assert.throws(
      () => parseSheetSource(pubUrl, { tabName: 'TOEIC' }),
      /published.*\/d\/e\/.*gid/i,
    );
  });

  it('supports direct CSV URLs and builds/parses Google Sheets API v4 tab-list metadata', () => {
    const direct = parseSheetSource('https://raw.githubusercontent.com/user/repo/main/vocab.csv');
    assert.deepEqual(direct, {
      type: 'direct',
      url: 'https://raw.githubusercontent.com/user/repo/main/vocab.csv',
    });
    assert.equal(
      buildSheetCsvUrl(direct),
      'https://raw.githubusercontent.com/user/repo/main/vocab.csv',
    );
    assert.equal(buildSheetJsonpUrl(direct, 'cb_1'), null);

    assert.equal(
      buildSheetsApiTabsUrl(stdUrl, 'AIzaTestKey'),
      'https://sheets.googleapis.com/v4/spreadsheets/1AbC_xYz-99?fields=sheets.properties(sheetId,title)&key=AIzaTestKey',
    );
    assert.throws(() => buildSheetsApiTabsUrl(pubUrl, 'AIzaTestKey'), /standard/i);
    assert.throws(() => buildSheetsApiTabsUrl(stdUrl, ''), /API key/i);

    const tabs = parseSheetsApiTabs({
      sheets: [
        { properties: { sheetId: 0, title: 'TOEIC' } },
        { properties: { sheetId: 987654, title: 'JLPT N3' } },
      ],
    });
    assert.deepEqual(tabs, [
      { title: 'TOEIC', gid: '0' },
      { title: 'JLPT N3', gid: '987654' },
    ]);

    assert.throws(
      () => parseSheetsApiTabs({ error: { message: 'API key not valid' } }),
      /API key not valid/,
    );
  });

  it('fetches Sheet Source cards via direct CSV and falls back to GViz JSONP when direct fetch fails', async () => {
    const source = parseSheetSource(stdUrl, { tabName: 'TOEIC' });
    const requestedUrls = [];

    // Direct CSV succeeds
    const directCards = await fetchSheetCards(source, {
      fetchText: async (url) => {
        requestedUrls.push(url);
        return 'Word,Phonetic,POS,Meaning\nAgenda,/əˈdʒen.də/,n.,議程';
      },
    });
    assert.equal(requestedUrls.length, 1);
    assert.equal(
      requestedUrls[0],
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?tqx=out:csv&sheet=TOEIC',
    );
    assert.equal(directCards.length, 1);
    assert.equal(directCards[0].word, 'Agenda');

    // Direct fetch fails (CORS / HTML login page) -> falls back to JSONP for standard sheet
    let jsonpUrlBuilt = null;
    const fallbackCards = await fetchSheetCards(source, {
      fetchText: async () => '<!DOCTYPE html><html><body>Sign in</body></html>',
      fetchJsonp: async (buildUrl) => {
        jsonpUrlBuilt = buildUrl('cb_test');
        return {
          status: 'ok',
          table: {
            cols: [{ label: 'Word' }, { label: 'Phonetic' }],
            rows: [
              { c: [{ v: 'Budget' }, { v: '/ˈbʌdʒ.ɪt/' }, { v: 'n.' }, { v: '預算' }] },
            ],
          },
        };
      },
    });
    assert.equal(
      jsonpUrlBuilt,
      'https://docs.google.com/spreadsheets/d/1AbC_xYz-99/gviz/tq?sheet=TOEIC&tqx=responseHandler:cb_test',
    );
    assert.equal(fallbackCards.length, 1);
    assert.equal(fallbackCards[0].word, 'Budget');

    // Published URL does NOT fall back to JSONP and surfaces HTML error clearly
    const pubSource = parseSheetSource(pubUrl);
    await assert.rejects(
      () =>
        fetchSheetCards(pubSource, {
          fetchText: async () => '<html>Login required</html>',
          fetchJsonp: async () => {
            throw new Error('should not be called');
          },
        }),
      /HTML page instead of CSV/i,
    );
  });

  it('fetches tab list via Google Sheets API v4 using injected fetchJson', async () => {
    let fetchedUrl = null;
    const tabs = await fetchSheetTabs(stdUrl, 'AIzaKey123', {
      fetchJson: async (url) => {
        fetchedUrl = url;
        return {
          sheets: [
            { properties: { sheetId: 0, title: 'TOEIC' } },
            { properties: { sheetId: 42, title: 'N3' } },
          ],
        };
      },
    });

    assert.equal(
      fetchedUrl,
      'https://sheets.googleapis.com/v4/spreadsheets/1AbC_xYz-99?fields=sheets.properties(sheetId,title)&key=AIzaKey123',
    );
    assert.deepEqual(tabs, [
      { title: 'TOEIC', gid: '0' },
      { title: 'N3', gid: '42' },
    ]);
  });
});

describe('Workspace: initialization, persistence, and legacy migration', () => {
  it('initializes with a safe default empty Deck on fresh storage and persists round-trip', () => {
    const storage = createMemoryStorage();
    const workspace = createWorkspace({ storage });

    assert.equal(workspace.decks.length, 1);
    assert.equal(workspace.activeDeckRecord.name, 'Default');
    assert.equal(workspace.activeDeckRecord.language, 'auto');
    assert.equal(workspace.activeDeckRecord.showFrontPhonetic, true);
    assert.equal(workspace.activeDeckRecord.sheetSource, null);
    assert.equal(workspace.activeDeck.totalCount, 0);
    assert.equal(workspace.activeDeck.currentCard, null);

    // Persisted immediately into WORKSPACE_STORAGE_KEY
    assert.ok(storage.getItem(WORKSPACE_STORAGE_KEY));

    // Mutate active Deck and save
    workspace.activeDeck.mergeCards(
      [
        { word: 'Alpha', meaning: '阿爾法' },
        { word: 'Beta', meaning: '貝塔' },
      ],
      'replace',
    );
    workspace.activeDeck.markStatus('mastered');
    workspace.save();

    // Hydrate a fresh workspace from the same storage
    const reloaded = createWorkspace({ storage });
    assert.equal(reloaded.decks.length, 1);
    assert.equal(reloaded.activeDeckId, workspace.activeDeckId);
    assert.equal(reloaded.activeDeck.totalCount, 2);
    assert.deepEqual(reloaded.activeDeck.stats, {
      total: 2,
      unlearned: 1,
      review: 0,
      mastered: 1,
    });
  });

  it('migrates English-only legacy storage into an English Deck with showFrontPhonetic enabled', () => {
    const enUrl = 'https://docs.google.com/spreadsheets/d/enSheetId/edit#gid=0';
    const storage = createMemoryStorage({
      toeic_pure_vocab_list: JSON.stringify([
        { word: 'Agenda', phonetic: '/əˈdʒen.də/', meaning: '議程' },
        { word: 'Budget', phonetic: '/ˈbʌdʒ.ɪt/', meaning: '預算' },
      ]),
      toeic_cards_mastered: JSON.stringify(['agenda']),
      toeic_cards_review: JSON.stringify(['budget']),
      toeic_github_url: enUrl,
    });

    const workspace = createWorkspace({ storage });
    assert.equal(workspace.decks.length, 1);
    assert.equal(workspace.activeDeckRecord.name, 'English');
    assert.equal(workspace.activeDeckRecord.language, 'en');
    assert.equal(workspace.activeDeckRecord.showFrontPhonetic, true);
    assert.equal(workspace.activeDeckRecord.sheetSource.spreadsheetId, 'enSheetId');
    assert.deepEqual(workspace.activeDeck.stats, {
      total: 2,
      unlearned: 0,
      review: 1,
      mastered: 1,
    });
  });

  it('migrates Japanese-only legacy storage into a 日本語 Deck with showFrontPhonetic disabled', () => {
    const jpUrl = 'https://docs.google.com/spreadsheets/d/jpSheetId/edit#gid=77';
    const storage = createMemoryStorage({
      jp_vocab_list: JSON.stringify([
        { word: '航空', phonetic: '[こうくう]', meaning: '航空' },
        { word: '空港', phonetic: '[くうこう]', meaning: '機場' },
      ]),
      jp_vocab_mastered: JSON.stringify(['航空']),
      jp_vocab_review: JSON.stringify([]),
      jp_vocab_sheet_url: jpUrl,
    });

    const workspace = createWorkspace({ storage });
    assert.equal(workspace.decks.length, 1);
    assert.equal(workspace.activeDeckRecord.name, '日本語');
    assert.equal(workspace.activeDeckRecord.language, 'ja');
    assert.equal(workspace.activeDeckRecord.showFrontPhonetic, false);
    assert.equal(workspace.activeDeckRecord.sheetSource.spreadsheetId, 'jpSheetId');
    assert.equal(workspace.activeDeckRecord.sheetSource.gid, '77');
    assert.deepEqual(workspace.activeDeck.stats, {
      total: 2,
      unlearned: 1,
      review: 0,
      mastered: 1,
    });
  });

  it('migrates both English and Japanese legacy data, preserves Gojuon keys, and is idempotent on reload', () => {
    const storage = createMemoryStorage({
      toeic_pure_vocab_list: JSON.stringify([{ word: 'Apple', meaning: '蘋果' }]),
      toeic_cards_mastered: JSON.stringify(['apple']),
      jp_vocab_list: JSON.stringify([{ word: '林檎', phonetic: '[りんご]', meaning: '蘋果' }]),
      jp_vocab_review: JSON.stringify(['林檎']),
      jp_cards_mastered: JSON.stringify(['hira_a']),
      jp_cards_review: JSON.stringify(['hira_i']),
    });

    const ws1 = createWorkspace({ storage });
    assert.deepEqual(
      ws1.decks.map((d) => [d.name, d.language, d.showFrontPhonetic, d.cardCount]),
      [
        ['English', 'en', true, 1],
        ['日本語', 'ja', false, 1],
      ],
    );
    // Gojuon keys must remain completely untouched
    assert.equal(storage.getItem('jp_cards_mastered'), JSON.stringify(['hira_a']));
    assert.equal(storage.getItem('jp_cards_review'), JSON.stringify(['hira_i']));

    // Mutate after migration, then reload -> must NOT re-migrate or duplicate Decks
    ws1.activeDeck.mergeCards([{ word: 'Banana', meaning: '香蕉' }], 'append');
    ws1.save();

    const ws2 = createWorkspace({ storage });
    assert.equal(ws2.decks.length, 2);
    assert.equal(ws2.activeDeck.totalCount, 2);
  });

  it('normalizes uppercase and whitespace-padded legacy mastered/review keys during migration', () => {
    const storage = createMemoryStorage({
      toeic_pure_vocab_list: JSON.stringify([
        { word: 'Contract', meaning: '合約' },
        { word: 'Apple', meaning: '蘋果' },
        { word: 'Budget', meaning: '預算' },
      ]),
      toeic_cards_mastered: JSON.stringify(['Contract', '  ', '']),
      toeic_cards_review: JSON.stringify([' apple ', 'APPLE']),
      jp_vocab_list: JSON.stringify([
        { word: ' 航空 ', phonetic: '[こうくう]', meaning: '航空' },
        { word: '空港', phonetic: '[くうこう]', meaning: '機場' },
      ]),
      jp_vocab_mastered: JSON.stringify([' 航空 ']),
      jp_vocab_review: JSON.stringify(['', '   ']),
    });

    const ws = createWorkspace({ storage });
    assert.equal(ws.decks.length, 2);

    // English deck preserves normalized mastered & review progress
    assert.equal(ws.activeDeckRecord.name, 'English');
    assert.deepEqual(ws.activeDeck.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });
    assert.deepEqual(ws.activeDeck.getSnapshot().mastered, ['contract']);
    assert.deepEqual(ws.activeDeck.getSnapshot().review, ['apple']);

    // Japanese deck preserves normalized mastered progress and drops empty keys
    const jpDeck = ws.getDeck(ws.decks[1].id);
    assert.deepEqual(jpDeck.stats, {
      total: 2,
      unlearned: 1,
      review: 0,
      mastered: 1,
    });
    assert.deepEqual(jpDeck.getSnapshot().mastered, ['航空']);
    assert.deepEqual(jpDeck.getSnapshot().review, []);
  });
});

describe('Workspace: multi-Deck CRUD and strict state isolation', () => {
  it('supports create, switch, rename, updateDeckSettings, delete active, and delete last remaining Deck', () => {
    const storage = createMemoryStorage();
    const ws = createWorkspace({ storage });
    const defaultId = ws.activeDeckId;

    // Rename default Deck
    const renamed = ws.renameDeck(defaultId, 'TOEIC Core');
    assert.equal(renamed.name, 'TOEIC Core');
    assert.throws(() => ws.renameDeck(defaultId, '   '), RangeError);

    // Create second Deck (Japanese -> default showFrontPhonetic: false)
    const jpRecord = ws.createDeck({
      name: 'JLPT N3',
      language: 'ja',
      cards: [{ word: '航空', phonetic: '[こうくう]', meaning: '航空' }],
    });
    assert.equal(jpRecord.showFrontPhonetic, false);
    assert.equal(ws.decks.length, 2);

    // Switch to Japanese Deck and update settings
    ws.switchDeck(jpRecord.id);
    assert.equal(ws.activeDeckId, jpRecord.id);
    const updated = ws.updateDeckSettings(jpRecord.id, {
      sheetSource: {
        url: 'https://docs.google.com/spreadsheets/d/sheet123/edit',
        tabName: 'N3',
      },
      showFrontPhonetic: true,
    });
    assert.equal(updated.showFrontPhonetic, true);
    assert.equal(updated.sheetSource.tabName, 'N3');

    // Delete active Deck -> switches cleanly to remaining Deck
    ws.deleteDeck(jpRecord.id);
    assert.equal(ws.decks.length, 1);
    assert.equal(ws.activeDeckId, defaultId);

    // Delete last remaining Deck -> creates a fresh safe default empty Deck
    ws.deleteDeck(defaultId);
    assert.equal(ws.decks.length, 1);
    assert.notEqual(ws.activeDeckId, defaultId);
    assert.equal(ws.activeDeckRecord.name, 'Default');
    assert.equal(ws.activeDeck.totalCount, 0);

    // Switching or deleting unknown IDs throws RangeError
    assert.throws(() => ws.switchDeck('missing_id'), RangeError);
    assert.throws(() => ws.deleteDeck('missing_id'), RangeError);
  });

  it('keeps Cards, progress, filter, shuffle, reverse, and cursor strictly isolated across Decks', () => {
    const ws = createWorkspace();
    const deckAId = ws.activeDeckId;
    ws.renameDeck(deckAId, 'Deck A');
    ws.activeDeck.mergeCards(
      [
        { word: 'Alpha', meaning: 'A' },
        { word: 'Beta', meaning: 'B' },
        { word: 'Gamma', meaning: 'G' },
      ],
      'replace',
    );

    const deckB = ws.createDeck({
      name: 'Deck B',
      cards: [
        { word: 'One', meaning: '1' },
        { word: 'Two', meaning: '2' },
      ],
    });

    // Mutate Deck A study state
    ws.activeDeck.markStatus('mastered'); // Alpha mastered, cursor -> 1 (Beta)
    ws.activeDeck.setFilter('unlearned');
    ws.activeDeck.toggleReverse();
    ws.activeDeck.toggleShuffle();
    ws.activeDeck.next();
    const deckASnapshotBefore = {
      currentWord: ws.activeDeck.currentCard.word,
      currentIndex: ws.activeDeck.currentIndex,
      filter: ws.activeDeck.filter,
      isReversed: ws.activeDeck.isReversed,
      isShuffled: ws.activeDeck.isShuffled,
      stats: ws.activeDeck.stats,
    };

    // Switch to Deck B -> completely fresh independent state
    ws.switchDeck(deckB.id);
    assert.equal(ws.activeDeck.currentCard.word, 'One');
    assert.equal(ws.activeDeck.currentIndex, 0);
    assert.equal(ws.activeDeck.filter, 'all');
    assert.equal(ws.activeDeck.isReversed, false);
    assert.equal(ws.activeDeck.isShuffled, false);
    ws.activeDeck.markStatus('review');

    // Switch back to Deck A -> exact study state preserved
    ws.switchDeck(deckAId);
    assert.equal(ws.activeDeck.currentCard.word, deckASnapshotBefore.currentWord);
    assert.equal(ws.activeDeck.currentIndex, deckASnapshotBefore.currentIndex);
    assert.equal(ws.activeDeck.filter, deckASnapshotBefore.filter);
    assert.equal(ws.activeDeck.isReversed, deckASnapshotBefore.isReversed);
    assert.equal(ws.activeDeck.isShuffled, deckASnapshotBefore.isShuffled);
    assert.deepEqual(ws.activeDeck.stats, deckASnapshotBefore.stats);
  });
});

describe('Workspace: Sheet Source syncing, local import, and multi-tab registration', () => {
  const spreadsheetUrl = 'https://docs.google.com/spreadsheets/d/multiTabSheet1/edit';

  it('syncs only the active Deck in append and replace modes from CSV and GViz JSONP', async () => {
    const storage = createMemoryStorage();
    const ws = createWorkspace({ storage });
    const otherDeck = ws.createDeck({
      name: 'Other Deck',
      cards: [{ word: 'KeepMe', meaning: '保留' }],
      mastered: ['keepme'],
    });

    // Active Deck with no Sheet Source rejects clearly
    await assert.rejects(
      () => ws.syncActiveDeck({ fetchText: async () => '' }),
      /no Sheet Source/i,
    );

    ws.updateDeckSettings(ws.activeDeckId, {
      name: 'TOEIC',
      sheetSource: { url: spreadsheetUrl, tabName: 'TOEIC' },
    });
    ws.importCardsToActiveDeck('Word,Phonetic,POS,Meaning\nAgenda,/a/,n.,舊議程', 'replace');
    ws.activeDeck.markStatus('mastered');

    // Sync in append mode: updates Agenda in-place, preserves mastered progress, adds Budget
    const appendResult = await ws.syncActiveDeck({
      mode: 'append',
      fetchText: async () =>
        'Word\tPhonetic\tPOS\tMeaning\nAgenda\t/a/\tn.\t新議程\nBudget\t/b/\tn.\t預算',
    });
    assert.equal(appendResult.importedCount, 2);
    assert.equal(appendResult.totalCount, 2);
    assert.equal(ws.activeDeck.cards[0].meaning, '新議程');
    assert.deepEqual(ws.activeDeck.stats, {
      total: 2,
      unlearned: 1,
      review: 0,
      mastered: 1,
    });

    // Sync in replace mode via JSONP fallback: replaces Cards and clears active Deck progress only
    const replaceResult = await ws.syncActiveDeck({
      mode: 'replace',
      fetchText: async () => {
        throw new Error('CORS blocked');
      },
      fetchJsonp: async () => ({
        status: 'ok',
        table: {
          cols: [{ label: 'Word' }, { label: 'Phonetic' }],
          rows: [
            { c: [{ v: 'Contract' }, { v: '/c/' }, { v: 'n.' }, { v: '合約' }] },
          ],
        },
      }),
    });
    assert.equal(replaceResult.importedCount, 1);
    assert.equal(ws.activeDeck.totalCount, 1);
    assert.equal(ws.activeDeck.currentCard.word, 'Contract');
    assert.deepEqual(ws.activeDeck.stats, {
      total: 1,
      unlearned: 1,
      review: 0,
      mastered: 0,
    });

    // Other Deck was completely untouched
    const other = ws.getDeck(otherDeck.id);
    assert.equal(other.totalCount, 1);
    assert.deepEqual(other.stats, { total: 1, unlearned: 0, review: 0, mastered: 1 });
  });

  it('adds selected Sheets API v4 tabs as independent Decks without duplicating existing tabs or overwriting progress', () => {
    const storage = createMemoryStorage();
    const ws = createWorkspace({ storage });
    ws.updateDeckSettings(ws.activeDeckId, {
      name: 'TOEIC Existing',
      sheetSource: { url: spreadsheetUrl, gid: '0' },
    });
    ws.activeDeck.mergeCards([{ word: 'Agenda', meaning: '議程' }], 'replace');
    ws.activeDeck.markStatus('mastered');

    // Add tabs where gid '0' already exists and gid '200' + '300' are new
    const result = ws.addDecksFromSheetTabs(spreadsheetUrl, [
      { title: 'TOEIC', gid: '0' },
      { title: 'JLPT N3', gid: '200' },
      { title: 'Travel Phrases', gid: '300' },
    ]);

    assert.equal(result.added.length, 2);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].gid, '0');
    assert.equal(ws.decks.length, 3);

    // Existing Deck's name and mastered progress are untouched
    assert.equal(ws.activeDeckRecord.name, 'TOEIC Existing');
    assert.deepEqual(ws.activeDeck.stats, { total: 1, unlearned: 0, review: 0, mastered: 1 });

    // Newly added Decks are bound to the right spreadsheetId and gid
    const n3Deck = ws.decks.find((d) => d.name === 'JLPT N3');
    assert.ok(n3Deck);
    assert.equal(n3Deck.sheetSource.type, 'standard');
    assert.equal(n3Deck.sheetSource.spreadsheetId, 'multiTabSheet1');
    assert.equal(n3Deck.sheetSource.gid, '200');
  });

  it('clears gid when tabName is provided on a #gid=0 URL and does not block adding the real gid=0 tab', () => {
    const urlWithGidZero = 'https://docs.google.com/spreadsheets/d/multiTabSheet1/edit#gid=0';
    const parsed = parseSheetSource(urlWithGidZero, { tabName: 'N3' });
    assert.equal(parsed.tabName, 'N3');
    assert.equal(parsed.gid, null);

    const ws = createWorkspace({ storage: createMemoryStorage() });
    ws.updateDeckSettings(ws.activeDeckId, {
      name: 'N3',
      sheetSource: { url: urlWithGidZero, tabName: 'N3' },
    });

    // Helper checks: gid=0 ("TOEIC") is NOT bound, while "N3" / "n3" IS bound
    assert.equal(isSheetTabBound(ws.decks, 'multiTabSheet1', { title: 'TOEIC', gid: '0' }), false);
    assert.equal(isSheetTabBound(ws.decks, 'multiTabSheet1', { title: 'N3', gid: '200' }), true);
    assert.equal(isSheetTabBound(ws.decks, 'multiTabSheet1', { title: 'n3', gid: '200' }), true);

    // Adding tabs must add the real gid=0 tab and skip the already-bound N3 tab
    const result = ws.addDecksFromSheetTabs(urlWithGidZero, [
      { title: 'TOEIC', gid: '0' },
      { title: 'n3', gid: '200' },
    ]);

    assert.equal(result.added.length, 1);
    assert.equal(result.added[0].name, 'TOEIC');
    assert.equal(result.added[0].sheetSource.gid, '0');
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].title, 'n3');
  });
});
