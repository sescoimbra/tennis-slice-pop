(function () {
  'use strict';
  const i18n = window.TennisSlicePopI18n;
  const { t, LocalisedError } = i18n;
  const core = window.TennisSlicePopRanking;
  const client = core.createClient(window.TennisSlicePopRankingAdapter);
  const leaderboardLimit = 20;
  const el = id => document.getElementById(id);
  const profile = window.TennisSlicePopProfile;
  const countryPicker = profile.createCountryPicker({
    input: el('profileCountry'), list: el('profileCountryOptions'),
    selectedFlag: el('profileCountryFlag'), empty: el('profileCountryEmpty'),
  });
  const inviteKey = 'slice-pop-friend-invite';
  const invitePattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  let invite;
  try {
    const url = new URL(window.location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const token = fragment.get('invite') || window.sessionStorage.getItem(inviteKey);
    if (invitePattern.test(token || '')) invite = token;
    if (invite) window.sessionStorage.setItem(inviteKey, invite);
    if (fragment.has('invite')) {
      fragment.delete('invite');
      url.hash = fragment.toString();
      window.history.replaceState(window.history.state, '', url);
    }
  } catch (_) { /* The current page can use its link even without storage. */ }
  let player;
  let accountFromFriends = false;
  let accountFromRanking = false;
  let inviteOpened = false;
  let friendsRequest = 0;
  let sharingRevision = 0;
  let sharedScoreEnabled = false;
  let scorePlayerId;
  let friends = [];
  let inviterName = '';
  let checkingSession = true;
  let accountFromEntry = false;
  let period = 'day';
  let rankingSurface = 'clay';
  let activeMatch = null;
  let localOnly = false;
  const pendingResults = new Map();
  const pendingPrefix = 'slice-pop-ranked-replay:';
  let lastPlay = { mode: 'free', ranked: false };
  let dailyReady = false;
  let dailyCaptionKey = 'preparingDaily';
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
  const profileComplete = () => Boolean(player?.nickname && profile?.valid(player.nationality, player.gender));
  const friendsStatus = text => { el('friendsStatus').textContent = text; };

  function showProfileDetails() {
    countryPicker.setValue(player?.nationality || '');
    const option = [...el('profileGender').options].find(option => option.value === (player?.gender || ''));
    if (option) option.selected = true;
  }
  function renderFriends() {
    el('friendsInviteName').textContent = inviterName ? t('friendsInviteFrom', { name: inviterName }) : '';
    el('friendsInvitePrompt').classList.toggle('hidden', !inviterName);
    el('friendsSharing').checked = sharedScoreEnabled;
    el('friendsEmpty').classList.toggle('hidden', friends.length > 0);
    const numbers = new Intl.NumberFormat(i18n.language);
    el('friendsList').replaceChildren(...friends.map(friend => {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = friend.nickname;
      const score = document.createElement('span');
      score.textContent = friend.score === null ? t('friendsNoScore') : t('friendsScore', { n: numbers.format(friend.score) });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-button';
      remove.textContent = t('friendsRemove');
      remove.setAttribute('aria-label', t('friendsRemoveName', { name: friend.nickname }));
      remove.addEventListener('click', () => friendAction(remove, async () => {
        await client.friends({ action: 'remove', id: friend.id });
        await loadFriends();
      }));
      row.append(name, score, remove);
      return row;
    }));
  }
  async function loadFriends() {
    const request = ++friendsRequest;
    const dialog = el('friendsDialog');
    const canOpen = profileComplete() && online();
    el('friendsAccountBtn').classList.toggle('hidden', canOpen || !online() || !client.authAvailable);
    el('friendsAccountBtn').textContent = t(player ? 'friendsComplete' : 'login');
    el('friendsControls').classList.add('hidden');
    inviterName = '';
    renderFriends();
    if (!canOpen) {
      friendsStatus(t(!online() ? 'accountOffline' : !client.authAvailable ? 'friendsUnavailable' : player ? 'friendsProfile' : 'friendsLogin'));
      return;
    }
    friendsStatus(t('connecting'));
    const revision = sharingRevision;
    try {
      const result = await client.friends({ action: 'list' });
      if (request !== friendsRequest || !dialog.open) return;
      friends = result.friends;
      if (revision === sharingRevision) sharedScoreEnabled = result.sharing;
      el('friendsControls').classList.remove('hidden');
      friendsStatus('');
      if (invite) {
        try {
          const result = await client.friends({ action: 'inspect', token: invite });
          if (request !== friendsRequest || !dialog.open) return;
          inviterName = result.nickname;
        } catch (error) {
          if (request !== friendsRequest || !dialog.open) return;
          if (['friendsInviteInvalid', 'friendsInviteSelf'].includes(error.key)) clearInvite();
          friendsStatus(errorText(error));
        }
      }
      renderFriends();
    } catch (error) {
      if (request === friendsRequest && dialog.open) friendsStatus(errorText(error));
    }
  }
  function showFriends() {
    openDialog('friendsDialog');
    loadFriends();
  }
  function clearInvite() {
    invite = '';
    try { window.sessionStorage.removeItem(inviteKey); } catch (_) {}
  }
  function openIncomingInvite() {
    if (!invite || inviteOpened || checkingSession || recoveryMode || !el('creatorIntro').hidden) return;
    inviteOpened = true;
    window.TennisSlicePopCourt.showLobby();
    showFriends();
  }
  async function friendAction(control, action) {
    control.disabled = true;
    friendsStatus('');
    try { await action(); }
    catch (error) { friendsStatus(errorText(error)); }
    finally { control.disabled = false; }
  }
  function clearInviteLink() {
    el('friendsLink').value = '';
    el('friendsLinkBox').classList.add('hidden');
  }
  async function refreshSharing(request) {
    if (!profileComplete() || !online()) return;
    const revision = sharingRevision;
    try {
      const result = await client.friends({ action: 'sharing-status' });
      if (request === playerRequest && revision === sharingRevision) sharedScoreEnabled = result.sharing;
    } catch (_) { /* Social features are optional during offline play or before deployment. */ }
  }

  // Keep validation in the selected language even when the browser uses another locale.
  for (const form of el('accountDialog').querySelectorAll('form')) {
    form.noValidate = true;
    form.addEventListener('submit', event => {
      const field = [...form.querySelectorAll('input, select')].find(input => input.willValidate && !input.validity.valid);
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
  const canViewResultLeaderboard = () => client.available && online() && profileComplete();
  function renderResultAction() {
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
    el('rankingBtn').classList.toggle('hidden', !profileComplete());
    el('rankingBtn').disabled = checkingSession || !profileComplete();
    el('lobbyBests').classList.toggle('hidden', !player);
    window.TennisSlicePopGame.refreshProgress?.();
    el('friendsBtn').disabled = checkingSession;
    el('courtEntryLoginBtn').disabled = checkingSession;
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
    try {
      const result = await client.getPlayer();
      if (request !== playerRequest) return;
      const detailsChanged = Boolean(player) !== Boolean(result) || player?.nationality !== result?.nationality || player?.gender !== result?.gender;
      if (player?.id !== result?.id) {
        sharedScoreEnabled = false;
        friends = [];
        clearInviteLink();
      }
      player = result;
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
      accountFromEntry = !el('courtSelectScreen').classList.contains('hidden');
    }
    renderPlayer();
    refreshSharing(request);
    submitPending();
    if (invite && !inviteOpened && !recoveryMode && !state?.error) {
      openIncomingInvite();
    } else if (accountFromFriends && profileComplete() && !recoveryMode && !authBusy) {
      accountFromFriends = false;
      showFriends();
    } else if (player && !recoveryMode && !(authReturn && state?.error) &&
        (accountFromEntry || el('courtEntryDialog').open)) {
      enterLobby();
    } else if (recoveryMode || authReturn) {
      showAccount(state?.error || (recoveryMode ? t('confirmNewPassword') : player ? t('loggedIn') : t('loginLinkFailed')));
    }
  }
  function renderPlayAvailability() {
    const readyProfile = profileComplete();
    el('playBtn').disabled = starting;
    el('dailyPlayBtn').disabled = starting || checkingSession || (readyProfile && (!dailyReady || !online()));
    el('lobbyMissionBtn').disabled = starting || checkingSession ||
      (readyProfile && online() && window.TennisSlicePopProgress.status().mode === 'daily' && !dailyReady);
    el('challengeBanner').disabled = starting;
    const dailyButton = el('dailyPlayBtn');
    const dailyLabel = !checkingSession && !player ? 'dailyLoginAction' : 'dailyChallenge';
    if (dailyButton.dataset.i18n !== dailyLabel) {
      dailyButton.dataset.i18n = dailyLabel;
      dailyButton.textContent = t(dailyLabel);
    }
    el('dailyCaption').classList.toggle('hidden', !checkingSession && !player);
    const caption = t(dailyCaptionKey);
    if (el('dailyCaption').textContent !== caption) el('dailyCaption').textContent = caption;
    el('playBtn').setAttribute('aria-label', t('playFreeLabel'));
  }
  async function refreshDaily() {
    const request = ++dailyRequest;
    dailyReady = false;
    if (!online()) {
      dailyCaptionKey = 'dailyOffline';
      renderPlayAvailability();
      return;
    }
    dailyCaptionKey = 'preparingDaily';
    renderPlayAvailability();
    try {
      const challenge = client.available && online()
        ? await client.getDailyChallenge() : await core.practiceChallenge();
      if (request !== dailyRequest) return;
      displayedDay = challenge.day;
      dailyCaptionKey = 'dailyPractice';
      dailyReady = true;
      renderPlayAvailability();
    } catch (error) {
      if (request !== dailyRequest) return;
      dailyCaptionKey = 'dailyUnavailable';
      renderPlayAvailability();
    }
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
    [rank, row.nickname, row.score, row.max_rally].forEach((value, index) => {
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
        period, mode: 'free', surface: rankingSurface, limit: leaderboardLimit, rules_version: core.RULES_VERSION,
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
      const countries = new Intl.DisplayNames(i18n.language, { type: 'region' });
      rows.slice(0, leaderboardLimit).forEach((row, index) => {
        appendRankingRow(fragment, row, index + 1, currentRank, countries);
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
  function showRankings(useCurrentCourt = false) {
    if (checkingSession) return;
    if (!player) {
      setAuthMode('login');
      showAccount();
      return;
    }
    if (!profileComplete()) { showAccount(); return; }
    if (useCurrentCourt) {
      rankingSurface = window.TennisSlicePopCourt.surface;
      selectRankingPeriod('day');
    }
    for (const option of el('rankingSurface').options) option.selected = option.value === rankingSurface;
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
  function enterLobby() {
    if (player && !profileComplete()) {
      accountFromEntry = true;
      showAccount();
      return;
    }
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
    if (accountFromRanking) {
      accountFromRanking = false;
      if (player) showRankings();
      else el('accountDialog').close();
    } else if (accountFromFriends) {
      accountFromFriends = false;
      showFriends();
    } else if (!accountFromEntry || player) {
      accountFromEntry = false;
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

  async function play(mode = 'free', ranked = false, friend = false, surface, mission = false) {
    if (starting || window.TennisSlicePopGame.phase === 'playing' || (friend && !window.TennisSlicePopGame.challenge)) return;
    if ((mode === 'daily' || friend || mission) && (checkingSession || !requirePlayProfile())) return;
    if (mode === 'daily' && !online()) { showAccount(t('modeNeedsConnection')); return; }
    if (player && !profileComplete() && (online() || mode === 'daily' || friend)) { showAccount(); return; }
    // Unlock audio inside the player's gesture, before seed/session requests.
    window.TennisSlicePopGame.prepareAudio?.();
    starting = true;
    renderPlayAvailability();
    try {
      if (mission || mode === 'daily') {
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
      let seed = friend ? await window.TennisSlicePopGame.claimChallenge() : window.TennisSlicePopGame.createSeed();
      if (seed === null) return;
      let session = null;
      let day;
      if (ranked && client.rankedPlayAvailable && profileComplete() && online()) {
        const owner = player.id;
        const court = surface ?? window.TennisSlicePopCourt.surface;
        try {
          const reservation = await client.startMatch(court, owner);
          if (owner === player?.id && typeof reservation?.session_id === 'string' &&
              reservation.rules_version === globalThis.TennisSlicePopRankedReplay.VERSION &&
              Number.isInteger(reservation.seed) && reservation.seed >= 0 && reservation.seed <= 0xFFFFFFFF) {
            session = { id: reservation.session_id, owner };
            seed = reservation.seed;
          }
        } catch (_) {
          // A failed reservation still allows ordinary local Free Play.
        }
      } else if (mode === 'daily') {
        // Fetch again at play time so a lobby left open across midnight stays current.
        const challenge = client.available && online()
          ? await client.getDailyChallenge() : await core.practiceChallenge();
        seed = challenge.seed;
        day = challenge.day;
        if (!requirePlayProfile()) return;
        if (!online()) throw new LocalisedError('modeNeedsConnection');
      }
      activeMatch = session;
      localOnly = !session && mode === 'free' && !friend && (!online() || (ranked && client.rankedPlayAvailable));
      scorePlayerId = sharedScoreEnabled && online() ? player?.id : null;
      lastPlay = { mode, ranked };
      closeDialogs();
      const options = { mode, seed, missionEligible: profileComplete() && online() };
      if (!online() && !session) options.streakEligible = false;
      if (session) options.ranked = true;
      if (day) options.day = day;
      if (friend) options.challenge = true;
      if (surface) window.TennisSlicePopCourt.select(surface);
      window.TennisSlicePopGame.start(options);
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
          const inputs = JSON.parse(localStorage.getItem(key));
          if (sessionId && Array.isArray(inputs)) pendingResults.set(key, { owner, sessionId, inputs, saved: true });
        } catch (_) { /* A damaged entry must not block other replays. */ }
      }
    } catch (_) { /* Current tab can send without persistent storage. */ }
  }

  async function submitPending() {
    if (!client.rankedPlayAvailable || !player?.id || submitting) return;
    const owner = player.id;
    recoverPending(owner);
    const entries = [...pendingResults].filter(([, pending]) => pending.owner === owner);
    if (!entries.length) return;
    if (!online()) {
      el('submissionStatus').textContent = t(entries.every(([, pending]) => pending.saved) ? 'resultQueued' : 'resultOnlyInTab');
      return;
    }
    submitting = true;
    el('retrySubmitBtn').classList.add('hidden');
    el('submissionStatus').textContent = t('sendingResult');
    try {
      for (const [key, pending] of entries) {
        if (player?.id !== owner || !online()) return;
        const receipt = await client.submitMatch(pending.sessionId, pending.inputs, owner);
        if (receipt?.accepted !== true && receipt?.rejected !== true) throw new LocalisedError('resultUnconfirmed');
        pendingResults.delete(key);
        try { localStorage.removeItem(key); } catch (_) {}
        if (player?.id === owner) el('submissionStatus').textContent = t(receipt.accepted ? 'resultAccepted' : 'rankedResultRejected');
      }
    } catch (error) {
      if (player?.id === owner) {
        el('submissionStatus').textContent = online() ? errorText(error)
          : t(entries.every(([, pending]) => pending.saved) ? 'resultQueued' : 'resultOnlyInTab');
        el('retrySubmitBtn').classList.remove('hidden');
      }
    } finally { submitting = false; }
  }

  window.addEventListener('slice-pop:round-abandoned', () => { activeMatch = null; scorePlayerId = null; });
  window.addEventListener('slice-pop:round-ended', event => {
    if (scorePlayerId && scorePlayerId === player?.id && sharedScoreEnabled && online()) {
      client.friends({ action: 'score', owner: scorePlayerId, score: Math.max(0, event.detail.score) }).catch(() => {});
    }
    scorePlayerId = null;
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
      pendingResults.set(key, { owner, sessionId, inputs, saved });
      activeMatch = null;
      submitPending();
    } else {
      const label = event.detail.mode === 'daily' ? 'dailyPracticeResult' : localOnly ? 'freeLocalResult' : 'freeResult';
      el('submissionStatus').textContent = `${t(label)} · ${Math.round(event.detail.duration_ms / 1000)}s.`;
    }
    renderResultAction();
  });
  window.TennisSlicePopLobby = Object.freeze({
    enterCourt,
    get canPlayDaily() { return profileComplete(); },
    play: () => play('free', true),
    challenge: () => play('free', false, true),
    replay: () => play(lastPlay.mode, lastPlay.ranked),
  });
  el('rankingBtn').addEventListener('click', () => { if (profileComplete()) showRankings(true); });
  el('friendsBtn').addEventListener('click', showFriends);
  el('friendsBackBtn').addEventListener('click', () => el('friendsDialog').close());
  el('friendsAccountBtn').addEventListener('click', () => {
    accountFromFriends = true;
    if (!player) setAuthMode('login');
    showAccount(player ? t('friendsProfile') : '');
  });
  el('friendsInviteBtn').addEventListener('click', event => friendAction(event.currentTarget, async () => {
    const { token } = await client.friends({ action: 'invite' });
    const url = new URL('./', window.location.href);
    url.hash = new URLSearchParams({ invite: token }).toString();
    el('friendsLink').value = url.href;
    el('friendsLinkBox').classList.remove('hidden');
  }));
  el('friendsCopyBtn').addEventListener('click', event => friendAction(event.currentTarget, async () => {
    const link = el('friendsLink');
    try {
      await navigator.clipboard.writeText(link.value);
      friendsStatus(t('friendsCopied'));
    } catch (_) {
      link.select();
      friendsStatus(t('friendsCopyManual'));
    }
  }));
  el('friendsRevokeBtn').addEventListener('click', event => friendAction(event.currentTarget, async () => {
    await client.friends({ action: 'revoke' });
    clearInviteLink();
  }));
  el('friendsAcceptBtn').addEventListener('click', event => friendAction(event.currentTarget, async () => {
    try {
      await client.friends({ action: 'accept', token: invite });
    } catch (error) {
      if (error.key === 'friendsInviteInvalid') {
        clearInvite();
        await loadFriends();
      }
      throw error;
    }
    clearInvite();
    await loadFriends();
  }));
  el('friendsIgnoreBtn').addEventListener('click', () => {
    clearInvite();
    inviterName = '';
    renderFriends();
  });
  el('friendsSharing').addEventListener('change', event => {
    const control = event.currentTarget;
    const enabled = control.checked;
    friendAction(control, async () => {
      try {
        await client.friends({ action: 'sharing', enabled });
        sharingRevision++;
        sharedScoreEnabled = enabled;
      } finally { control.checked = sharedScoreEnabled; }
    });
  });
  window.addEventListener('slice-pop:intro-finished', openIncomingInvite);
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
  el('dailyPlayBtn').addEventListener('click', () => {
    if (!checkingSession && (dailyReady || !profileComplete())) play('daily');
  });
  el('lobbyMissionBtn').addEventListener('click', () => {
    if (checkingSession || starting) return;
    if (!requirePlayProfile()) return;
    if (!online()) { showAccount(t('modeNeedsConnection')); return; }
    const { mode, surface } = window.TennisSlicePopProgress.status();
    if (mode !== 'daily' || dailyReady) play(mode, false, false, surface, true);
  });
  renderPlayAvailability();
  el('rankingRefreshBtn').addEventListener('click', loadLeaderboard);
  el('rankingSurface').addEventListener('change', () => {
    rankingSurface = el('rankingSurface').value;
    loadLeaderboard();
  });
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
      if (accountFromFriends && profileComplete() && el('accountDialog').open) {
        accountFromFriends = false;
        showFriends();
      }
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
      if (accountFromEntry && profileComplete()) enterLobby();
    });
  });
  el('signOutBtn').addEventListener('click', async () => {
    await authAction(async () => {
      await client.signOut();
      ++playerRequest;
      player = null;
      sharedScoreEnabled = false;
      clearInviteLink();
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
          recoverPending(owner);
          for (const [key, pending] of pendingResults) {
            if (pending.owner !== owner) continue;
            pendingResults.delete(key);
            try { localStorage.removeItem(key); } catch (_) {}
          }
        }
        ++playerRequest;
        player = null;
        sharedScoreEnabled = false;
        clearInviteLink();
        recoveryMode = false;
        clearPasswords();
        el('rankingEmail').value = '';
        setDeleteConfirmation(false);
        el('accountStatus').textContent = t('accountDeleted');
      } finally { deletingAccount = false; }
    });
  });
  el('accountDialog').addEventListener('cancel', event => {
    if (deletingAccount || accountFromEntry || accountFromFriends || accountFromRanking) { event.preventDefault(); backFromAccount(); }
  });
  el('accountDialog').addEventListener('close', () => { countryPicker.close(); clearPasswords(); setDeleteConfirmation(false); });
  window.addEventListener('slice-pop:language-changed', () => {
    renderPlayer();
    countryPicker.localise(i18n.language);
    if (el('friendsDialog').open) loadFriends();
    refreshDaily();
  });
  window.addEventListener('slice-pop:auth-changed', async () => {
    await refreshPlayer();
    if (el('rankingDialog').open) loadLeaderboard();
    if (el('friendsDialog').open) loadFriends();
  });
  window.addEventListener('online', async () => {
    await refreshPlayer();
    refreshDaily();
    if (el('rankingDialog').open) loadLeaderboard();
    if (el('friendsDialog').open) loadFriends();
  });
  window.addEventListener('offline', () => {
    renderPlayer();
    refreshDaily();
    if (el('rankingDialog').open) loadLeaderboard();
    if (el('friendsDialog').open) loadFriends();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (core.lisbonDay() !== displayedDay) refreshDaily();
    submitPending();
  });
  countryPicker.localise(i18n.language);
  if (client.rankedPlayAvailable) {
    const details = el('rankingPrivacyDetails');
    details.dataset.i18n = 'replayPrivacy';
    details.textContent = t('replayPrivacy');
  }
  refreshPlayer();
  refreshDaily();
})();
