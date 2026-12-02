/**
 * Pure, in-process Deck module for managing flashcard study sessions.
 * Zero external dependencies and no DOM or browser storage access.
 */

const VALID_FILTERS = new Set(['all', 'unlearned', 'review', 'mastered']);

export function createDeck({
  cards: initialCards = [],
  getCardKey,
  mastered: initialMastered = [],
  review: initialReview = [],
  random = Math.random,
} = {}) {
  if (typeof getCardKey !== 'function') {
    throw new TypeError('createDeck requires a getCardKey function');
  }

  let cards = [...initialCards];
  const masteredSet = new Set();
  const reviewSet = new Set();

  for (const key of initialMastered) {
    if (key != null && key !== '') masteredSet.add(String(key));
  }
  for (const key of initialReview) {
    if (key != null && key !== '') {
      const normalized = String(key);
      if (!masteredSet.has(normalized)) {
        reviewSet.add(normalized);
      }
    }
  }

  let filter = 'all';
  let isFlipped = false;
  let isReversed = false;
  let isShuffled = false;
  let currentIndex = 0;
  let visibleIndices = cards.map((_, i) => i);

  function getStatusForKey(key) {
    if (masteredSet.has(key)) return 'mastered';
    if (reviewSet.has(key)) return 'review';
    return 'unlearned';
  }

  function matchesActiveFilter(card) {
    if (filter === 'all') return true;
    return getStatusForKey(getCardKey(card)) === filter;
  }

  function shuffleInPlace(array) {
    for (let i = array.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
  }

  function rebuildVisibleIndices() {
    const nextVisible = [];
    for (let i = 0; i < cards.length; i += 1) {
      if (matchesActiveFilter(cards[i])) {
        nextVisible.push(i);
      }
    }
    if (isShuffled) {
      shuffleInPlace(nextVisible);
    }
    visibleIndices = nextVisible;
  }

  function pruneNonMatchingVisible() {
    let adjustedIndex = currentIndex;
    const nextVisible = [];
    for (let pos = 0; pos < visibleIndices.length; pos += 1) {
      const cardIdx = visibleIndices[pos];
      if (matchesActiveFilter(cards[cardIdx])) {
        nextVisible.push(cardIdx);
      } else if (pos < currentIndex) {
        adjustedIndex -= 1;
      }
    }
    visibleIndices = nextVisible;
    if (visibleIndices.length === 0) {
      currentIndex = 0;
    } else {
      currentIndex = Math.min(Math.max(0, adjustedIndex), visibleIndices.length - 1);
    }
    isFlipped = false;
  }

  function getCurrentCard() {
    if (visibleIndices.length === 0) return null;
    return cards[visibleIndices[currentIndex]] ?? null;
  }

  function computeStats() {
    let mastered = 0;
    let review = 0;
    let unlearned = 0;
    for (const card of cards) {
      const status = getStatusForKey(getCardKey(card));
      if (status === 'mastered') mastered += 1;
      else if (status === 'review') review += 1;
      else unlearned += 1;
    }
    return {
      total: cards.length,
      unlearned,
      review,
      mastered,
    };
  }

  return {
    get currentCard() {
      return getCurrentCard();
    },
    get currentIndex() {
      return visibleIndices.length === 0 ? 0 : currentIndex;
    },
    get visibleCount() {
      return visibleIndices.length;
    },
    get visibleCards() {
      return visibleIndices.map((idx) => cards[idx]);
    },
    get cards() {
      return [...cards];
    },
    get totalCount() {
      return cards.length;
    },
    get filter() {
      return filter;
    },
    get isFlipped() {
      return isFlipped;
    },
    get isReversed() {
      return isReversed;
    },
    get isShuffled() {
      return isShuffled;
    },
    get currentStatus() {
      const card = getCurrentCard();
      return card ? getStatusForKey(getCardKey(card)) : null;
    },
    get isCurrentInReview() {
      const card = getCurrentCard();
      return card ? reviewSet.has(getCardKey(card)) : false;
    },
    get stats() {
      return computeStats();
    },

    next() {
      if (visibleIndices.length === 0) return;
      currentIndex = (currentIndex + 1) % visibleIndices.length;
      isFlipped = false;
    },
    prev() {
      if (visibleIndices.length === 0) return;
      currentIndex = (currentIndex - 1 + visibleIndices.length) % visibleIndices.length;
      isFlipped = false;
    },
    flip() {
      if (visibleIndices.length === 0) return;
      isFlipped = !isFlipped;
    },
    resetFlip() {
      isFlipped = false;
    },
    toggleReverse() {
      isReversed = !isReversed;
      isFlipped = false;
    },
    toggleShuffle() {
      if (visibleIndices.length === 0 && !isShuffled) return;
      isShuffled = !isShuffled;
      if (isShuffled) {
        shuffleInPlace(visibleIndices);
      } else {
        rebuildVisibleIndices();
      }
      currentIndex = 0;
      isFlipped = false;
    },
    setFilter(nextFilter) {
      if (!VALID_FILTERS.has(nextFilter)) {
        throw new RangeError(`Invalid filter: ${nextFilter}`);
      }
      filter = nextFilter;
      rebuildVisibleIndices();
      currentIndex = 0;
      isFlipped = false;
    },
    markStatus(status) {
      if (status !== 'mastered' && status !== 'review') {
        throw new RangeError(`Invalid card status: ${status}`);
      }
      const card = getCurrentCard();
      if (!card) return;
      const key = getCardKey(card);
      if (status === 'mastered') {
        masteredSet.add(key);
        reviewSet.delete(key);
      } else {
        reviewSet.add(key);
        masteredSet.delete(key);
      }
      if (filter !== 'all' && !matchesActiveFilter(card)) {
        pruneNonMatchingVisible();
      } else {
        currentIndex = (currentIndex + 1) % visibleIndices.length;
        isFlipped = false;
      }
    },
    toggleReview() {
      const card = getCurrentCard();
      if (!card) return;
      const key = getCardKey(card);
      if (reviewSet.has(key)) {
        reviewSet.delete(key);
      } else {
        reviewSet.add(key);
        masteredSet.delete(key);
      }
      if (filter !== 'all' && !matchesActiveFilter(card)) {
        pruneNonMatchingVisible();
      }
    },
    mergeCards(incomingCards, mode = 'append') {
      if (mode !== 'append' && mode !== 'replace') {
        throw new RangeError(`Invalid merge mode: ${mode}`);
      }
      if (mode === 'replace') {
        cards = [...incomingCards];
        masteredSet.clear();
        reviewSet.clear();
      } else {
        const cardMap = new Map();
        for (const card of cards) {
          cardMap.set(getCardKey(card), card);
        }
        for (const card of incomingCards) {
          cardMap.set(getCardKey(card), card);
        }
        cards = Array.from(cardMap.values());
      }
      rebuildVisibleIndices();
      currentIndex = 0;
      isFlipped = false;
    },
    setCards(nextCards) {
      cards = [...nextCards];
      rebuildVisibleIndices();
      currentIndex = 0;
      isFlipped = false;
    },
    resetProgress() {
      masteredSet.clear();
      reviewSet.clear();
      rebuildVisibleIndices();
      currentIndex = 0;
      isFlipped = false;
    },
    clear() {
      cards = [];
      masteredSet.clear();
      reviewSet.clear();
      visibleIndices = [];
      currentIndex = 0;
      isFlipped = false;
      isShuffled = false;
    },
    getSnapshot() {
      return {
        cards: [...cards],
        mastered: [...masteredSet],
        review: [...reviewSet],
      };
    },
  };
}
