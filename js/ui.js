// ui.js: functions that build HTML from data and put it on the page.

import { coverUrl } from './api.js';
import { SHELF_NAMES } from './storage.js';
import { bookUrl, moveBookUrl, shelfUrl } from './url.js';

// Text from the API goes inside our HTML (including attributes like alt="..." and
// aria-label="..."), so escape it first. The textContent/innerHTML trick only escapes
// & < >, so quotes are replaced too. Otherwise a title with a " in it could end the
// attribute early and add its own attributes (like onfocus="...").
export function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// Pick one of the six placeholder colors (.cover-1 to .cover-6) based on the id,
// so the same book always gets the same color.
function placeholderClass(id) {
  let total = 0;
  for (const char of id) total += char.charCodeAt(0);
  return `cover-${(total % 6) + 1}`;
}

function placeholderCover(book, extraClass = '') {
  return `<div class="cover ${placeholderClass(book.id)} ${extraClass}" aria-hidden="true"><span>${escapeHtml(book.title)}</span></div>`;
}

// Which cover files the browser can choose from, and how wide the cover is shown, for each
// place we use covers. (Before, every cover used the card's list, so the big cover on the
// book page could never load the L image and looked blurry on high-res screens.)
const COVER_SOURCES = {
  S: { files: [['S', 80], ['M', 180]], sizes: '70px' }, // My Shelves list
  M: { files: [['S', 80], ['M', 180]], sizes: '(max-width: 768px) 80px, 180px' }, // search cards
  L: { files: [['M', 180], ['L', 500]], sizes: '220px' }, // book page
};

// Real cover image if Open Library has one, otherwise a colored placeholder.
// alt is empty on cards because the title is right underneath it.
// priority = true for the first few cards so they load right away (helps Lighthouse LCP).
function coverMarkup(book, size, extraClass = '', alt = '', priority = false) {
  if (!book.coverId) return placeholderCover(book, extraClass);

  const { files, sizes } = COVER_SOURCES[size];
  const srcset = files.map(([fileSize, width]) => `${coverUrl(book.coverId, fileSize)} ${width}w`).join(', ');

  return `<img
    class="cover cover-img ${extraClass}"
    src="${coverUrl(book.coverId, size)}"
    srcset="${srcset}"
    sizes="${sizes}"
    alt="${escapeHtml(alt)}"
    width="180"
    height="270"
    loading="${priority ? 'eager' : 'lazy'}"
    fetchpriority="${priority ? 'high' : 'auto'}"
    decoding="async"
    data-id="${escapeHtml(book.id)}"
    data-title="${escapeHtml(book.title)}">`;
}


// If a cover image fails to load, swap it for the placeholder.
function handleBrokenCovers(container) {
  container.querySelectorAll('img.cover-img').forEach((img) => {
    img.addEventListener('error', () => {
      const extra = [...img.classList].filter((c) => c !== 'cover' && c !== 'cover-img').join(' ');
      img.outerHTML = placeholderCover({ id: img.dataset.id, title: img.dataset.title }, extra);
    }, { once: true });
  });
}

// Loading spinner / error / empty messages share one style.
export function showMessage(container, text, type = 'info') {
  const spinner = type === 'loading' ? '<span class="spinner" aria-hidden="true"></span>' : '';
  container.innerHTML = `<li class="message message-${type}">${spinner}${escapeHtml(text)}</li>`;
}

// Home page: one card per search result. Each card links to book.html?id=... (URL parameter).
export function renderBookCards(books, container) {
  container.innerHTML = books.map((book, index) => `
    <li class="book-card" style="--delay: ${index * 60}ms">
      <a href="${bookUrl(book.id)}">
        ${coverMarkup(book, 'M', '', '', index < 4)}
        <h3 class="book-title">${escapeHtml(book.title)}</h3>
        <p class="book-author">${escapeHtml(book.author)}</p>
        <p class="book-year">${book.year ?? 'Year unknown'}</p>
      </a>
    </li>`).join('');
  handleBrokenCovers(container);
}

