(function (root) {
  'use strict';
  const { t } = root.TennisSlicePopI18n;
  const storageKey = 'slice-pop-surface';
  const surfaces = Object.freeze({ clay: 'clayName', hard: 'hardName', grass: 'grassName' });
  let current = 'clay';
  let pending = null;
  try {
    const saved = localStorage.getItem(storageKey);
    if (Object.hasOwn(surfaces, saved)) current = saved;
  } catch (e) { /* Private browsing still gets a working court. */ }

  function paint() {
    document.documentElement.dataset.surface = current;
    document.querySelectorAll('[data-court-name]').forEach(label => { label.textContent = t(surfaces[current]); });
  }
  function choose(surface) {
    pending = surface;
    for (const button of document.querySelectorAll('[data-surface-option]')) {
      button.setAttribute('aria-pressed', String(button.dataset.surfaceOption === pending));
    }
    document.getElementById('enterCourtBtn').hidden = !pending;
    document.getElementById('courtDifficultyHint').classList.toggle('is-chosen', Boolean(pending));
  }
  function select(surface) {
    if (!Object.hasOwn(surfaces, surface)) return false;
    current = surface;
    paint();
    try { localStorage.setItem(storageKey, current); } catch (e) { /* Keep the selection for this session. */ }
    return true;
  }
  function showLobby() {
    root.TennisSlicePopGame?.refreshProgress?.();
    document.getElementById('endScreen').classList.add('hidden');
    document.getElementById('courtSelectScreen').classList.add('hidden');
    document.getElementById('startScreen').classList.remove('hidden');
    root.TennisSlicePopGame?.syncMusic?.();
    document.getElementById('playBtn')?.focus({ preventScroll: true });
  }
  function showCourtSelection(requiredSurface) {
    document.getElementById('endScreen').classList.add('hidden');
    document.getElementById('startScreen').classList.add('hidden');
    document.getElementById('courtSelectScreen').classList.remove('hidden');
    root.TennisSlicePopGame?.syncMusic?.();
    for (const button of document.querySelectorAll('[data-surface-option]')) {
      button.hidden = Boolean(requiredSurface && button.dataset.surfaceOption !== requiredSurface);
    }
    choose(null);
    document.getElementById('courtModeTitle')?.focus({ preventScroll: true });
  }
  function mount() {
    document.querySelectorAll('[data-surface-option]').forEach(button => {
      if (button.dataset.surfaceBound) return;
      button.dataset.surfaceBound = 'true';
      button.addEventListener('click', () => choose(button.dataset.surfaceOption));
    });
    for (const id of ['courtLobbyBtn', 'menuCourtBackBtn']) {
      const back = document.getElementById(id);
      if (back && !back.dataset.courtBound) {
        back.dataset.courtBound = 'true';
        back.addEventListener('click', () => {
          if (root.TennisSlicePopLobby) root.TennisSlicePopLobby.cancelCourtSelection();
          else showLobby();
        });
      }
    }
    const enter = document.getElementById('enterCourtBtn');
    if (enter && !enter.dataset.courtBound) {
      enter.dataset.courtBound = 'true';
      enter.addEventListener('click', () => {
        if (pending) root.TennisSlicePopLobby?.selectCourt(pending);
      });
    }
    paint();
  }
  root.addEventListener('slice-pop:language-changed', paint);
  // Restore the last played difficulty before the main script loads.
  paint();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
  root.TennisSlicePopCourt = Object.freeze({ select, mount, showLobby, showCourtSelection, get surface() { return current; } });
})(globalThis);
