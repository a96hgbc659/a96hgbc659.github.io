import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeck } from '../utilities/shared/deck.js';

const wordKey = (card) => String(card.word ?? '').trim().toLowerCase();

const sampleCards = () => [
  { word: 'Apple', meaning: '蘋果' },
  { word: 'Banana', meaning: '香蕉' },
  { word: 'Cherry', meaning: '櫻桃' },
];

describe('Deck: creation and empty-deck invariants', () => {
  it('starts empty with safe no-op transitions when created with no cards', () => {
    const deck = createDeck({ getCardKey: wordKey });

    assert.equal(deck.currentCard, null);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.visibleCount, 0);
    assert.equal(deck.totalCount, 0);
    assert.equal(deck.filter, 'all');
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.isReversed, false);
    assert.equal(deck.isShuffled, false);
    assert.equal(deck.currentStatus, null);
    assert.equal(deck.isCurrentInReview, false);
    assert.deepEqual(deck.stats, {
      total: 0,
      unlearned: 0,
      review: 0,
      mastered: 0,
    });

    // Safe no-ops on empty deck
    deck.next();
    deck.prev();
    deck.flip();
    deck.markStatus('mastered');
    deck.toggleReview();
    deck.toggleShuffle();

    assert.equal(deck.currentCard, null);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.isShuffled, false);
  });

  it('exposes the first card, cursor position, and stats when populated', () => {
    const cards = sampleCards();
    const deck = createDeck({ cards, getCardKey: wordKey });

    assert.deepEqual(deck.currentCard, { word: 'Apple', meaning: '蘋果' });
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.visibleCount, 3);
    assert.equal(deck.totalCount, 3);
    assert.equal(deck.currentStatus, 'unlearned');
    assert.equal(deck.isCurrentInReview, false);
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 3,
      review: 0,
      mastered: 0,
    });
  });
});

describe('Deck: navigation, flip, and reverse', () => {
  it('wraps around cleanly on next and prev', () => {
    const deck = createDeck({ cards: sampleCards(), getCardKey: wordKey });

    assert.equal(deck.currentCard.word, 'Apple');
    assert.equal(deck.currentIndex, 0);

    deck.next();
    assert.equal(deck.currentCard.word, 'Banana');
    assert.equal(deck.currentIndex, 1);

    deck.next();
    assert.equal(deck.currentCard.word, 'Cherry');
    assert.equal(deck.currentIndex, 2);

    deck.next();
    assert.equal(deck.currentCard.word, 'Apple');
    assert.equal(deck.currentIndex, 0);

    deck.prev();
    assert.equal(deck.currentCard.word, 'Cherry');
    assert.equal(deck.currentIndex, 2);

    deck.prev();
    assert.equal(deck.currentCard.word, 'Banana');
    assert.equal(deck.currentIndex, 1);
  });

  it('toggles flip and resets flip on resetFlip, next, prev, and toggleReverse', () => {
    const deck = createDeck({ cards: sampleCards(), getCardKey: wordKey });

    assert.equal(deck.isFlipped, false);
    deck.flip();
    assert.equal(deck.isFlipped, true);
    deck.flip();
    assert.equal(deck.isFlipped, false);

    deck.flip();
    deck.resetFlip();
    assert.equal(deck.isFlipped, false);

    deck.flip();
    deck.next();
    assert.equal(deck.isFlipped, false);

    deck.flip();
    deck.prev();
    assert.equal(deck.isFlipped, false);

    deck.flip();
    assert.equal(deck.isReversed, false);
    deck.toggleReverse();
    assert.equal(deck.isReversed, true);
    assert.equal(deck.isFlipped, false);

    deck.toggleReverse();
    assert.equal(deck.isReversed, false);
  });
});

