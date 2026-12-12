(function () {
  'use strict';
  const intro = document.getElementById('creatorIntro');
  const logo = document.getElementById('creatorLogo');
  const quote = document.getElementById('introQuote');
  const enter = document.getElementById('introEnter');
  if (!intro || !logo) return;
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const timers = new Set();
  const content = [...document.querySelectorAll('#app, .ranking-dialog')];
  const inertBefore = content.map(node => Boolean(node.inert));
  let done = false;
  let started = false;
  let reading = false;
  let leaving = false;

  function later(fn, delay) {
    const id = setTimeout(() => { timers.delete(id); fn(); }, delay);
    timers.add(id);
    return id;
  }
  function finish() {
    if (done) return;
    done = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    logo.removeEventListener('load', revealLogo);
    logo.removeEventListener('error', showQuote);
    intro.removeEventListener('click', leaveQuote);
    window.removeEventListener?.('slice-pop:challenge-unavailable', finish);
    motion?.removeEventListener?.('change', onMotion);
    intro.removeEventListener('animationend', onFailsafe);
    intro.hidden = true;
    content.forEach((node, index) => { node.inert = inertBefore[index]; });
    window.dispatchEvent?.(new Event('slice-pop:intro-finished'));
    if (intro.contains(document.activeElement)) {
      const lobby = document.getElementById('startScreen');
      const entry = lobby && !lobby.classList.contains('hidden') ? 'playBtn' : 'enterCourtBtn';
      document.getElementById(entry)?.focus({ preventScroll: true });
    }
  }
  function revealLogo() {
    if (done || started || reading) return;
    started = true;
    clearTimeout(loadTimeout);
    timers.delete(loadTimeout);
    // Establish the transparent first frame even when the image is cached.
    void logo.offsetWidth;
    intro.classList.add('is-visible');
    later(() => {
      intro.classList.add('is-leaving');
      later(showQuote, 500);
    }, 1600); // 600 ms fade-in + 1000 ms at full visibility.
  }
  function showQuote() {
    if (done || reading) return;
    const item = window.TennisSlicePopIntroQuotes?.pick();
    if (!item || !quote || !enter) { finish(); return; }
    reading = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    document.getElementById('introQuoteText').textContent = item.text;
    document.getElementById('introQuoteAuthor').textContent = item.author;
    logo.hidden = true;
    quote.hidden = false;
    intro.setAttribute('aria-describedby', 'introQuoteText introQuoteAuthor');
    intro.classList.add('is-quote');
    intro.focus({ preventScroll: true });
  }
  function leaveQuote() {
    if (!reading || leaving) return;
    leaving = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    intro.classList.add('is-quote-leaving');
    if (motion?.matches) finish();
    else later(() => {
      intro.classList.add('is-revealing');
      later(finish, 500);
    }, 350);
  }
  function onMotion(event) {
    if (!event.matches) return;
    if (leaving) finish();
    else showQuote();
  }
  function onFailsafe(event) {
    if (event.target === intro && event.animationName === 'introFailsafe') finish();
  }

  // Auth captures the return before the SDK removes the callback parameters.
  const auth = window.TennisSlicePopRankingAdapter?.state;
  const navigation = window.performance?.getEntriesByType?.('navigation')?.[0];
  const usedChallenge = document.getElementById('usedMatchInviteDialog');
  if (auth?.returned || auth?.recovery || navigation?.type === 'reload' ||
      usedChallenge?.open || window.TennisSlicePopLobby?.hasIncomingDuel) { finish(); return; }
  window.addEventListener?.('slice-pop:challenge-unavailable', finish, { once: true });
  content.forEach(node => { node.inert = true; });
  motion?.addEventListener?.('change', onMotion);
  intro.addEventListener('animationend', onFailsafe);
  intro.addEventListener('click', leaveQuote);
  if (motion?.matches) { showQuote(); return; }
  intro.focus({ preventScroll: true });
  // Neither a slow image nor a failed load should block guest play.
  const loadTimeout = later(showQuote, 3000);
  logo.addEventListener('load', revealLogo);
  logo.addEventListener('error', showQuote);
  if (logo.complete) {
    if (logo.naturalWidth > 0) revealLogo();
    else showQuote();
  }
})();
