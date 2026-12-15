// notify.js: the "Saved!" confirmation after the shelf form is submitted.
// Wide screens get a toast in the top-right corner; small screens (phones) get a
// dialog in the center with a View Shelf button. Both close themselves after a few
// seconds. The gold countdown bar's animation ends -> the message closes.

const SMALL_SCREEN = window.matchMedia('(max-width: 639px)');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const TOAST_MS = 5000;
const DIALOG_MS = 6000;

// Call fn when the countdown bar finishes. With reduced motion the bar doesn't animate,
// so use a plain timer instead.
function whenTimerEnds(timerEl, ms, fn) {
  timerEl.style.setProperty('--notify-duration', `${ms}ms`);
  if (REDUCED_MOTION.matches) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  }
  timerEl.addEventListener('animationend', fn, { once: true });
  return () => timerEl.removeEventListener('animationend', fn);
}

/* ---------- Toast ---------- */
// The live region is added as soon as this module loads. Screen readers only announce
// changes to a live region that already exists, so creating it at the same moment as the
// first toast meant the first "Saved!" could go unannounced.
const region = document.createElement('div');
region.className = 'toast-region';
region.setAttribute('aria-live', 'polite');
document.body.append(region);

// action is optional: { text: 'Undo', onClick() {} } adds a button to the toast.
function showToast({ title, message, linkHref, linkText, action, ms = TOAST_MS, isError = false }) {
  const toast = document.createElement('div');
  toast.className = isError ? 'toast toast-error' : 'toast';
  toast.innerHTML = `
    <span class="notify-icon" aria-hidden="true">${isError ? '!' : '✓'}</span>
    <div class="toast-body">
      <p class="toast-title"></p>
      <p class="toast-message"></p>
    </div>
    <button type="button" class="toast-close" aria-label="Dismiss">&times;</button>
    <span class="notify-timer" aria-hidden="true"></span>`;
  // textContent so book titles can't inject HTML
  toast.querySelector('.toast-title').textContent = title;
  toast.querySelector('.toast-message').textContent = message;
  const body = toast.querySelector('.toast-body');

  if (linkHref) {
    const link = document.createElement('a');
    link.className = 'toast-link';
    link.href = linkHref;
    link.textContent = linkText;
    body.append(link);
  }

  // Where keyboard focus was before the toast took it (see the action button below)
  let returnFocusTo = null;

  const dismiss = () => {
    if (toast.classList.contains('is-leaving')) return;
    toast.classList.add('is-leaving');
    // If focus is still inside the toast (e.g. the user pressed the X), put it back where
    // it was so it doesn't get lost when the toast is removed.
    if (returnFocusTo && toast.contains(document.activeElement)) returnFocusTo.focus();
    // remove after the slide-out animation (or right away with reduced motion)
    setTimeout(() => toast.remove(), REDUCED_MOTION.matches ? 0 : 250);
  };

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-ghost btn-small toast-action';
    button.textContent = action.text;
    button.addEventListener('click', () => {
      action.onClick();
      dismiss();
    });
    body.append(button);
  }

  toast.querySelector('.toast-close').addEventListener('click', dismiss);
  const stop = whenTimerEnds(toast.querySelector('.notify-timer'), ms, dismiss);
  // CSS pauses the countdown bar on hover/focus. With reduced motion there's no bar,
  // so hovering or focusing the toast keeps it open until it's dismissed.
  if (REDUCED_MOTION.matches) {
    toast.addEventListener('pointerenter', stop);
    toast.addEventListener('focusin', stop);
  }
  region.append(toast);

  // A toast with a button (like Undo) is added at the end of the page, so a keyboard user
  // would have to Tab past every book and the footer before it timed out. Move focus onto
  // the button instead. Focus inside the toast also pauses the countdown.
  if (action) {
    returnFocusTo = document.activeElement;
    body.querySelector('.toast-action').focus();
  }
}

/* ---------- Dialog ---------- */
let dialog;
let stopTimer = () => {};

function buildDialog() {
  dialog = document.createElement('dialog');
  dialog.className = 'save-dialog';
  dialog.setAttribute('aria-labelledby', 'save-dialog-title');
  dialog.setAttribute('aria-describedby', 'save-dialog-message');
  dialog.innerHTML = `
    <span class="notify-icon" aria-hidden="true">✓</span>
    <h2 id="save-dialog-title"></h2>
    <p id="save-dialog-message"></p>
    <div class="save-dialog-actions">
      <a class="btn btn-primary save-dialog-link"></a>
      <button type="button" class="btn btn-ghost save-dialog-close">Keep browsing</button>
    </div>
    <span class="notify-timer" aria-hidden="true"></span>`;

  dialog.querySelector('.save-dialog-close').addEventListener('click', () => dialog.close());
  // Clicking the dark backdrop closes it too
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  // If the user starts interacting, don't close it out from under them
  const hold = () => {
    dialog.classList.add('is-held');
    stopTimer();
  };
  dialog.addEventListener('pointerdown', hold);
  dialog.addEventListener('keydown', hold);
  dialog.addEventListener('close', stopTimer);

  document.body.append(dialog);
}

function showDialog({ title, message, linkHref, linkText }) {
  if (!dialog) buildDialog();
  dialog.querySelector('#save-dialog-title').textContent = title;
  dialog.querySelector('#save-dialog-message').textContent = message;
  const link = dialog.querySelector('.save-dialog-link');
  link.href = linkHref;
  link.textContent = linkText;

  // Restart the countdown bar from full
  stopTimer();
  dialog.classList.remove('is-held');
  const oldTimer = dialog.querySelector('.notify-timer');
  const timer = oldTimer.cloneNode();
  oldTimer.replaceWith(timer);
  stopTimer = whenTimerEnds(timer, DIALOG_MS, () => dialog.close());

  if (!dialog.open) dialog.showModal();
}

// One call for the page: picks the toast or the dialog based on screen width.
export function showSaved(details) {
  if (SMALL_SCREEN.matches) showDialog(details);
  else showToast(details);
}

// A toast with a button, e.g. "Removed. [Undo]". Always a toast (on phones too) so it
// doesn't block the page, and it stays up longer so there's time to press the button.
export function showUndo({ title, message, onUndo }) {
  showToast({ title, message, action: { text: 'Undo', onClick: onUndo }, ms: 8000 });
}

// Something went wrong (for example, the browser wouldn't let us save).
export function showProblem(message) {
  showToast({ title: "Couldn't save", message, ms: 8000, isError: true });
}
