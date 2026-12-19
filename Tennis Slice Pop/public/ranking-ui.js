(function () {
  'use strict';
  const i18n = window.TennisSlicePopI18n;
  const { t, tn, LocalisedError } = i18n;
  const core = window.TennisSlicePopRanking;
  const client = core.createClient(window.TennisSlicePopRankingAdapter);
  const leaderboardLimit = 20;
  const el = id => document.getElementById(id);
  const profile = window.TennisSlicePopProfile;
  const progress = window.TennisSlicePopProgress;
  const countryPicker = profile.createCountryPicker({
    input: el('profileCountry'), list: el('profileCountryOptions'),
    selectedFlag: el('profileCountryFlag'), empty: el('profileCountryEmpty'),
  });
  let player;
  let accountFromRanking = false;
  let checkingSession = true;
  let selectedMatch = null;
  let boardSurface = 'clay';
  let period = 'day';
  let activeMatch = null;
  let localOnly = false;
  const pendingResults = new Map();
  const pendingPrefix = 'slice-pop-ranked-replay:';
  let lastPlay = { mode: 'free', ranked: false };
  let objectivePeriod = 'day';
  let checkingChallengeEntry = false;
  const challengeLoginKey = 'slice-pop-challenge-login';
  const challengeLoginLifetime = 30 * 60_000;
  let selectedReward = null;
  let boostExpiryTimer;
  let resultBoostTimer;
  let resultBoost;
  let objectiveNotice = '';
  let starting = false;
  let submissionRequest;
  let boardRequest = 0;
  let authMode = 'login';
  let authBusy = false;
  let recoveryMode = false;
  let handledAuthReturn = false;
  let playerRequest = 0;
  let deletingAccount = false;
  const online = () => navigator.onLine !== false;
  const errorText = error => error instanceof LocalisedError ? error.message : t('genericError');
  const profileComplete = () => Boolean(player?.nickname && profile?.valid(player.nationality, player.gender));
  function showProfileDetails() {
    countryPicker.setValue(player?.nationality || '');
    const option = [...el('profileGender').options].find(option => option.value === (player?.gender || ''));
    if (option) option.selected = true;
  }
  function openDialog(id) {
    for (const dialog of document.querySelectorAll('.ranking-dialog[open]')) dialog.close();
    if (id === 'dailyChallengesDialog') el('objectiveRewards').open = false;
    el(id).showModal();
  }
  function closeDialogs() {
    for (const dialog of document.querySelectorAll('.ranking-dialog[open]')) dialog.close();
  }
  const canViewResultLeaderboard = () => client.available && online() && profileComplete();
  function renderResultAction() {
    renderResultBoost();
    const button = el('resultRankingBtn');
    const showLeaderboard = canViewResultLeaderboard();
    button.classList.toggle('hidden', !showLeaderboard);
    button.textContent = showLeaderboard ? `${t('viewRankings')} ↗` : '';
    const streak = window.TennisSlicePopProgress?.status().streak ?? 0;
    el('streakSignup').classList.toggle('hidden', player !== null || !client.authAvailable || streak < 3);
  }
  function renderPlayer() {
    const menuLabel = player ? (player.nickname || t('myAccount')) : checkingSession ? t('checkingSession')
      : player === null ? t('loginTitle') : t('accountUnavailableTitle');
    const accountLabel = player?.nickname ? t('namedAccount', { name: player.nickname }) : menuLabel;
    el('accountBtn').setAttribute('aria-label', accountLabel);
    el('accountBtn').title = accountLabel;
    el('accountBtn').disabled = checkingSession;
    renderPlayAvailability();
    if (el('dailyChallengesDialog').open) renderObjectiveBoard();
    el('rankingBtn').disabled = checkingSession;
    window.TennisSlicePopGame.setRecordOwner?.(player?.id ?? null);
    el('accountMenuLabel').textContent = menuLabel;
    el('signInView').classList.toggle('hidden', Boolean(player) || recoveryMode);
    el('profileView').classList.toggle('hidden', !player || recoveryMode);
    el('recoveryView').classList.toggle('hidden', !recoveryMode);
    el('accountTitle').textContent = recoveryMode ? t('resetTitle') : player ? t('profileTitle') : authMode === 'signup' ? t('signupTitle') : authMode === 'reset' ? t('resetTitle') : t('loginTitle');
    el('profileIntro').textContent = t(profileComplete() ? 'profileIntro' : 'finishProfile');
    el('profileRankingNote').classList.toggle('hidden', client.available);
    el('rankingNickname').value = player?.nickname || '';
    el('rankingNickname').disabled = Boolean(player?.nickname);
    el('profileCountry').disabled = Boolean(player?.nationality);
    el('profileGender').disabled = Boolean(player?.gender);
    el('nicknameHelp').textContent = player?.nickname ? t('fixedNickname') : t('nicknameHelp');
    const authDisabled = !client.authAvailable || !online() || authBusy;
    for (const id of ['googleSignInBtn', 'emailSignInBtn', 'authResetBtn', 'authLoginMode', 'authSignUpMode', 'savePasswordBtn', 'deleteAccountBtn']) el(id).disabled = authDisabled;
    el('signOutBtn').disabled = !client.authAvailable || authBusy;
    const deleteKeyword = t('deleteKeyword');
    el('deleteAccountText').maxLength = deleteKeyword.length;
    el('confirmDeleteAccountBtn').disabled = authDisabled || el('deleteAccountText').value !== deleteKeyword;
    el('cancelDeleteAccountBtn').disabled = deletingAccount;
    el('accountBackBtn').disabled = deletingAccount;
    el('deleteAccountForm').setAttribute('aria-busy', String(deletingAccount));
    if (!player || recoveryMode) setDeleteConfirmation(false);
    const saveProfile = el('nicknameForm').querySelector('button');
    const complete = profileComplete();
    saveProfile.disabled = authDisabled || complete;
    saveProfile.classList.toggle('hidden', complete);
    el('rankingRefreshBtn').classList.toggle('hidden', !client.available || !online());
    el('authAvailability').classList.toggle('hidden', client.authAvailable && online());
    el('authAvailability').textContent = online()
      ? t('accountUnavailable')
      : t('accountOffline');
    el('authLoginMode').setAttribute('aria-pressed', String(authMode !== 'signup'));
    el('authSignUpMode').setAttribute('aria-pressed', String(authMode === 'signup'));
    el('authPasswordField').classList.toggle('hidden', authMode === 'reset');
    el('authConfirmField').classList.toggle('hidden', authMode !== 'signup');
    el('authPasswordHelp').classList.toggle('hidden', authMode !== 'signup');
    el('rankingPassword').required = authMode !== 'reset';
    el('rankingPassword').disabled = authMode === 'reset';
    el('rankingPassword').minLength = authMode === 'signup' ? 8 : 1;
    el('rankingPassword').autocomplete = authMode === 'signup' ? 'new-password' : 'current-password';
    el('rankingPasswordConfirm').disabled = authMode !== 'signup';
    el('rankingPasswordConfirm').required = authMode === 'signup';
    el('emailSignInBtn').textContent = authMode === 'signup' ? t('signup') : authMode === 'reset' ? t('resetPassword') : t('login');
    el('authResetBtn').classList.toggle('hidden', authMode === 'reset');
    el('emailSignInForm').setAttribute('aria-busy', String(authBusy));
    el('passwordRecoveryForm').setAttribute('aria-busy', String(authBusy));
    renderResultAction();
  }
  async function refreshPlayer() {
    const request = ++playerRequest;
    let verified = false;
    try {
      const result = await client.getPlayer();
      if (request !== playerRequest) return;
      const detailsChanged = Boolean(player) !== Boolean(result) || player?.nationality !== result?.nationality || player?.gender !== result?.gender;
      player = result;
      verified = true;
      if (detailsChanged) showProfileDetails();
    }
    catch (error) {
      if (request !== playerRequest) return;
      el('accountStatus').textContent = errorText(error);
    }
    if (request !== playerRequest) return;
    checkingSession = false;
    const state = window.TennisSlicePopRankingAdapter?.state;
    recoveryMode = Boolean(state?.recovery && player);
    const authReturn = !handledAuthReturn && (state?.returned || state?.error);
    if (authReturn) {
      handledAuthReturn = true;
      if (state.returned && !state.error && player && !recoveryMode) {
        if (readChallengeLogin()) selectedMatch = challengeMatch();
      }
    }
    renderPlayer();
    submitPending();
    if (recoveryMode || state?.error && authReturn || authReturn && !profileComplete()) {
      showAccount(state?.error || (recoveryMode ? t('confirmNewPassword') : player ? '' : t('loginLinkFailed')));
    } else if (selectedMatch && profileComplete() && (el('accountDialog').open || authReturn && selectedMatch.fromChallenges)) {
      showMatchCourts();
    }
    return verified;
  }
  function renderPlayAvailability() {
    el('playBtn').disabled = starting;
    for (const button of document.querySelectorAll('[data-surface-option]')) button.disabled = starting;
    el('menuCourtBackBtn').disabled = starting;
    el('enterCourtBtn').disabled = starting;
    const challengeBusy = starting || checkingSession || checkingChallengeEntry;
    el('lobbyMissionBtn').disabled = challengeBusy;
    el('courtEntryLoginBtn').disabled = !client.authAvailable || !online();
    el('playBtn').setAttribute('aria-label', t('playFreeLabel'));
  }

  function emptyBoard(title, text, loading = false) {
    el('rankingRows').replaceChildren();
    el('rankingEmpty').classList.remove('hidden');
    el('rankingEmptyTitle').textContent = title;
    el('rankingEmptyText').textContent = text;
    el('rankingDialog').setAttribute('aria-busy', String(loading));
  }
  function appendRankingRow(fragment, row, rank, currentRank, countries) {
    const tr = document.createElement('tr');
    const isCurrentPlayer = rank === currentRank;
    tr.classList.toggle('ranking-current-player', isCurrentPlayer);
    tr.classList.toggle('ranking-current-player-outside', isCurrentPlayer && rank > leaderboardLimit);
    const values = [rank, row.nickname, row.score];
    values.push(row.surface ? t(row.surface) : '—');
    values.forEach((value, index) => {
      const td = document.createElement('td');
      td.textContent = String(value ?? '—');
      if (isCurrentPlayer && index === 1) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'text-button ranking-profile-link';
        link.textContent = td.textContent;
        link.setAttribute('aria-label', t('namedAccount', { name: link.textContent }));
        link.addEventListener('click', () => {
          accountFromRanking = true;
          showAccount();
        });
        td.replaceChildren(link);
        const label = document.createElement('span');
        label.classList.add('sr-only');
        label.textContent = ` · ${t('rankingYou')}`;
        td.appendChild(label);
      }
      if (index === 1) {
        const nationality = row.nationality ?? (isCurrentPlayer ? player?.nationality : null);
        if (profile.validNationality(nationality)) {
          const icon = document.createElement('span');
          icon.className = 'country-flag ranking-flag';
          icon.setAttribute('role', 'img');
          icon.setAttribute('aria-label', countries.of(nationality));
          icon.textContent = profile.flag(nationality);
          td.prepend(icon);
        }
      }
      tr.appendChild(td);
    });
    fragment.appendChild(tr);
  }
  async function loadLeaderboard() {
    const request = ++boardRequest;
    if (!profileComplete()) {
      el('rankingRows').replaceChildren();
      if (el('rankingDialog').open) showRankings();
      return;
    }
    el('rankingOwnPosition').textContent = '';
    if (!online()) {
      emptyBoard(t('rankingOfflineTitle'), t('rankingOfflineBody'));
      return;
    }
    if (!client.available) {
      emptyBoard(t('rankingSoonTitle'), t('rankingSoonBody'));
      return;
    }
    emptyBoard(t('rankingLoadingTitle'), t('rankingLoadingBody'), true);
    try {
      const response = await client.getLeaderboard({ period, surface: boardSurface });
      if (request !== boardRequest) return;
      const rows = Array.isArray(response) ? response : response?.rows;
      if (!Array.isArray(rows)) throw new LocalisedError('rankingLoadError');
      const currentPlayer = response.current_player;
      const currentRank = Number.isSafeInteger(currentPlayer?.rank) && currentPlayer.rank > 0 ? currentPlayer.rank : null;
      el('rankingDialog').setAttribute('aria-busy', 'false');
      el('rankingOwnPosition').textContent = t('rankingPosition', {
        n: currentRank === null ? '—' : new Intl.NumberFormat(i18n.language).format(currentRank),
      });
      if (!rows.length) {
        emptyBoard(t('rankingEmptyTitle'), t('rankingEmptyBody'));
        return;
      }
      const fragment = document.createDocumentFragment();
      const countries = new Intl.DisplayNames(i18n.language, { type: 'region' });
      rows.slice(0, leaderboardLimit).forEach((row, index) => {
        appendRankingRow(fragment, row, row.rank ?? index + 1, currentRank, countries);
      });
      if (currentRank > leaderboardLimit) appendRankingRow(fragment, currentPlayer, currentRank, currentRank, countries);
      el('rankingRows').replaceChildren(fragment);
      el('rankingEmpty').classList.add('hidden');
    } catch (error) {
      if (request === boardRequest) emptyBoard(t('rankingErrorTitle'), errorText(error));
    }
  }
  function selectRankingPeriod(value) {
    period = value;
    for (const button of document.querySelectorAll('[data-period]')) {
      button.setAttribute('aria-pressed', String(button.dataset.period === period));
    }
  }
  function showRankings(resetPeriod = false) {
    if (checkingSession) return;
    if (!player) {
      setAuthMode('login');
      showAccount();
      return;
    }
    if (!profileComplete()) { showAccount(); return; }
    if (resetPeriod) {
      selectRankingPeriod('day');
      selectBoardSurface(window.TennisSlicePopCourt.surface);
    }
    openDialog('rankingDialog');
    loadLeaderboard();
  }
  function showAccount(message = '') {
    el('accountStatus').textContent = message;
    renderPlayer();
    showProfileDetails();
    openDialog('accountDialog');
  }
  function requirePlayProfile() {
    if (profileComplete()) return true;
    if (!player) setAuthMode('login');
    showAccount();
    return false;
  }
  function selectBoardSurface(surface) {
    boardSurface = surface;
    for (const button of document.querySelectorAll('[data-ranking-surface]')) {
      button.setAttribute('aria-pressed', String(button.dataset.rankingSurface === surface));
    }
  }
  function showMatchCourts() {
    if (selectedMatch.fromChallenges) clearChallengeLogin();
    closeDialogs();
    el('courtModeTitle').dataset.i18n = selectedMatch.boost ? 'boostedPlay' : 'freePlay';
    el('courtModeTitle').textContent = t(el('courtModeTitle').dataset.i18n);
    window.TennisSlicePopCourt.showCourtSelection();
  }
  function chooseMatch(mode, ranked, { guest = false, boost = null } = {}) {
    if (starting || window.TennisSlicePopGame.phase === 'playing') return;
    selectedMatch = { mode, ranked, guest, boost, fromChallenges: el('dailyChallengesDialog').open };
    if (boost && (!online() || !requirePlayProfile())) {
      if (!online()) showAccount(t('modeNeedsConnection'));
      return;
    }
    if (boost && availableBoost(player.id) !== boost) { showExpiredBoost(); return; }
    if (!guest && player && !profileComplete() && online()) { showAccount(); return; }
    showMatchCourts();
  }
  function backFromAccount() {
    if (deletingAccount) return;
    if (accountFromRanking) {
      accountFromRanking = false;
      if (profileComplete()) { showRankings(); return; }
    }
    if (selectedMatch?.fromChallenges) {
      clearChallengeLogin();
      if (selectedMatch.fromEntry) openDialog('challengeEntryDialog');
      else backFromChallengeEntry();
      return;
    }
    selectedMatch = null;
    el('accountDialog').close();
  }

  async function play({ mode, ranked, guest, boost }, surface) {
    if (starting || window.TennisSlicePopGame.phase === 'playing') return;
    if (boost && (checkingSession || !requirePlayProfile())) return;
    if (boost && !online()) { showAccount(t('modeNeedsConnection')); return; }
    if (!guest && player && !profileComplete() && online()) { showAccount(); return; }
    // Unlock audio inside the player's gesture, before seed/session requests.
    window.TennisSlicePopGame.prepareAudio?.();
    starting = true;
    renderPlayAvailability();
    try {
      const missionEligible = !guest && profileComplete() && online();
      if (boost) {
        const owner = player?.id;
        const current = await client.getPlayer();
        if (!online()) throw new LocalisedError('modeNeedsConnection');
        if (!current || current.id !== owner || player?.id !== owner ||
            !current.nickname || !profile.valid(current.nationality, current.gender)) {
          await refreshPlayer();
          requirePlayProfile();
          return;
        }
      }
      if (boost && availableBoost(player.id) !== boost) { showExpiredBoost(); return; }
      let seed = window.TennisSlicePopGame.createSeed();
      let session = null;
      if (mode === 'free' && ranked && !guest && !boost && client.rankedPlayAvailable && profileComplete() && online()) {
        const owner = player.id;
        const court = surface ?? window.TennisSlicePopCourt.surface;
        try {
          const reservation = await client.startMatch(court, owner, mode);
          if (owner === player?.id && typeof reservation?.session_id === 'string' &&
              reservation.rules_version === globalThis.TennisSlicePopRankedReplay.VERSION &&
              Number.isInteger(reservation.seed) && reservation.seed >= 0 && reservation.seed <= 0xFFFFFFFF) {
            session = { id: reservation.session_id, owner };
            seed = reservation.seed;
          }
        } catch (_) {
          // A failed reservation still allows practice.
        }
      }
      activeMatch = session;
      localOnly = !session && mode === 'free' && (!online() || (ranked && client.rankedPlayAvailable));
      lastPlay = { mode, ranked, guest, boost };
      selectedMatch = null;
      closeDialogs();
      const options = { mode, seed, missionEligible };
      if (guest) options.guest = true;
      if (boost) options.boost = boost;
      if (!online() && !session) options.streakEligible = false;
      if (session) options.ranked = true;
      if (surface) window.TennisSlicePopCourt.select(surface);
      const started = (await window.TennisSlicePopGame.start(options)) !== false;
      if (started && boost) selectedReward = null;
      if (!started && boost) showExpiredBoost();
      return started;
    } catch (error) {
      showAccount(errorText(error));
    } finally {
      starting = false;
      renderPlayAvailability();
    }
  }

  function recoverPending(owner) {
    try {
      const prefix = pendingPrefix + owner + ':';
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(prefix) || pendingResults.has(key)) continue;
        const sessionId = key.slice(prefix.length);
        try {
          const stored = JSON.parse(localStorage.getItem(key));
          const inputs = Array.isArray(stored) ? stored : stored?.inputs;
          if (sessionId && stored?.duel !== true && Array.isArray(inputs)) pendingResults.set(key, { owner, sessionId, inputs, saved: true });
        } catch (_) { /* A damaged entry must not block other replays. */ }
      }
    } catch (_) { /* Current tab can send without persistent storage. */ }
  }

  function submitPending() {
    return submissionRequest ??= sendPendingResults().finally(() => { submissionRequest = null; });
  }

  async function sendPendingResults() {
    if (!client.rankedPlayAvailable || !player?.id) return;
    const owner = player.id;
    recoverPending(owner);
    const entries = [...pendingResults].filter(([, pending]) => pending.owner === owner);
    if (!entries.length) return;
    if (!online()) {
      el('submissionStatus').textContent = t(entries.every(([, pending]) => pending.saved) ? 'resultQueued' : 'resultOnlyInTab');
      return;
    }
    el('retrySubmitBtn').classList.add('hidden');
    el('submissionStatus').textContent = t('sendingResult');
    try {
      for (const [key, pending] of pendingResults) {
        if (player?.id !== owner || !online()) return;
        if (pending.owner !== owner) continue;
        const receipt = await client.submitMatch(pending.sessionId, pending.inputs, owner);
        if (receipt?.accepted !== true && receipt?.rejected !== true) throw new LocalisedError('resultUnconfirmed');
        pendingResults.delete(key);
        try { localStorage.removeItem(key); } catch (_) {}
        if (player?.id === owner) {
          el('submissionStatus').textContent = t(receipt.accepted ? 'resultAccepted' : 'rankedResultRejected');
        }
      }
    } catch (error) {
      if (player?.id === owner) {
        el('submissionStatus').textContent = online() ? errorText(error)
          : t(entries.every(([, pending]) => pending.saved) ? 'resultQueued' : 'resultOnlyInTab');
        el('retrySubmitBtn').classList.remove('hidden');
      }
    }
  }

  window.addEventListener('slice-pop:round-abandoned', () => { activeMatch = null; });
  window.addEventListener('slice-pop:round-ended', event => {
    resultBoost = event.detail.boosted ? { id: event.detail.boostId, expiresAt: event.detail.boostExpiresAt } : null;
    el('retrySubmitBtn').classList.add('hidden');
    if (activeMatch && Array.isArray(event.detail.rankedInputs)) {
      const { id: sessionId, owner } = activeMatch;
      const inputs = event.detail.rankedInputs;
      const key = pendingPrefix + owner + ':' + sessionId;
      let saved = false;
      try {
        localStorage.setItem(key, JSON.stringify(inputs));
        saved = true;
      } catch (_) {}
      const pending = { owner, sessionId, inputs, saved };
      pendingResults.set(key, pending);
      activeMatch = null;
      submitPending();
    } else {
      const label = event.detail.boosted ? 'boostedPlay' : event.detail.mode === 'daily' ? 'dailyPracticeResult' : localOnly ? 'freeLocalResult' : 'freeResult';
      el('submissionStatus').textContent = `${t(label)} · ${Math.round(event.detail.duration_ms / 1000)}s.`;
    }
    renderResultAction();
  });
  window.TennisSlicePopLobby = Object.freeze({
    play: () => chooseMatch('free', true),
    replay: () => chooseMatch(lastPlay.mode, lastPlay.ranked, lastPlay),
    cancelCourtSelection() {
      const fromChallenges = selectedMatch?.fromChallenges;
      selectedMatch = null;
      window.TennisSlicePopCourt.showLobby();
      if (fromChallenges) {
        openDialog('dailyChallengesDialog');
        renderObjectiveBoard();
      }
    },
    selectCourt: surface => selectedMatch && play(selectedMatch, surface),
  });
  function showExpiredBoost() {
    selectedMatch = null;
    window.TennisSlicePopCourt.showLobby();
    objectiveNotice = 'boostExpired';
    openDialog('dailyChallengesDialog');
    renderObjectiveBoard();
  }
  function challengeMatch() {
    return { mode: 'free', ranked: true, fromChallenges: true };
  }
  function readChallengeLogin() {
    try {
      const request = JSON.parse(localStorage.getItem(challengeLoginKey));
      return request?.expiresAt > Date.now() && ['free', 'daily'].includes(request.mode);
    } catch (_) {}
    return false;
  }
  function clearChallengeLogin() {
    try { localStorage.removeItem(challengeLoginKey); } catch (_) {}
  }
  async function chooseChallengePlay() {
    if (checkingSession || checkingChallengeEntry || starting) return;
    checkingChallengeEntry = true;
    renderPlayAvailability();
    try {
      const verified = online() && await refreshPlayer();
      if (!el('dailyChallengesDialog').open) return;
      selectedMatch = challengeMatch();
      if (!verified || !player) openDialog('challengeEntryDialog');
      else if (!profileComplete()) showAccount();
      else showMatchCourts();
    } finally {
      checkingChallengeEntry = false;
      renderPlayAvailability();
    }
  }
  function boostLabel(id) {
    const boost = progress.boosts[id];
    return t(boost.key, { n: boost.amount });
  }
  function availableBoost(owner, state = progress.objectives(owner)) {
    if (state.boost) return state.boost.id;
    return selectedReward?.owner === owner && state.balance >= progress.boostCost ? selectedReward.id : null;
  }
  const nextSecond = remaining => remaining % 1000 || 1000;
  function paintBoostClock(node, remaining) {
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    const time = minutes + ':' + String(seconds % 60).padStart(2, '0');
    if (node.textContent !== time) node.textContent = time;
    node.setAttribute('aria-label', t('boostCountdown', { time }));
  }
  function renderResultBoost() {
    clearTimeout(resultBoostTimer);
    const node = el('resultBoost');
    node.hidden = !resultBoost;
    if (!resultBoost) return;
    const remaining = resultBoost.expiresAt - Date.now();
    const boost = boostLabel(resultBoost.id);
    el('resultBoostLabel').textContent = t(remaining > 0 ? 'boostResult' : 'boostResultExpired', { boost });
    const clock = el('resultBoostClock');
    clock.hidden = remaining <= 0;
    if (remaining > 0) paintBoostClock(clock, remaining);
    if (remaining > 0 && !el('endScreen').classList.contains('hidden')) {
      resultBoostTimer = setTimeout(() => {
        if (!el('endScreen').classList.contains('hidden')) renderResultBoost();
      }, nextSecond(remaining));
    }
  }
  function updateRewardClock(boost) {
    const remaining = boost.expiresAt - Date.now();
    if (remaining <= 0) { renderObjectiveBoard(); return; }
    paintBoostClock(el('boostActiveClock'), remaining);
    if (el('dailyChallengesDialog').open && el('objectiveRewards').open) {
      boostExpiryTimer = setTimeout(() => updateRewardClock(boost), nextSecond(remaining));
    }
  }
  function renderObjectiveBoard() {
    clearTimeout(boostExpiryTimer);
    const owner = profileComplete() ? player.id : null;
    const state = progress.objectives(owner, objectivePeriod);
    const { entries, balance, boost } = state;
    const readyBoost = availableBoost(owner, state);
    for (const button of document.querySelectorAll('[data-objective-period]')) {
      button.setAttribute('aria-pressed', String(button.dataset.objectivePeriod === objectivePeriod));
    }
    const rows = entries.map(({ label, criterion, target, progress: current, points }) => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      const detail = document.createElement('small');
      const award = document.createElement('strong');
      name.textContent = t(label, { n: criterion });
      detail.textContent = current === target ? t('objectiveDone') : t('objectiveProgress', { current, target });
      award.className = 'objective-points';
      award.textContent = t('objectiveAward', { n: points });
      item.toggleAttribute('data-completed', current === target);
      item.append(name, detail, award);
      return item;
    });
    el('objectiveList').replaceChildren(...rows);
    el('objectiveSummary').textContent = t('objectiveProgress', {
      current: entries.filter(entry => entry.progress === entry.target).length, target: entries.length,
    });
    el('objectiveBalance').textContent = new Intl.NumberFormat(i18n.language).format(balance);
    el('objectiveRewards').classList.toggle('hidden', !owner);
    el('rewardCost').textContent = t('rewardCost', { cost: tn('objectiveBalance', progress.boostCost) });
    el('rewardStart').textContent = t('rewardStart', { minutes: progress.boostMinutes });
    for (const button of document.querySelectorAll('[data-boost]')) {
      button.textContent = boostLabel(button.dataset.boost);
      button.setAttribute('aria-pressed', String(button.dataset.boost === readyBoost));
      button.disabled = !owner || !online() || Boolean(boost) || balance < progress.boostCost;
    }
    el('boostActive').hidden = !boost;
    if (boost) {
      el('boostActiveLabel').textContent = boostLabel(boost.id);
      updateRewardClock(boost);
    }
    el('boostedPlayBtn').classList.toggle('hidden', !owner || !readyBoost || !online());
    el('objectiveNotice').textContent = objectiveNotice ? t(objectiveNotice) : '';
  }
  el('rankingBtn').addEventListener('click', () => showRankings(true));
  el('dailyChallengesBtn').addEventListener('click', () => {
    objectivePeriod = 'day';
    objectiveNotice = '';
    openDialog('dailyChallengesDialog');
    renderObjectiveBoard();
  });
  el('dailyChallengesDialog').addEventListener('close', () => clearTimeout(boostExpiryTimer));
  el('objectiveRewards').addEventListener('toggle', () => {
    if (el('dailyChallengesDialog').open) renderObjectiveBoard();
  });
  for (const button of document.querySelectorAll('[data-objective-period]')) {
    button.addEventListener('click', () => { objectivePeriod = button.dataset.objectivePeriod; renderObjectiveBoard(); });
  }
  for (const button of document.querySelectorAll('[data-boost]')) {
    button.addEventListener('click', () => {
      if (button.disabled || !online() || !profileComplete() || !player.id) return;
      selectedReward = { owner: player.id, id: button.dataset.boost };
      objectiveNotice = '';
      renderObjectiveBoard();
    });
  }
  el('boostedPlayBtn').addEventListener('click', () => {
    const boost = availableBoost(player?.id);
    if (boost) chooseMatch('free', false, { boost });
    else showExpiredBoost();
  });
  el('accountBtn').addEventListener('click', () => showAccount());
  el('accountBackBtn').addEventListener('click', backFromAccount);
  el('lobbyMissionBtn').addEventListener('click', chooseChallengePlay);
  el('courtEntryLoginBtn').addEventListener('click', () => {
    if (!selectedMatch || !online() || !client.authAvailable) return;
    selectedMatch.fromEntry = true;
    try {
      localStorage.setItem(challengeLoginKey, JSON.stringify({
        mode: selectedMatch.mode, expiresAt: Date.now() + challengeLoginLifetime,
      }));
    } catch (_) {}
    setAuthMode('login');
    showAccount();
  });
  el('courtEntryGuestBtn').addEventListener('click', () => {
    if (!selectedMatch) return;
    selectedMatch = { ...challengeMatch(), guest: true, ranked: false };
    showMatchCourts();
  });
  function backFromChallengeEntry() {
    selectedMatch = null;
    openDialog('dailyChallengesDialog');
    renderObjectiveBoard();
  }
  el('challengeEntryBackBtn').addEventListener('click', backFromChallengeEntry);
  el('challengeEntryDialog').addEventListener('cancel', event => {
    event.preventDefault();
    backFromChallengeEntry();
  });
  renderPlayAvailability();
  el('rankingRefreshBtn').addEventListener('click', loadLeaderboard);
  document.querySelectorAll('[data-ranking-surface]').forEach(button => button.addEventListener('click', () => {
    selectBoardSurface(button.dataset.rankingSurface);
    loadLeaderboard();
  }));
  document.querySelectorAll('[data-period]').forEach(button => button.addEventListener('click', () => {
    selectRankingPeriod(button.dataset.period);
    loadLeaderboard();
  }));
  document.querySelectorAll('[data-close-dialog]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
  el('resultRankingBtn').addEventListener('click', () => {
    if (canViewResultLeaderboard()) showRankings(true);
  });
  el('retrySubmitBtn').addEventListener('click', submitPending);
  el('streakSignupBtn').addEventListener('click', () => {
    if (player !== null) return;
    setAuthMode('signup');
    showAccount();
  });
  function clearPasswords() {
    for (const id of ['rankingPassword', 'rankingPasswordConfirm', 'newPassword', 'newPasswordConfirm']) el(id).value = '';
  }
  function setAuthMode(mode) {
    if (authBusy) return;
    authMode = mode;
    clearPasswords();
    el('accountStatus').textContent = mode === 'reset' ? t('resetInstructions') : '';
    renderPlayer();
  }
  async function authAction(action, allowOffline = false) {
    if (authBusy || !client.authAvailable || (!allowOffline && !online())) return;
    authBusy = true;
    el('accountStatus').textContent = t('connecting');
    renderPlayer();
    try { await action(); }
    catch (error) { el('accountStatus').textContent = errorText(error); }
    finally {
      authBusy = false;
      renderPlayer();
    }
  }
  el('authLoginMode').addEventListener('click', () => setAuthMode('login'));
  el('authSignUpMode').addEventListener('click', () => setAuthMode('signup'));
  el('authResetBtn').addEventListener('click', () => setAuthMode('reset'));
  el('googleSignInBtn').addEventListener('click', async () => {
    await authAction(async () => {
      clearPasswords();
      await client.signInGoogle();
    });
  });
  el('emailSignInForm').addEventListener('submit', async event => {
    event.preventDefault();
    const email = el('rankingEmail').value.trim();
    const password = el('rankingPassword').value;
    if (authMode === 'signup' && password !== el('rankingPasswordConfirm').value) {
      el('accountStatus').textContent = t('passwordMismatch');
      return;
    }
    await authAction(async () => {
      if (authMode === 'reset') {
        await client.resetPassword(email);
        el('accountStatus').textContent = t('resetSent');
      } else if (authMode === 'signup') {
        const result = await client.signUp(email, password);
        clearPasswords();
        await refreshPlayer();
        el('accountStatus').textContent = result.signedIn ? '' : t('checkEmail');
      } else {
        await client.signInEmail(email, password);
        clearPasswords();
        await refreshPlayer();
        el('accountStatus').textContent = profileComplete() ? t('loggedIn') : '';
      }
    });
  });
  el('passwordRecoveryForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (el('newPassword').value !== el('newPasswordConfirm').value) {
      el('accountStatus').textContent = t('passwordMismatch');
      return;
    }
    await authAction(async () => {
      await client.updatePassword(el('newPassword').value);
      clearPasswords();
      await refreshPlayer();
      el('accountStatus').textContent = t('passwordUpdated');
    });
  });
  el('nicknameForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (profileComplete()) return;
    const nickname = player?.nickname || el('rankingNickname').value;
    const nationality = player?.nationality || countryPicker.getValue();
    const gender = player?.gender || el('profileGender').value;
    if (!profile.valid(nationality, gender)) {
      if (!nationality) el('profileCountry').setAttribute('aria-invalid', 'true');
      el('accountStatus').textContent = t(nationality ? 'profileRequired' : 'profileCountryRequired');
      el(!nationality ? 'profileCountry' : 'profileGender').focus();
      return;
    }
    await authAction(async () => {
      player = await client.saveProfile({ nickname, nationality, gender });
      renderPlayer();
      showProfileDetails();
      el('accountStatus').textContent = t('profileSaved');
      if (selectedMatch && profileComplete()) showMatchCourts();
      else if (profileComplete()) closeDialogs();
    });
  });
  el('signOutBtn').addEventListener('click', async () => {
    await authAction(async () => {
      await client.signOut();
      ++playerRequest;
      player = null;
      recoveryMode = false;
      clearPasswords();
      el('rankingEmail').value = '';
      renderPlayer();
      el('accountStatus').textContent = t('loggedOut');
    }, true);
  });
  function setDeleteConfirmation(visible) {
    el('deleteAccountConfirm').classList.toggle('hidden', !visible);
    el('deleteAccountBtn').classList.toggle('hidden', visible);
    el('deleteAccountBtn').setAttribute('aria-expanded', String(visible));
    if (!visible) { el('deleteAccountText').value = ''; el('confirmDeleteAccountBtn').disabled = true; }
  }
  el('deleteAccountBtn').addEventListener('click', () => {
    if (!player || authBusy) return;
    el('accountStatus').textContent = '';
    setDeleteConfirmation(true);
    el('deleteAccountText').focus();
  });
  el('cancelDeleteAccountBtn').addEventListener('click', () => {
    if (!deletingAccount) setDeleteConfirmation(false);
  });
  el('deleteAccountText').addEventListener('input', () => {
    el('confirmDeleteAccountBtn').disabled = authBusy || !online() || el('deleteAccountText').value !== t('deleteKeyword');
  });
  el('deleteAccountForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!player || el('deleteAccountText').value !== t('deleteKeyword')) return;
    await authAction(async () => {
      deletingAccount = true;
      el('accountStatus').textContent = t('deletingAccount');
      renderPlayer();
      try {
        // The server confirmation token predates the localised form.
        const owner = player.id;
        await client.deleteAccount('APAGAR');
        if (owner) {
          await progress.clearObjectives(owner);
          recoverPending(owner);
          for (const [key, pending] of pendingResults) {
            if (pending.owner !== owner) continue;
            pendingResults.delete(key);
            try { localStorage.removeItem(key); } catch (_) {}
          }
        }
        ++playerRequest;
        player = null;
        recoveryMode = false;
        clearPasswords();
        el('rankingEmail').value = '';
        setDeleteConfirmation(false);
        el('accountStatus').textContent = t('accountDeleted');
      } finally { deletingAccount = false; }
    });
  });
  el('accountDialog').addEventListener('cancel', event => {
    if (deletingAccount || selectedMatch || accountFromRanking) {
      event.preventDefault();
      backFromAccount();
    }
  });
  el('accountDialog').addEventListener('close', () => { countryPicker.close(); clearPasswords(); setDeleteConfirmation(false); });
  window.addEventListener('slice-pop:language-changed', () => {
    renderPlayer();
    countryPicker.localise(i18n.language);
  });
  window.addEventListener('slice-pop:auth-changed', async () => {
    await refreshPlayer();
    if (el('rankingDialog').open) loadLeaderboard();
  });
  window.addEventListener('online', async () => {
    await refreshPlayer();
    if (el('rankingDialog').open) loadLeaderboard();
  });
  window.addEventListener('offline', () => {
    renderPlayer();
    if (el('rankingDialog').open) loadLeaderboard();
  });
  window.addEventListener('storage', () => {
    if (el('dailyChallengesDialog').open) renderObjectiveBoard();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (!el('endScreen').classList.contains('hidden')) renderResultBoost();
    if (el('dailyChallengesDialog').open) renderObjectiveBoard();
    submitPending();
  });
  countryPicker.localise(i18n.language);
  if (client.rankedPlayAvailable) {
    const details = el('rankingPrivacyDetails');
    details.dataset.i18n = 'replayPrivacy';
    details.textContent = t('replayPrivacy');
  }
  refreshPlayer();
})();