// Book page: fill in the <article> with the book's details.
export function renderBookDetail(book, article) {
  const description = book.description
    // keep the first paragraph and strip Markdown links like [text](url) down to "text"
    ? escapeHtml(book.description.trim().split(/\n\s*\n/)[0].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'))
    : 'No description available for this book.';

  const subjects = book.subjects.length
    ? `<ul class="tag-list" aria-label="Subjects">${book.subjects.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>`
    : '';

  article.innerHTML = `
    ${coverMarkup(book, 'L', 'cover-large', `Cover of ${book.title}`)}
    <div class="book-info">
      <h1>${escapeHtml(book.title)}</h1>
      <p class="book-author">by ${escapeHtml(book.author)}</p>
      <dl class="book-meta">
        <div><dt>First published</dt><dd>${escapeHtml(book.firstPublished || 'Unknown')}</dd></div>
        <div><dt>Open Library ID</dt><dd>${escapeHtml(book.id)}</dd></div>
      </dl>
      <p class="book-description">${description}</p>
      ${subjects}
    </div>`;
  handleBrokenCovers(article);
}

function stars(rating) {
  if (!rating) return '';
  const n = Number(rating);
  // role="img" makes screen readers use the label instead of reading "black star" five times
  // (aria-label on a plain <span> is ignored by most screen readers).
  return `<span class="rating" role="img" aria-label="Rated ${n} out of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}

// The "next step" button for a book, based on where it is now:
//   Want to Read      -> Start reading (saved right here, no form needed)
//   Currently Reading -> Mark finished (opens the book page to add a rating and finish date)
//   Finished          -> nothing; Edit still lets you change anything
function nextStepButton(book) {
  const title = escapeHtml(book.title);
  if (book.shelf === 'to-read') {
    return `<button type="button" class="btn btn-primary btn-small" data-start="${escapeHtml(book.id)}"
      aria-label="Start reading ${title}">Start reading</button>`;
  }
  if (book.shelf === 'reading') {
    return `<a class="btn btn-primary btn-small" href="${moveBookUrl(book.id, 'finished')}"
      aria-label="Mark finished: ${title}">Mark finished</a>`;
  }
  return '';
}

// My Shelves page: one row per saved book, with buttons to move it along, edit it, or remove it.
export function renderShelfList(books, container) {
  container.innerHTML = books.map((book, index) => `
    <li class="shelf-item" style="--delay: ${index * 60}ms">
      ${coverMarkup(book, 'S', 'cover-small')}
      <div class="shelf-item-info">
        <h2 class="book-title"><a href="${bookUrl(book.id)}">${escapeHtml(book.title)}</a></h2>
        <p class="book-author">${escapeHtml(book.author)}</p>
        <p>
          <span class="badge badge-${book.shelf}">${SHELF_NAMES[book.shelf]}</span>
          ${stars(book.rating)}
          ${book.favorite ? '<span class="favorite" role="img" aria-label="Favorite">♥</span>' : ''}
        </p>
      </div>
      <div class="shelf-actions">
        ${nextStepButton(book)}
        <a class="btn btn-ghost btn-small" href="${bookUrl(book.id)}"
          aria-label="Edit shelf, rating, or dates for ${escapeHtml(book.title)}">Edit</a>
        <button type="button" class="btn btn-ghost btn-small" data-remove="${escapeHtml(book.id)}"
          aria-label="Remove ${escapeHtml(book.title)} from shelf">Remove</button>
      </div>
    </li>`).join('');
  handleBrokenCovers(container);
}

// The three number boxes at the top of My Shelves. Each one is a link to that shelf
// (shelves.html?shelf=...); main.js filters in place instead of reloading the page.
// The box for the shelf being shown gets aria-current so it's highlighted.
export function renderStats(books, container, activeShelf = 'all') {
  const boxes = [['to-read', 'Want to Read'], ['reading', 'Reading'], ['finished', 'Finished']];
  container.innerHTML = boxes.map(([shelf, label]) => {
    const count = books.filter((b) => b.shelf === shelf).length;
    const current = shelf === activeShelf ? ' aria-current="true"' : '';
    return `<li><a class="stat-link" href="${shelfUrl(shelf)}" data-shelf="${shelf}"${current}>
      <span class="stat-num">${count}</span> ${label}</a></li>`;
  }).join('');
}
