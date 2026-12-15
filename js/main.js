// main.js: entry point loaded by every page (type="module").
// Sets up the menu, then runs the code for whichever page we're on (<body data-page="...">).

import { searchBooks, getPopularBooks, getBook } from './api.js';
import {
  getShelf, getSavedBook, saveBook, updateBook, removeBook, restoreBook,
  getSortPreference, setSortPreference, SHELF_NAMES,
  getLastSearch, setLastSearch, clearLastSearch,
} from './storage.js';
import {
  renderBookCards, renderBookDetail, renderShelfList, renderStats, showMessage,
} from './ui.js';
import {
  validateForm, liveValidate, readForm, fillForm, updateShelfFields, today,
} from './form.js';
import { setupNav } from './nav.js';
import { getParam, updateParams, shelfUrl, bookUrl } from './url.js';
import { showSaved, showUndo, showProblem } from './notify.js';

const STORAGE_PROBLEM = 'Your browser blocked saving (private browsing or full storage). Try a regular window.';

setupNav();

const page = document.body.dataset.page;
if (page === 'home') initHome();
if (page === 'book') initBook();
if (page === 'shelves') initShelves();

/* ---------- Home / search page ---------- */
async function initHome() {
  const grid = document.querySelector('.book-grid');
  const heading = document.getElementById('results-heading');
  const status = document.getElementById('results-status');
  const sortSelect = document.getElementById('sort-results');
  const queryInput = document.getElementById('search-query');
  const typeSelect = document.getElementById('search-type');

  const clearButton = document.querySelector('.search-clear');

  // The search form submits with method="get", so the search ends up in the URL:
  // index.html?q=dune&type=title. Reading it back here means results can be bookmarked
  // and the Back button works.
  let query;
  let type;
  if (getParam('q') !== null) {
    // A search was just submitted. A blank search means "show me everything" (popular books).
    query = getParam('q').trim();
    type = getParam('type') || 'title';
    if (query) setLastSearch(query, type);
    else clearLastSearch();
  } else {
    // Came back to Search from another page: bring back the last search, if there was one.
    const last = getLastSearch();
    query = last ? last.query : '';
    type = last ? last.type : 'title';
    if (query) updateParams({ q: query, type });
  }
  if (!['title', 'author', 'subject'].includes(type)) type = 'title';
  queryInput.value = query;
  typeSelect.value = type;

  sortSelect.value = getSortPreference();
  let books = [];

  const draw = () => renderBookCards(sortBooks(books, sortSelect.value), grid);

  sortSelect.addEventListener('change', () => {
    setSortPreference(sortSelect.value);
    if (books.length) draw();
  });

  // Clear shows only while there's something to clear
  const updateClearButton = () => {
    clearButton.hidden = !queryInput.value.trim() && !query;
  };
  queryInput.addEventListener('input', updateClearButton);

  // Clear resets the search box, forgets the saved search, and goes back to popular books
  clearButton.addEventListener('click', () => {
    clearLastSearch();
    query = '';
    queryInput.value = '';
    typeSelect.value = 'title';
    updateParams({ q: null, type: null });
    updateClearButton();
    queryInput.focus();
    loadResults('', 'title');
  });

  // Each load gets a number. If the user starts a new load (Clear, Try again) before an
  // older one finishes, the older response is ignored so it can't replace newer results.
  let latestRequest = 0;

  async function loadResults(searchQuery, searchType) {
    const request = ++latestRequest;
    heading.textContent = searchQuery ? `Results for "${searchQuery}"` : 'Popular Reads';
    showMessage(grid, 'Loading books…', 'loading');
    books = [];
    try {
      const results = searchQuery ? await searchBooks(searchQuery, searchType) : await getPopularBooks();
      if (request !== latestRequest) return; // a newer search has started
      books = results;
      if (books.length === 0) {
        showMessage(grid, `No books found for "${searchQuery}". Try a different spelling or search by author.`);
        status.textContent = 'No results found.';
        return;
      }
      draw();
      status.textContent = `${books.length} books loaded.`;
    } catch (error) {
      if (request !== latestRequest) return; // a newer search has started
      console.error(error);
      showMessage(grid, "Couldn't reach Open Library. Check your connection and try again.", 'error');
      status.textContent = 'Error loading books.';
      // Retry button inside the error message runs the same search again
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-primary btn-small';
      retry.textContent = 'Try again';
      retry.addEventListener('click', () => loadResults(searchQuery, searchType));
      grid.querySelector('.message').append(retry);
    }
  }

  updateClearButton();
  loadResults(query, type);
}

