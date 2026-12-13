// storage.js: everything that reads or writes localStorage lives here.

const KEY = 'shelfwise-books';
const SORT_KEY = 'shelfwise-sort';

export const SHELF_NAMES = {
  'to-read': 'Want to Read',
  reading: 'Currently Reading',
  finished: 'Finished',
};

// Storage can be blocked (some private-browsing modes) or full. These two helpers
// never throw, so a storage problem can't stop the rest of the page from working.
// store is 'localStorage' or 'sessionStorage' (a name, because even touching
// window.localStorage throws when storage is blocked).
function read(store, key) {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

// Returns true if the value was saved.
function write(store, key, value) {
  try {
    window[store].setItem(key, value);
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

// Anything read back from localStorage could have been edited by hand, so only keep
// entries that look like a real saved book, and clean up the fields we display.
function cleanBook(book) {
  if (!book || typeof book.id !== 'string' || !SHELF_NAMES[book.shelf]) return null;
  const rating = Number(book.rating);
  return {
    ...book,
    title: String(book.title ?? 'Untitled'),
    author: String(book.author ?? 'Unknown author'),
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
    coverId: Number.isInteger(book.coverId) ? book.coverId : null,
  };
}

// Returns an array of saved books. Bad or missing data gives an empty array.
export function getShelf() {
  try {
    const books = JSON.parse(read('localStorage', KEY));
    return Array.isArray(books) ? books.map(cleanBook).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function setShelf(books) {
  return write('localStorage', KEY, JSON.stringify(books));
}

export function getSavedBook(id) {
  return getShelf().find((book) => book.id === id) || null;
}

// book looks like { id, title, author, coverId, shelf, rating, dateStarted, dateFinished, notes, favorite }
// If the book is already saved it gets replaced, otherwise it's added.
// Returns false if the browser wouldn't let us save.
export function saveBook(book) {
  const books = getShelf().filter((saved) => saved.id !== book.id);
  books.unshift({ ...book, savedAt: new Date().toISOString() });
  return setShelf(books);
}

// Change some fields on a saved book and keep its place in the list.
// Used by the quick "Start reading" button on My Shelves.
export function updateBook(id, changes) {
  return setShelf(getShelf().map((book) => (book.id === id ? { ...book, ...changes } : book)));
}

// Removes a book and returns where it was, so "Undo" can put it back in the same spot.
export function removeBook(id) {
  const books = getShelf();
  const index = books.findIndex((book) => book.id === id);
  if (index === -1) return null;
  const [removed] = books.splice(index, 1);
  setShelf(books);
  return { book: removed, index };
}

// Undo for removeBook()
export function restoreBook({ book, index }) {
  const books = getShelf().filter((saved) => saved.id !== book.id);
  books.splice(Math.min(index, books.length), 0, book);
  return setShelf(books);
}

// Remember how the user likes search results sorted.
const SORT_OPTIONS = ['relevance', 'new', 'old', 'title'];

export function getSortPreference() {
  const saved = read('localStorage', SORT_KEY);
  return SORT_OPTIONS.includes(saved) ? saved : 'relevance';
}

export function setSortPreference(value) {
  write('localStorage', SORT_KEY, value);
}

// Remember the last search for this browser tab (sessionStorage), so coming back
// from a book page or the My Shelves page brings the same results back.
const SEARCH_KEY = 'shelfwise-last-search';

export function getLastSearch() {
  try {
    return JSON.parse(read('sessionStorage', SEARCH_KEY));
  } catch {
    return null;
  }
}

export function setLastSearch(query, type) {
  write('sessionStorage', SEARCH_KEY, JSON.stringify({ query, type }));
}

export function clearLastSearch() {
  try {
    window.sessionStorage.removeItem(SEARCH_KEY);
  } catch {
    // storage blocked: nothing to clear
  }
}
