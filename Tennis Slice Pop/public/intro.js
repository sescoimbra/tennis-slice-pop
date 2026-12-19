(function () {
  'use strict';
  const intro = document.getElementById('creatorIntro');
  const logo = document.getElementById('creatorLogo');
  const quote = document.getElementById('introQuote');
  const enter = document.getElementById('introEnter');
  const scene = document.getElementById('introScene');
  const courtArt = document.getElementById('introCourtArt');
  const menuBrand = document.querySelector('#startScreen .court-wordmark');
  const sceneStorageKey = 'slice-pop-intro-surface';
  if (!intro || !logo) return;
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const timers = new Set();
  const content = [...document.querySelectorAll('#app, .ranking-dialog')];
  const inertBefore = content.map(node => Boolean(node.inert));
  let done = false;
  let started = false;
  let reading = false;
  let leaving = false;
  let brandObserver;

  function showGameBrand() {
    if (!menuBrand?.getBoundingClientRect) return;
    const gameBrand = menuBrand.cloneNode(true);
    gameBrand.classList.add('intro-game-brand');
    gameBrand.setAttribute('aria-hidden', 'true');
    intro.append(gameBrand);
    menuBrand.classList.add('is-behind-intro-brand');

    const syncBrand = () => {
      if (done) return;
      const { left, top } = menuBrand.getBoundingClientRect();
      const tennis = getComputedStyle(menuBrand.querySelector('.brand-tennis'));
      gameBrand.style.left = `${left}px`;
      gameBrand.style.top = `${top}px`;
      gameBrand.style.fontSize = getComputedStyle(menuBrand).fontSize;
      gameBrand.style.setProperty('--intro-tennis-size', tennis.fontSize);
      gameBrand.style.setProperty('--intro-tennis-gap', tennis.marginBottom);
    };
    syncBrand();
    brandObserver = new ResizeObserver(syncBrand);
    brandObserver.observe(menuBrand);
    brandObserver.observe(menuBrand.parentElement);
    brandObserver.observe(document.getElementById('startScreen'));
  }

  function prepareCourtArt() {
    const courts = ['clay', 'hard', 'grass'];
    let previous;
    try { previous = localStorage.getItem(sceneStorageKey); } catch (_) {}
    const choices = courts.filter(court => court !== previous);
    const surface = choices[Math.floor(Math.random() * choices.length)];
    const src = `assets/intro-court-${surface}.webp`;
    intro.dataset.introSurface = surface;
    scene.style.setProperty('--intro-court-image', `url("${src}")`);
    courtArt.addEventListener('error', () => { courtArt.hidden = true; }, { once: true });
    courtArt.setAttribute('src', src);
  }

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
    motion?.removeEventListener?.('change', onMotion);
    intro.removeEventListener('animationend', onFailsafe);
    brandObserver?.disconnect();
    intro.hidden = true;
    menuBrand?.classList.remove('is-behind-intro-brand');
    content.forEach((node, index) => { node.inert = inertBefore[index]; });
    window.dispatchEvent?.(new Event('slice-pop:intro-finished'));
    if (intro.contains(document.activeElement)) {
      document.getElementById('playBtn')?.focus({ preventScroll: true });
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
    const sentences = item.text.split(/(?<=[.!?])\s+/);
    const quoteText = document.getElementById('introQuoteText');
    sentences.forEach((sentence, index) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = index < sentences.length - 1 ? `${sentence} ` : sentence;
      quoteText.append(paragraph);
    });
    document.getElementById('introQuoteAuthor').textContent = item.author;
    quote.classList.toggle('long-quote', item.text.length > 105);
    logo.hidden = true;
    scene.hidden = false;
    try { localStorage.setItem(sceneStorageKey, intro.dataset.introSurface); } catch (_) {}
    quote.hidden = false;
    intro.setAttribute('aria-describedby', 'introQuoteText introQuoteAuthor');
    intro.classList.add('is-quote');
    showGameBrand();
    intro.focus({ preventScroll: true });
    window.dispatchEvent?.(new Event('slice-pop:intro-quote'));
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
      usedChallenge?.open) { finish(); return; }
  prepareCourtArt();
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