function sortBooks(books, sortBy) {
  const copy = [...books];
  const year = (b) => b.year ?? 0;
  if (sortBy === 'new') copy.sort((a, b) => year(b) - year(a));
  if (sortBy === 'old') copy.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  if (sortBy === 'title') copy.sort((a, b) => a.title.localeCompare(b.title));
  return copy; // "relevance" keeps the API's order
}

/* ---------- Book detail page ---------- */
async function initBook() {
  const article = document.querySelector('.book-detail');
  const formSection = document.querySelector('.shelf-form-section');
  const form = document.getElementById('shelf-form');
  const status = document.getElementById('book-status');

  // URL parameter: book.html?id=OL45804W
  const id = getParam('id');
  if (!id || !/^OL\d+W$/.test(id)) {
    article.innerHTML = '<p class="message message-error">No book selected. <a href="index.html">Search for a book</a> to see its details.</p>';
    status.textContent = 'No book selected.';
    return;
  }

  let book;
  try {
    book = await getBook(id);
  } catch (error) {
    console.error(error);
    article.innerHTML = '<p class="message message-error">Sorry, we couldn\'t load this book. <a href="index.html">Back to search</a></p>';
    status.textContent = "Couldn't load this book.";
    return;
  }

  renderBookDetail(book, article);
  document.title = `${book.title} | Shelfwise`;
  status.textContent = `Loaded ${book.title} by ${book.author}.`;

  // Show the form now that we have a book to save
  formSection.hidden = false;
  form.bookId.value = book.id;
  liveValidate(form);

  const saved = getSavedBook(book.id);
  if (saved) {
    fillForm(form, saved);
    form.querySelector('button[type="submit"]').textContent = 'Update shelf';
    document.getElementById('form-heading').textContent = `On your ${SHELF_NAMES[saved.shelf]} shelf`;
  }

  // URL parameter: book.html?id=...&shelf=finished comes from "Mark finished" on My Shelves.
  // Pick that shelf, fill in today as the finish date, and take the user straight to the form.
  const moveTo = getParam('shelf');
  if (moveTo && SHELF_NAMES[moveTo]) {
    form.shelf.value = moveTo;
    updateShelfFields(form);
    if (moveTo === 'finished' && !form.dateFinished.value) form.dateFinished.value = today();
    const heading = document.getElementById('form-heading');
    heading.textContent = `Move to ${SHELF_NAMES[moveTo]}`;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    formSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    updateParams({ shelf: null }); // a refresh shouldn't keep re-picking the shelf
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    form.dataset.submitted = 'true';
    if (!validateForm(form)) return;

    const isUpdate = Boolean(getSavedBook(book.id));
    const entry = { id: book.id, title: book.title, author: book.author, coverId: book.coverId, ...readForm(form) };
    if (!saveBook(entry)) {
      showProblem(STORAGE_PROBLEM);
      return;
    }

    // Toast (wide screens) or dialog (phones) with a link straight to that shelf (URL parameter)
    showSaved({
      title: isUpdate ? 'Shelf updated' : 'Saved!',
      message: `"${book.title}" is on your ${SHELF_NAMES[entry.shelf]} shelf.`,
      linkHref: shelfUrl(entry.shelf),
      linkText: `View ${SHELF_NAMES[entry.shelf]} shelf`,
    });
    form.querySelector('button[type="submit"]').textContent = 'Update shelf';
    document.getElementById('form-heading').textContent = `On your ${SHELF_NAMES[entry.shelf]} shelf`;
  });
}

