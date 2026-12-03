(function () {
  'use strict';
  const i18n = window.TennisSlicePopI18n;
  const { t, LocalisedError } = i18n;
  const core = window.TennisSlicePopRanking;
  const client = core.createClient(window.TennisSlicePopRankingAdapter);
  const leaderboardLimit = 20;
  // Keep the shared target separate from new free-play rounds.
  const friendChallenge = window.TennisSlicePopGame.challenge;
  const el = id => document.getElementById(id);
  let player;
  let checkingSession = true;
  let accountFromEntry = false;
  let period = 'day';
  let competition = 'daily';
  let activeMatch = null;
  let pendingResult = null;
  let lastPlay = { mode: 'free', ranked: false };
  let dailyReady = false;
  let starting = false;
  let submitting = false;
  let boardRequest = 0;
  let dailyRequest = 0;
  let displayedDay = '';
  let authMode = 'login';
  let authBusy = false;
  let recoveryMode = false;
  let handledAuthReturn = false;
  let playerRequest = 0;
  let deletingAccount = false;
  const formatDay = (day, options) => new Intl.DateTimeFormat(i18n.language, {
    timeZone: 'UTC', ...options,
  }).format(new Date(day));
  const online = () => navigator.onLine !== false;
  const errorText = error => error instanceof LocalisedError ? error.message : t('genericError');

  // Keep validation in the selected language even when the browser uses another locale.
  for (const form of el('accountDialog').querySelectorAll('form')) {
    form.noValidate = true;
    form.addEventListener('submit', event => {
      const field = [...form.querySelectorAll('input')].find(input => input.willValidate && !input.validity.valid);
      if (!field) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const { valueMissing, typeMismatch, patternMismatch } = field.validity;
      el('accountStatus').textContent = patternMismatch ? t('deleteRequired')
        : valueMissing ? t('requiredField')
        : typeMismatch ? t('invalidEmail')
        : t('fieldLength', { min: field.minLength, max: field.maxLength });
      field.focus();
    });
  }

  function openDialog(id) {
    for (const dialog of document.querySelectorAll('.ranking-dialog[open]')) dialog.close();
    el(id).showModal();
  }
  function closeDialogs() {
    for (const dialog of document.querySelectorAll('.ranking-dialog[open]')) dialog.close();
  }
  function resultAction() {
    if (client.available && online() && (player || !client.authAvailable)) return 'leaderboard';
    if (player) return 'account';
    if (player === null && client.authAvailable && online()) return 'login';
    return null;
  }
  function renderResultAction() {
    const button = el('resultRankingBtn');
    const action = resultAction();
    const labels = {
      leaderboard: 'viewRankings',
      account: 'myAccountAction',
      login: client.available ? 'loginToRank' : 'login',
    };
    button.classList.toggle('hidden', action === null);
    button.textContent = action ? `${t(labels[action])} ↗` : '';
  }
  function renderPlayer() {
    const menuLabel = player ? (player.nickname || t('myAccount')) : checkingSession ? t('checkingSession')
      : player === null ? t('loginTitle') : t('accountUnavailableTitle');
    const accountLabel = player?.nickname ? t('namedAccount', { name: player.nickname }) : menuLabel;
    el('accountBtn').setAttribute('aria-label', accountLabel);
    el('accountBtn').title = accountLabel;
    el('accountBtn').disabled = checkingSession;
    el('courtEntryLoginBtn').disabled = checkingSession;
    el('accountMenuLabel').textContent = menuLabel;
    el('competeBtn').textContent = client.available && player ? t('playRanked') : (player ? t('myAccountAction') : t('loginSignup'));
    el('signInView').classList.toggle('hidden', Boolean(player) || recoveryMode);
    el('profileView').classList.toggle('hidden', !player || recoveryMode);
    el('recoveryView').classList.toggle('hidden', !recoveryMode);
    el('accountTitle').textContent = recoveryMode ? t('resetTitle') : player ? t('profileTitle') : authMode === 'signup' ? t('signupTitle') : authMode === 'reset' ? t('resetTitle') : t('loginTitle');
    el('rankedPlayBtn').disabled = !client.available || !player?.nickname || starting;
    el('rankedPlayBtn').classList.toggle('hidden', !client.available);
    el('profileRankingNote').classList.toggle('hidden', client.available);
    el('rankingNickname').value = player?.nickname || '';
    el('rankingNickname').disabled = Boolean(player?.nickname);
    el('nicknameForm').querySelector('button').classList.toggle('hidden', Boolean(player?.nickname));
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
    el('nicknameForm').querySelector('button').disabled = authDisabled;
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
    try {
      const result = await client.getPlayer();
      if (request !== playerRequest) return;
      player = result;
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
      accountFromEntry = !el('courtSelectScreen').classList.contains('hidden');
    }
    renderPlayer();
    if (player && !recoveryMode && !(authReturn && state?.error) &&
        (accountFromEntry || el('courtEntryDialog').open)) {
      enterLobby();
    } else if (recoveryMode || authReturn) {
      showAccount(state?.error || (recoveryMode ? t('confirmNewPassword') : player ? t('loggedIn') : t('loginLinkFailed')));
    }
  }
  function renderPlayAvailability() {
    el('playBtn').disabled = starting;
    el('dailyPlayBtn').disabled = starting || !dailyReady;
    el('challengeBanner').disabled = starting;
    el('playBtn').setAttribute('aria-label', t('playFreeLabel'));
  }
  async function refreshDaily() {
    const request = ++dailyRequest;
    dailyReady = false;
    el('dailyCaption').textContent = t('preparingDaily');
    renderPlayAvailability();
    try {
      const challenge = client.available && online()
        ? await client.getDailyChallenge() : await core.practiceChallenge();
      if (request !== dailyRequest) return;
      displayedDay = challenge.day;
      const caption = !online() ? t('dailyOffline')
        : client.available ? t('dailyOpen') : t('dailyPractice');
      el('dailyCaption').textContent = caption;
      dailyReady = true;
      renderPlayAvailability();
    } catch (error) {
      if (request !== dailyRequest) return;
      el('dailyCaption').textContent = t('dailyUnavailable');
    }
  }

  function emptyBoard(title, text, loading = false) {
    el('rankingRows').replaceChildren();
    el('rankingEmpty').classList.remove('hidden');
    el('rankingEmptyTitle').textContent = title;
    el('rankingEmptyText').textContent = text;
    el('rankingDialog').setAttribute('aria-busy', String(loading));
  }
  function appendRankingRow(fragment, row, rank, currentRank) {
    const tr = document.createElement('tr');
    const isCurrentPlayer = rank === currentRank;
    tr.classList.toggle('ranking-current-player', isCurrentPlayer);
    tr.classList.toggle('ranking-current-player-outside', isCurrentPlayer && rank > leaderboardLimit);
    [rank, row.nickname, row.score, row.max_rally].forEach((value, index) => {
      const td = document.createElement('td');
      td.textContent = String(value ?? '—');
      if (isCurrentPlayer && index === 1) {
        const label = document.createElement('span');
        label.classList.add('sr-only');
        label.textContent = ` · ${t('rankingYou')}`;
        td.appendChild(label);
      }
      tr.appendChild(td);
    });
    fragment.appendChild(tr);
  }
  async function loadLeaderboard() {
    const request = ++boardRequest;
    const day = core.lisbonDay();
    el('rankingContext').textContent = formatDay(day, period === 'day'
      ? { day: 'numeric', month: 'long', year: 'numeric' }
      : { month: 'long', year: 'numeric' });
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
      const response = await client.getLeaderboard({
        period, mode: competition, limit: leaderboardLimit, rules_version: core.RULES_VERSION,
      });
      if (request !== boardRequest) return;
      const rows = Array.isArray(response) ? response : response?.rows;
      if (!Array.isArray(rows)) throw new LocalisedError('rankingLoadError');
      const currentPlayer = response.current_player;
      const currentRank = Number.isSafeInteger(currentPlayer?.rank) && currentPlayer.rank > 0 ? currentPlayer.rank : null;
      el('rankingDialog').setAttribute('aria-busy', 'false');
      if (!rows.length) {
        emptyBoard(t('rankingEmptyTitle'), t('rankingEmptyBody'));
        return;
      }
      const fragment = document.createDocumentFragment();
      rows.slice(0, leaderboardLimit).forEach((row, index) => {
        appendRankingRow(fragment, row, index + 1, currentRank);
      });
      if (currentRank > leaderboardLimit) appendRankingRow(fragment, currentPlayer, currentRank, currentRank);
      el('rankingRows').replaceChildren(fragment);
      el('rankingEmpty').classList.add('hidden');
    } catch (error) {
      if (request === boardRequest) emptyBoard(t('rankingErrorTitle'), errorText(error));
    }
  }
  function showRankings() {
    openDialog('rankingDialog');
    loadLeaderboard();
  }
  function showAccount(message = '') {
    el('accountStatus').textContent = message;
    renderPlayer();
    el('rankedPlayBtn').textContent = competition === 'daily' ? t('rankedDaily') : t('rankedFree');
    openDialog('accountDialog');
  }
  function enterLobby() {
    accountFromEntry = false;
    closeDialogs();
    window.TennisSlicePopCourt.showLobby();
  }
  function enterCourt() {
    if (recoveryMode) {
      accountFromEntry = true;
      showAccount(t('confirmNewPassword'));
    } else if (player) {
      enterLobby();
    } else {
      openDialog('courtEntryDialog');
    }
  }
  function closeCourtEntry() {
    el('courtEntryDialog').close();
    el('enterCourtBtn').focus({ preventScroll: true });
  }
  function backFromAccount() {
    if (deletingAccount) return;
    if (!accountFromEntry) {
      el('accountDialog').close();
    } else if (!player && !authBusy && authMode !== 'login') {
      setAuthMode('login');
      el('authLoginMode').focus({ preventScroll: true });
    } else {
      accountFromEntry = false;
      openDialog('courtEntryDialog');
      el('courtEntryLoginBtn').focus({ preventScroll: true });
    }
  }

  async function play(mode = 'free', ranked = false, friend = false) {
    if (starting || window.TennisSlicePopGame.phase === 'playing' || (friend && !friendChallenge)) return;
    if (ranked && (!player || !player.nickname)) { showAccount(); return; }
    if (ranked && !client.available) { showAccount(t('rankingUnavailable')); return; }
    if (ranked && pendingResult) {
      showAccount(t('submitFirst'));
      return;
    }
    // Unlock audio inside the player's gesture, before seed/session requests.
    window.TennisSlicePopGame.prepareAudio?.();
    starting = true;
    renderPlayAvailability();
    el('rankedPlayBtn').disabled = true;
    try {
      let seed = friend ? friendChallenge.seed : window.TennisSlicePopGame.createSeed();
      let session = null;
      if (ranked) {
        if (!online()) throw new LocalisedError('rankedOffline');
        el('accountStatus').textContent = t('reservingMatch');
        session = await client.startMatch(mode);
        if (!session || typeof session.session_id !== 'string' || !session.session_id ||
            session.rules_version !== core.RULES_VERSION || !Number.isInteger(session.seed) ||
            session.seed < 0 || session.seed > 0xFFFFFFFF) {
          throw new LocalisedError('matchSetupError');
        }
        seed = session.seed;
      } else if (mode === 'daily') {
        // Fetch again at play time so a lobby left open across midnight stays current.
        const challenge = client.available && online()
          ? await client.getDailyChallenge() : await core.practiceChallenge();
        seed = challenge.seed;
      }
      activeMatch = session;
      lastPlay = { mode, ranked, friend };
      closeDialogs();
      const options = { mode, seed };
      if (friend) options.challenge = true;
      window.TennisSlicePopGame.start(options);
    } catch (error) {
      showAccount(errorText(error));
    } finally {
      starting = false;
      el('rankedPlayBtn').disabled = !client.available || !player?.nickname;
      renderPlayAvailability();
    }
  }

  async function submitPending() {
    if (!pendingResult || submitting) return;
    submitting = true;
    const pending = pendingResult;
    el('retrySubmitBtn').classList.add('hidden');
    el('submissionStatus').textContent = t('sendingResult');
    try {
      const receipt = await client.submitMatch(pending.sessionId, pending.result);
      if (!receipt || receipt.accepted !== true) throw new LocalisedError('resultUnconfirmed');
      pendingResult = null;
      el('submissionStatus').textContent = t('resultAccepted');
    } catch (error) {
      el('submissionStatus').textContent = errorText(error);
      el('retrySubmitBtn').classList.remove('hidden');
    } finally { submitting = false; }
  }

  window.addEventListener('slice-pop:round-abandoned', () => { activeMatch = null; });
  window.addEventListener('slice-pop:round-ended', event => {
    el('retrySubmitBtn').classList.add('hidden');
    if (activeMatch) {
      pendingResult = { sessionId: activeMatch.session_id, result: core.matchPayload(event.detail) };
      activeMatch = null;
      submitPending();
    } else if (pendingResult) {
      el('submissionStatus').textContent = t('previousPending');
      el('retrySubmitBtn').classList.remove('hidden');
    } else {
      el('submissionStatus').textContent = `${event.detail.mode === 'daily' ? t('dailyPracticeResult') : t('freeResult')} · ${Math.round(event.detail.duration_ms / 1000)}s.`;
    }
    renderResultAction();
  });
  window.TennisSlicePopLobby = Object.freeze({
    enterCourt,
    play: () => play('free'),
    challenge: () => play('free', false, true),
    replay: () => play(lastPlay.mode, lastPlay.ranked, lastPlay.friend),
  });
  el('rankingBtn').addEventListener('click', showRankings);
  el('accountBtn').addEventListener('click', () => showAccount());
  el('courtEntryLoginBtn').addEventListener('click', () => {
    if (checkingSession) return;
    accountFromEntry = true;
    setAuthMode('login');
    showAccount();
  });
  el('courtEntryGuestBtn').addEventListener('click', enterLobby);
  el('courtEntryBackBtn').addEventListener('click', closeCourtEntry);
  el('courtEntryDialog').addEventListener('cancel', event => { event.preventDefault(); closeCourtEntry(); });
  el('accountBackBtn').addEventListener('click', backFromAccount);
  el('dailyPlayBtn').addEventListener('click', () => { if (dailyReady) play('daily'); });
  renderPlayAvailability();
  el('rankingRefreshBtn').addEventListener('click', loadLeaderboard);
  el('rankingMode').addEventListener('change', () => { competition = el('rankingMode').value; loadLeaderboard(); });
  document.querySelectorAll('[data-period]').forEach(button => button.addEventListener('click', () => {
    period = button.dataset.period;
    document.querySelectorAll('[data-period]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    loadLeaderboard();
  }));
  document.querySelectorAll('[data-close-dialog]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
  el('competeBtn').addEventListener('click', () => showAccount());
  el('rankedPlayBtn').addEventListener('click', () => play(competition, true));
  el('resultRankingBtn').addEventListener('click', () => {
    const action = resultAction();
    if (action === 'leaderboard') showRankings();
    if (action === 'account') showAccount();
    if (action === 'login') {
      setAuthMode('login');
      showAccount(client.available ? t('practiceResultNote') : '');
    }
  });
  el('retrySubmitBtn').addEventListener('click', submitPending);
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
    finally { authBusy = false; renderPlayer(); }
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
        el('accountStatus').textContent = result.signedIn ? t('signedUp') : t('checkEmail');
      } else {
        await client.signInEmail(email, password);
        clearPasswords();
        await refreshPlayer();
        el('accountStatus').textContent = t('loggedIn');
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
    if (player?.nickname) { el('accountStatus').textContent = t('fixedNickname'); return; }
    const nickname = el('rankingNickname').value;
    await authAction(async () => {
      player = await client.saveNickname(nickname);
      renderPlayer();
      el('accountStatus').textContent = t('nicknameSaved');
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
        await client.deleteAccount('APAGAR');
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
    if (deletingAccount || accountFromEntry) { event.preventDefault(); backFromAccount(); }
  });
  el('accountDialog').addEventListener('close', () => { clearPasswords(); setDeleteConfirmation(false); });
  window.addEventListener('slice-pop:language-changed', () => {
    renderPlayer();
    refreshDaily();
  });
  window.addEventListener('slice-pop:auth-changed', async () => {
    await refreshPlayer();
    if (el('rankingDialog').open) loadLeaderboard();
  });
  window.addEventListener('online', () => { refreshPlayer(); refreshDaily(); if (el('rankingDialog').open) loadLeaderboard(); });
  window.addEventListener('offline', () => { renderPlayer(); refreshDaily(); if (el('rankingDialog').open) loadLeaderboard(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && core.lisbonDay() !== displayedDay) refreshDaily();
  });
  refreshPlayer();
  refreshDaily();
})();
