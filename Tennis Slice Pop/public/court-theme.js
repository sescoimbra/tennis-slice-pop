(function (root) {
  'use strict';
  const { t } = root.TennisSlicePopI18n;
  const storageKey = 'slice-pop-surface';
  const surfaces = Object.freeze({
    clay: { name: 'clayName', color: '#6d3829', description: 'clayDescription' },
    hard: { name: 'hardName', color: '#193e46', description: 'hardDescription' },
    grass: { name: 'grassName', color: '#24432f', description: 'grassDescription' },
  });
  let current = 'clay';
  try {
    const saved = localStorage.getItem(storageKey);
    if (Object.hasOwn(surfaces, saved)) current = saved;
  } catch (e) { /* Private browsing still gets a working court. */ }

  function paint() {
    const surface = surfaces[current];
    document.documentElement.dataset.surface = current;
    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute('content', surface.color);
    document.querySelectorAll('[data-surface-option]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.surfaceOption === current));
    });
    document.querySelectorAll('[data-court-name]').forEach(label => { label.textContent = t(surface.name); });
    const description = document.getElementById('surfaceDescription');
    if (description) description.textContent = t(surface.description);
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
    document.querySelector(`[data-surface-option="${requiredSurface || current}"]`)?.focus({ preventScroll: true });
  }
  function mount() {
    document.querySelectorAll('[data-surface-option]').forEach(button => {
      if (button.dataset.surfaceBound) return;
      button.dataset.surfaceBound = 'true';
      button.addEventListener('click', () => {
        if (root.TennisSlicePopLobby) root.TennisSlicePopLobby.selectCourt(button.dataset.surfaceOption);
        else select(button.dataset.surfaceOption);
      });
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
    paint();
  }
  root.addEventListener('slice-pop:language-changed', paint);
  // Apply saved colours in the head, before the first paint. No game RNG is used.
  paint();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
  root.TennisSlicePopCourt = Object.freeze({ select, mount, showLobby, showCourtSelection, get surface() { return current; } });
})(globalThis);
