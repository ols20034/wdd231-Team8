// api.js: everything that talks to the Open Library API lives here.
// Docs: https://openlibrary.org/developers/api

const BASE = 'https://openlibrary.org';
// editions.* + lang=en asks Open Library for the best English edition of each work,
// so we can show "The Castle" instead of the original "Das Schloß".
const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,cover_i,editions,editions.title,editions.language';

// Open Library can be slow. After this long we give up so the page can offer a Retry
// button instead of spinning forever.
const TIMEOUT_MS = 10000;

// Shared helper: fetch a URL and return the parsed JSON, or throw a readable error.
async function getJson(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Open Library took too long to answer');
    throw error;
  }
  if (!response.ok) {
    throw new Error(`Open Library returned ${response.status}`);
  }
  return response.json();
}

// Open Library merges duplicate works. The old ID then returns
// { type: { key: "/type/redirect" }, location: "/works/OL...W" }, so follow it (at most twice).
async function getWork(workId) {
  let work = await getJson(`${BASE}/works/${encodeURIComponent(workId)}.json`);
  for (let hops = 0; hops < 2 && work.type?.key === '/type/redirect' && work.location; hops++) {
    work = await getJson(`${BASE}${work.location}.json`);
  }
  if (!work.title) throw new Error(`Work ${workId} has no title`);
  return work;
}

// "/works/OL45804W" -> "OL45804W"
export function workIdFromKey(key) {
  return key.split('/').pop();
}

// Use the English edition's title when the work's title is in another language.
// If they only differ by capitalization, keep the work's title (it's usually cleaner).
function englishTitle(doc) {
  const edition = doc.editions && doc.editions.docs && doc.editions.docs[0];
  const isEnglish = edition && edition.title && (edition.language || []).includes('eng');
  if (isEnglish && edition.title.toLowerCase() !== doc.title.toLowerCase()) {
    return edition.title;
  }
  return doc.title;
}

// Turn one raw search result into the small object the rest of the app uses.
function toBookSummary(doc) {
  return {
    id: workIdFromKey(doc.key),
    title: englishTitle(doc),
    author: doc.author_name ? doc.author_name[0] : 'Unknown author',
    year: doc.first_publish_year || null,
    coverId: doc.cover_i || null,
  };
}

// type is "title", "author", or "subject" (the values in the Search by drop-down).
export async function searchBooks(query, type = 'title', limit = 12) {
  const allowed = ['title', 'author', 'subject'];
  const field = allowed.includes(type) ? type : 'title';
  const url = `${BASE}/search.json?${field}=${encodeURIComponent(query)}&limit=${limit}&lang=en&fields=${SEARCH_FIELDS}`;
  const data = await getJson(url);
  return data.docs.map(toBookSummary);
}

// Books shown on the home page before the user searches.
// A hand-picked list of Open Library work IDs. All of them are fetched in ONE search
// request (key:(... OR ...)) instead of one request per title, so the page only waits
// on a single API call (this keeps Lighthouse performance at 100). Using exact IDs also
// means no duplicate books and no wrong editions.
const FEATURED_WORK_IDS = [
  'OL27482W', // The Hobbit
  'OL893414W', // Dune
  'OL3140822W', // To Kill a Mockingbird
  'OL1168083W', // Nineteen Eighty-Four
  'OL66554W', // Pride and Prejudice
  'OL468431W', // The Great Gatsby
  'OL3335245W', // The Catcher in the Rye
  'OL27448W', // The Lord of the Rings
  'OL1095427W', // Jane Eyre
  'OL103123W', // Fahrenheit 451
  'OL5819456W', // The Book Thief
  'OL64365W', // Brave New World
];

export async function getPopularBooks() {
  const keys = FEATURED_WORK_IDS.map((id) => `/works/${id}`).join(' OR ');
  const query = encodeURIComponent(`key:(${keys})`);
  const url = `${BASE}/search.json?q=${query}&limit=${FEATURED_WORK_IDS.length}&lang=en&fields=${SEARCH_FIELDS}`;
  const data = await getJson(url);
  const books = data.docs.map(toBookSummary);
  // Open Library returns them in its own order; put them back in our list's order.
  return books.sort((a, b) => FEATURED_WORK_IDS.indexOf(a.id) - FEATURED_WORK_IDS.indexOf(b.id));
}

// Full details for one work, plus its author names (they come from a separate endpoint).
export async function getBook(workId) {
  // Ask for the work and its English title at the same time.
  const [work, titleResult] = await Promise.all([
    getWork(workId),
    getJson(`${BASE}/search.json?q=key:/works/${encodeURIComponent(workId)}&lang=en&fields=key,title,first_publish_year,editions,editions.title,editions.language`)
      .catch(() => null), // if this fails we just use the original title
  ]);
  const searchDoc = titleResult?.docs?.[0];

  // Most works list authors as { author: { key } }, but a few use { key } directly.
  const authorKeys = (work.authors || [])
    .map((a) => a.author?.key || a.key)
    .filter(Boolean)
    .slice(0, 2);
  const authors = await Promise.all(
    authorKeys.map((key) =>
      getJson(`${BASE}${key}.json`)
        .then((author) => author.name)
        .catch(() => null) // one missing author shouldn't break the page
    )
  );

  // description is sometimes a string and sometimes { type, value }
  let description = '';
  if (typeof work.description === 'string') {
    description = work.description;
  } else if (work.description && work.description.value) {
    description = work.description.value;
  }

  return {
    id: workId, // keep the ID from the URL so books saved under an old ID still match
    title: searchDoc ? englishTitle(searchDoc) : work.title,
    author: authors.filter(Boolean).join(', ') || 'Unknown author',
    description,
    // the search index's year is more reliable than the work record's date
    firstPublished: (searchDoc && searchDoc.first_publish_year) || work.first_publish_date || null,
    subjects: (work.subjects || []).slice(0, 6),
    coverId: work.covers ? work.covers.find((id) => id > 0) || null : null,
  };
}

// size: "S", "M", or "L". default=false makes a missing cover return 404 so we can show our placeholder.
export function coverUrl(coverId, size = 'M') {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false`;
}