describe('Deck: status transitions, mutual exclusion, and stats', () => {
  it('enforces mutual exclusion on hydration and ignores orphaned progress keys in stats', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
      mastered: ['apple', 'orphan_mastered'],
      review: ['apple', 'banana', 'orphan_review'],
    });

    // apple was in both mastered and review; mastered wins
    assert.equal(deck.currentStatus, 'mastered');
    assert.equal(deck.isCurrentInReview, false);
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });
  });

  it('marks cards as mastered or review in all filter, enforcing mutual exclusion and auto-advancing', () => {
    const deck = createDeck({ cards: sampleCards(), getCardKey: wordKey });

    deck.flip();
    deck.markStatus('mastered');
    // Auto-advanced to Banana and reset flip
    assert.equal(deck.currentCard.word, 'Banana');
    assert.equal(deck.currentIndex, 1);
    assert.equal(deck.isFlipped, false);
    assert.deepEqual(deck.stats, { total: 3, unlearned: 2, review: 0, mastered: 1 });

    // Mark Banana as review
    deck.markStatus('review');
    assert.equal(deck.currentCard.word, 'Cherry');
    assert.deepEqual(deck.stats, { total: 3, unlearned: 1, review: 1, mastered: 1 });

    // Go back to Apple (currently mastered) and mark as review -> leaves mastered
    deck.next();
    assert.equal(deck.currentCard.word, 'Apple');
    deck.markStatus('review');
    assert.deepEqual(deck.stats, { total: 3, unlearned: 1, review: 2, mastered: 0 });
  });

  it('toggles review star on current card without advancing in all filter', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
      mastered: ['apple'],
    });

    assert.equal(deck.currentStatus, 'mastered');
    assert.equal(deck.isCurrentInReview, false);

    // Toggle review ON -> moves from mastered to review, stays on Apple
    deck.toggleReview();
    assert.equal(deck.currentCard.word, 'Apple');
    assert.equal(deck.currentStatus, 'review');
    assert.equal(deck.isCurrentInReview, true);
    assert.deepEqual(deck.stats, { total: 3, unlearned: 2, review: 1, mastered: 0 });

    // Toggle review OFF -> returns to unlearned, stays on Apple
    deck.toggleReview();
    assert.equal(deck.currentCard.word, 'Apple');
    assert.equal(deck.currentStatus, 'unlearned');
    assert.equal(deck.isCurrentInReview, false);
    assert.deepEqual(deck.stats, { total: 3, unlearned: 3, review: 0, mastered: 0 });
  });
});

describe('Deck: status filtering and empty-category edge cases', () => {
  it('filters visible cards across all, unlearned, review, and mastered, resetting cursor and flip', () => {
    const deck = createDeck({
      cards: [
        { word: 'Apple', meaning: '蘋果' },
        { word: 'Banana', meaning: '香蕉' },
        { word: 'Cherry', meaning: '櫻桃' },
        { word: 'Date', meaning: '棗' },
      ],
      getCardKey: wordKey,
      mastered: ['apple'],
      review: ['banana', 'date'],
    });

    deck.next();
    deck.flip();

    deck.setFilter('unlearned');
    assert.equal(deck.filter, 'unlearned');
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.deepEqual(
      deck.visibleCards.map((c) => c.word),
      ['Cherry'],
    );

    deck.setFilter('review');
    assert.deepEqual(
      deck.visibleCards.map((c) => c.word),
      ['Banana', 'Date'],
    );

    deck.setFilter('mastered');
    assert.deepEqual(
      deck.visibleCards.map((c) => c.word),
      ['Apple'],
    );

    deck.setFilter('all');
    assert.deepEqual(
      deck.visibleCards.map((c) => c.word),
      ['Apple', 'Banana', 'Cherry', 'Date'],
    );
  });

  it('treats transitions as safe no-ops when the active filter matches zero cards', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
    });

    deck.setFilter('mastered');
    assert.equal(deck.totalCount, 3);
    assert.equal(deck.visibleCount, 0);
    assert.equal(deck.currentCard, null);
    assert.equal(deck.currentIndex, 0);

    deck.next();
    deck.prev();
    deck.flip();
    deck.markStatus('review');
    deck.toggleReview();
    deck.toggleShuffle();

    assert.equal(deck.currentCard, null);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.isShuffled, false);
  });
});

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Deck: deterministic shuffle and stable filtered removal', () => {
  it('shuffles deterministically with a seeded RNG and restores original order when toggled off', () => {
    const cards = [
      { word: 'Alpha' },
      { word: 'Beta' },
      { word: 'Gamma' },
      { word: 'Delta' },
      { word: 'Epsilon' },
    ];

    const deckA = createDeck({
      cards,
      getCardKey: wordKey,
      random: createSeededRandom(42),
    });
    const deckB = createDeck({
      cards,
      getCardKey: wordKey,
      random: createSeededRandom(42),
    });

    deckA.next();
    deckA.flip();
    deckA.toggleShuffle();
    deckB.toggleShuffle();

    assert.equal(deckA.isShuffled, true);
    assert.equal(deckA.currentIndex, 0);
    assert.equal(deckA.isFlipped, false);

    const orderA = deckA.visibleCards.map((c) => c.word);
    const orderB = deckB.visibleCards.map((c) => c.word);
    assert.deepEqual(orderA, orderB);
    assert.notDeepEqual(orderA, ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);
    assert.deepEqual([...orderA].sort(), ['Alpha', 'Beta', 'Delta', 'Epsilon', 'Gamma']);

    // Toggle shuffle off -> restores exact original order and resets flip/cursor
    deckA.next();
    deckA.flip();
    deckA.toggleShuffle();

    assert.equal(deckA.isShuffled, false);
    assert.equal(deckA.currentIndex, 0);
    assert.equal(deckA.isFlipped, false);
    assert.deepEqual(
      deckA.visibleCards.map((c) => c.word),
      ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'],
    );
  });

  it('removes marked or toggled cards in-place without re-shuffling and clamps cursor safely', () => {
    const cards = [
      { word: 'Alpha' },
      { word: 'Beta' },
      { word: 'Gamma' },
      { word: 'Delta' },
      { word: 'Epsilon' },
    ];
    let rngCalls = 0;
    const seeded = createSeededRandom(99);
    const countingRandom = () => {
      rngCalls += 1;
      return seeded();
    };

    const deck = createDeck({
      cards,
      getCardKey: wordKey,
      random: countingRandom,
    });

    deck.setFilter('unlearned');
    deck.toggleShuffle();
    const shuffledOrder = deck.visibleCards.map((c) => c.word);
    const rngCallsAfterShuffle = rngCalls;

    // Move to index 1 and mark as mastered -> removes index 1 in-place, next card shifts into index 1
    deck.next();
    deck.flip();
    assert.equal(deck.currentIndex, 1);
    const removedFirst = shuffledOrder[1];
    deck.markStatus('mastered');

    assert.equal(rngCalls, rngCallsAfterShuffle, 'must not re-shuffle remaining cards');
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.currentIndex, 1);
    assert.deepEqual(
      deck.visibleCards.map((c) => c.word),
      shuffledOrder.filter((w) => w !== removedFirst),
    );
    assert.equal(deck.currentCard.word, shuffledOrder[2]);

    // Move to the last visible card and toggle review -> leaves 'unlearned', cursor clamps to new last index
    deck.prev();
    deck.prev();
    assert.equal(deck.currentIndex, 3);
    const lastWord = deck.currentCard.word;
    deck.flip();
    deck.toggleReview();

    assert.equal(rngCalls, rngCallsAfterShuffle, 'must not re-shuffle on toggleReview');
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.visibleCount, 3);
    assert.equal(deck.currentIndex, 2);
    assert.ok(!deck.visibleCards.some((c) => c.word === lastWord));

    // Remove all remaining cards -> enters empty-category state cleanly
    deck.markStatus('mastered');
    deck.markStatus('mastered');
    deck.markStatus('mastered');

    assert.equal(deck.visibleCount, 0);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.currentCard, null);
  });

  it('removes all cards sharing a duplicate key when leaving a filtered view', () => {
    const kanaCards = [
      { id: 'hira_ji', front: 'じ' },
      { id: 'hira_zu', front: 'ず' },
      { id: 'hira_ji', front: 'ぢ' },
    ];
    const deck = createDeck({
      cards: kanaCards,
      getCardKey: (card) => card.id,
    });

    deck.setFilter('unlearned');
    deck.markStatus('mastered');

    assert.deepEqual(
      deck.visibleCards.map((c) => c.front),
      ['ず'],
    );
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.currentCard.front, 'ず');
  });
});