/* ---------- My Shelves page ---------- */
function initShelves() {
  const list = document.querySelector('.shelf-list');
  const stats = document.querySelector('.shelf-stats');
  const empty = document.querySelector('.empty-state');
  const emptyText = empty.querySelector('p');
  const filter = document.getElementById('shelf-filter');
  const status = document.getElementById('shelf-status');
  const heading = document.querySelector('.shelves-header h1');

  // URL parameter: shelves.html?shelf=finished opens with that filter chosen
  const startShelf = getParam('shelf');
  if (startShelf && SHELF_NAMES[startShelf]) filter.value = startShelf;

  function render() {
    const all = getShelf();
    const shown = filter.value === 'all' ? all : all.filter((b) => b.shelf === filter.value);

    renderStats(all, stats, filter.value);
    renderShelfList(shown, list);
    list.hidden = shown.length === 0;
    empty.hidden = shown.length > 0;
    emptyText.textContent = all.length === 0
      ? 'Your shelves are empty. Search for a book and save it to get started.'
      : `No books on your ${SHELF_NAMES[filter.value]} shelf yet.`;
  }

  filter.addEventListener('change', () => {
    // Keep the URL in sync so the filtered view can be bookmarked or shared
    updateParams({ shelf: filter.value === 'all' ? null : filter.value });
    render();
  });

  // Clicking a number box shows that shelf. It works like picking it in the drop-down,
  // so the drop-down, the URL, and the highlighted box all stay in sync.
  stats.addEventListener('click', (event) => {
    const link = event.target.closest('[data-shelf]');
    if (!link) return;
    event.preventDefault();
    filter.value = link.dataset.shelf;
    filter.dispatchEvent(new Event('change'));
    stats.querySelector(`[data-shelf="${link.dataset.shelf}"]`).focus(); // the box was re-drawn
  });

  // One listener on the list handles every Start reading and Remove button (event delegation)
  list.addEventListener('click', (event) => {
    const startButton = event.target.closest('[data-start]');
    if (startButton) {
      const book = getSavedBook(startButton.dataset.start);
      if (!book) return;
      // Keep a start date the user already entered unless it was planned for the future
      const started = book.dateStarted && book.dateStarted <= today() ? book.dateStarted : today();
      if (!updateBook(book.id, { shelf: 'reading', dateStarted: started, dateFinished: '', rating: null })) {
        showProblem(STORAGE_PROBLEM);
        return;
      }
      render();
      showSaved({
        title: 'Happy reading!',
        message: `"${book.title}" moved to Currently Reading.`,
        linkHref: shelfUrl('reading'),
        linkText: 'View Currently Reading',
      });
      heading.focus(); // the button is gone, so move keyboard focus somewhere sensible
      return;
    }

    const button = event.target.closest('[data-remove]');
    if (!button) return;
    // Remove right away (no "Are you sure?"), but offer Undo, since removing also
    // throws away the rating and notes.
    const removed = removeBook(button.dataset.remove);
    if (!removed) return;
    render();
    heading.focus(); // the button is gone, so move keyboard focus somewhere sensible
    showUndo({
      title: 'Removed',
      message: `"${removed.book.title}" was taken off your shelf.`,
      onUndo: () => {
        restoreBook(removed);
        render();
        status.textContent = `Put ${removed.book.title} back on your shelf.`;
        // The Undo button disappears with the toast, so put focus on the book that came back
        const restored = list.querySelector(`.book-title a[href="${bookUrl(removed.book.id)}"]`);
        if (restored) restored.focus();
        else heading.focus(); // it's on a shelf that's filtered out right now
      },
    });
  });

  render();
}
