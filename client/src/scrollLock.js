// Stops the page behind an open sheet from scrolling.
// `overflow: hidden` alone is ignored by iOS Safari for touch scrolling, so the body is pinned with
// `position: fixed` at its current offset and put back where it was on release. Counted, because a
// modal can open on top of a drawer and both hold the lock.
let holders = 0;
let savedY = 0;

export function lockScroll() {
  holders += 1;
  if (holders > 1) return;
  savedY = window.scrollY;
  const { style } = document.body;
  style.position = 'fixed';
  style.top = `-${savedY}px`;
  style.left = '0';
  style.right = '0';
  style.width = '100%';
  document.documentElement.classList.add('scroll-lock');
}

export function unlockScroll() {
  if (holders === 0) return;
  holders -= 1;
  if (holders > 0) return;
  const { style } = document.body;
  style.position = '';
  style.top = '';
  style.left = '';
  style.right = '';
  style.width = '';
  document.documentElement.classList.remove('scroll-lock');
  window.scrollTo(0, savedY);
}