describe('Deck: mergeCards, setCards, resetProgress, clear, and snapshots', () => {
  it('merges cards in append mode by updating matching keys in-place and preserving progress', () => {
    const deck = createDeck({
      cards: [
        { word: 'Apple', meaning: '舊蘋果' },
        { word: 'Banana', meaning: '香蕉' },
      ],
      getCardKey: wordKey,
      mastered: ['apple'],
      review: ['banana'],
    });

    deck.next();
    deck.flip();

    deck.mergeCards(
      [
        { word: '  apple ', meaning: '新蘋果' },
        { word: 'Cherry', meaning: '櫻桃' },
      ],
      'append',
    );

    assert.equal(deck.totalCount, 3);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.deepEqual(
      deck.cards.map((c) => [c.word.trim().toLowerCase(), c.meaning]),
      [
        ['apple', '新蘋果'],
        ['banana', '香蕉'],
        ['cherry', '櫻桃'],
      ],
    );
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });
  });

  it('replaces cards cleanly in replace mode and clears prior progress', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
      mastered: ['apple'],
      review: ['banana'],
    });

    deck.setFilter('review');
    deck.mergeCards([{ word: 'Mango', meaning: '芒果' }], 'replace');

    assert.equal(deck.totalCount, 1);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.deepEqual(deck.stats, {
      total: 1,
      unlearned: 1,
      review: 0,
      mastered: 0,
    });
    assert.equal(deck.visibleCount, 0);

    deck.setFilter('all');
    assert.equal(deck.currentCard.word, 'Mango');
  });

  it('updates candidate cards with setCards while preserving progress, active filter, and duplicate keys', () => {
    const deck = createDeck({
      cards: [
        { id: 'hira_a', front: 'あ' },
        { id: 'hira_i', front: 'い' },
      ],
      getCardKey: (card) => card.id,
      mastered: ['hira_a', 'kata_a'],
      review: ['hira_ji'],
    });

    deck.setFilter('unlearned');
    assert.deepEqual(
      deck.visibleCards.map((c) => c.front),
      ['い'],
    );

    // Switch kana options to include duplicate hira_ji and kata_a
    deck.setCards([
      { id: 'kata_a', front: 'ア' },
      { id: 'hira_ji', front: 'じ' },
      { id: 'hira_ji', front: 'ぢ' },
      { id: 'hira_zu', front: 'ず' },
    ]);

    assert.equal(deck.totalCount, 4);
    assert.equal(deck.filter, 'unlearned');
    assert.equal(deck.currentIndex, 0);
    assert.deepEqual(deck.stats, {
      total: 4,
      unlearned: 1,
      review: 2,
      mastered: 1,
    });
    assert.deepEqual(
      deck.visibleCards.map((c) => c.front),
      ['ず'],
    );
  });

  it('resets progress without deleting cards and clears all cards and progress with clear', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
      mastered: ['apple'],
      review: ['banana'],
    });

    deck.setFilter('unlearned');
    deck.flip();
    deck.resetProgress();

    assert.equal(deck.totalCount, 3);
    assert.equal(deck.visibleCount, 3);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 3,
      review: 0,
      mastered: 0,
    });

    deck.toggleShuffle();
    deck.markStatus('mastered');
    deck.clear();

    assert.equal(deck.totalCount, 0);
    assert.equal(deck.visibleCount, 0);
    assert.equal(deck.currentCard, null);
    assert.equal(deck.currentIndex, 0);
    assert.equal(deck.isFlipped, false);
    assert.equal(deck.isShuffled, false);
    assert.deepEqual(deck.stats, {
      total: 0,
      unlearned: 0,
      review: 0,
      mastered: 0,
    });
  });

  it('serializes a JSON-safe snapshot that round-trips cleanly into a fresh Deck instance', () => {
    const deck = createDeck({
      cards: sampleCards(),
      getCardKey: wordKey,
    });

    deck.markStatus('mastered'); // Apple -> mastered
    deck.markStatus('review'); // Banana -> review

    const snapshot = deck.getSnapshot();
    const serialized = JSON.stringify(snapshot);
    const parsed = JSON.parse(serialized);

    // Mutating the returned snapshot does not corrupt the Deck
    snapshot.cards.push({ word: 'Injected', meaning: '不該影響' });
    snapshot.mastered.push('cherry');
    assert.equal(deck.totalCount, 3);
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });

    const restored = createDeck({
      ...parsed,
      getCardKey: wordKey,
    });

    assert.deepEqual(restored.cards, deck.cards);
    assert.deepEqual(restored.stats, deck.stats);
    assert.equal(restored.currentStatus, 'mastered');
    restored.next();
    assert.equal(restored.currentStatus, 'review');
    restored.next();
    assert.equal(restored.currentStatus, 'unlearned');
  });

  it('normalizes numeric getCardKey values consistently across transitions and snapshot round-trip', () => {
    const numericKey = (card) => card.id;
    const deck = createDeck({
      cards: [
        { id: 1, word: 'One' },
        { id: 2, word: 'Two' },
        { id: 3, word: 'Three' },
      ],
      getCardKey: numericKey,
    });

    deck.markStatus('mastered'); // id 1 -> mastered
    deck.toggleReview(); // id 2 -> review (stays on id 2)

    assert.equal(deck.currentCard.id, 2);
    assert.equal(deck.currentStatus, 'review');
    assert.equal(deck.isCurrentInReview, true);
    assert.deepEqual(deck.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });

    const snapshot = JSON.parse(JSON.stringify(deck.getSnapshot()));
    const restored = createDeck({
      ...snapshot,
      getCardKey: numericKey,
    });

    assert.deepEqual(restored.stats, {
      total: 3,
      unlearned: 1,
      review: 1,
      mastered: 1,
    });
    assert.equal(restored.currentStatus, 'mastered');
    restored.next();
    assert.equal(restored.currentStatus, 'review');
    assert.equal(restored.isCurrentInReview, true);

    restored.mergeCards([{ id: 2, word: 'Two Updated' }, { id: 4, word: 'Four' }], 'append');
    assert.equal(restored.totalCount, 4);
    assert.equal(restored.cards[1].word, 'Two Updated');
    assert.deepEqual(restored.stats, {
      total: 4,
      unlearned: 2,
      review: 1,
      mastered: 1,
    });
  });
});
