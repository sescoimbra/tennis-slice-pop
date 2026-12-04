/* Shared rules and the adapter boundary. No backend credentials live here. */
(function (root) {
  'use strict';
  const { LocalisedError } = root.TennisSlicePopI18n;
  const RULES_VERSION = 'slice-pop-v1';

  function lisbonDay(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const part = type => parts.find(item => item.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }

  async function practiceChallenge(date = new Date()) {
    if (!root.crypto?.subtle) throw new LocalisedError('challengeNeedsHttps');
    const day = lisbonDay(date);
    const bytes = new TextEncoder().encode(`slice-pop:daily:${day}:${RULES_VERSION}`);
    const hash = await root.crypto.subtle.digest('SHA-256', bytes);
    return { day, seed: new DataView(hash).getUint32(0, false), rules_version: RULES_VERSION };
  }

  function checkChallenge(challenge) {
    if (!challenge || !/^\d{4}-\d{2}-\d{2}$/.test(challenge.day) ||
        !Number.isInteger(challenge.seed) || challenge.seed < 0 || challenge.seed > 0xFFFFFFFF ||
        challenge.rules_version !== RULES_VERSION) {
      throw new LocalisedError('challengeVersion');
    }
    return challenge;
  }

  function normalizeNickname(value) {
    const nickname = value.normalize('NFKC').trim();
    if (!/^[\p{L}\p{N}_-]{3,20}$/u.test(nickname)) {
      throw new LocalisedError('invalidNickname');
    }
    return nickname;
  }

  function matchPayload(result) {
    // An explicit projection prevents identity/seed fields being sent as authority.
    return Object.fromEntries(['score', 'hits', 'max_rally', 'duration_ms', 'gold_hits', 'bomb_hits']
      .map(key => [key, result[key]]));
  }

  function createClient(adapter = null) {
    const available = Boolean(adapter) && adapter.rankingAvailable !== false;
    const authAvailable = Boolean(adapter) && adapter.authAvailable !== false;
    async function call(method, input) {
      if (!adapter || typeof adapter[method] !== 'function') {
        throw new LocalisedError('rankedEntriesSoon');
      }
      // Bound a stalled adapter so it cannot leave the lobby blocked indefinitely.
      let timer;
      try {
        return await Promise.race([
          Promise.resolve().then(() => adapter[method](input)),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new LocalisedError('connectionTimeout')), 15000);
          }),
        ]);
      } finally { clearTimeout(timer); }
    }
    return Object.freeze({
      available,
      authAvailable,
      getPlayer: () => authAvailable ? call('getPlayer') : Promise.resolve(null),
      getDailyChallenge: async () => checkChallenge(await call('getDailyChallenge')),
      getLeaderboard: filters => call('getLeaderboard', filters),
      signInGoogle: () => call('signInGoogle'),
      signInEmail: (email, password) => call('signInEmail', { email, password }),
      signUp: (email, password) => call('signUp', { email, password }),
      resetPassword: email => call('resetPassword', { email }),
      updatePassword: password => call('updatePassword', { password }),
      saveNickname: nickname => call('saveNickname', { nickname: normalizeNickname(nickname) }),
      saveProfile: details => call('saveProfile', details),
      friends: details => call('friends', details),
      signOut: () => call('signOut'),
      deleteAccount: confirmation => call('deleteAccount', { confirmation }),
      startMatch: mode => call('startMatch', { mode, rules_version: RULES_VERSION }),
      submitMatch: (sessionId, result) => call('submitMatch', {
        session_id: sessionId, ...matchPayload(result),
      }),
    });
  }

  root.TennisSlicePopRanking = Object.freeze({
    RULES_VERSION, lisbonDay, practiceChallenge, checkChallenge, normalizeNickname, matchPayload, createClient,
  });
})(globalThis);
