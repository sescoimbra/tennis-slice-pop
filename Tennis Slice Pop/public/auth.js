/* Supabase Auth adapter. Ranking writes remain disabled until a server validates them. */
(function (root) {
  'use strict';
  const { LocalisedError } = root.TennisSlicePopI18n;
  function authError(error) {
    if (error?.message === 'TSP_NICKNAME_BLOCKED') return new LocalisedError('friendsNicknameBlocked');
    if (error?.message === 'TSP_PROFILE_LOCKED') return new LocalisedError('profileFixed');
    const messages = {
      invalid_credentials: 'invalidCredentials',
      email_not_confirmed: 'emailNotConfirmed',
      user_already_exists: 'existingEmail',
      email_exists: 'existingEmail',
      signup_disabled: 'signupDisabled',
      provider_disabled: 'googleDisabled',
      weak_password: 'weakPassword',
      same_password: 'samePassword',
      over_email_send_rate_limit: 'emailLimit',
      over_request_rate_limit: 'requestLimit',
      email_address_not_authorized: 'emailNotReady',
      email_address_invalid: 'invalidEmail',
      otp_expired: 'expiredLink',
      flow_state_expired: 'expiredFlow',
      session_not_found: 'sessionExpired',
    };
    if (Object.hasOwn(messages, error?.code)) return new LocalisedError(messages[error.code]);
    if (error?.name === 'AuthSessionMissingError') return new LocalisedError(messages.session_not_found);
    if (error?.name === 'AuthRetryableFetchError' || error instanceof TypeError) {
      return new LocalisedError('connectionFailed');
    }
    return new LocalisedError('authFailed');
  }
  function createAdapter(createClient, config) {
    const landing = new URL(root.location.href);
    const hash = new URLSearchParams(landing.hash.slice(1));
    const callback = hash.get('type') === 'recovery' ? 'recovery'
      : hash.has('access_token') || hash.has('error') || landing.searchParams.has('error') ? 'callback' : null;
    const client = createClient(config.url, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
    let recovery = false;
    let initializationError = null;
    const recoveryKey = 'tennis-slice-pop-password-recovery';
    function rememberRecovery(value) {
      recovery = value;
      try {
        if (value) root.sessionStorage.setItem(recoveryKey, '1');
        else root.sessionStorage.removeItem(recoveryKey);
      } catch (_) { /* The current tab still supports recovery without storage. */ }
    }
    try { recovery = root.sessionStorage.getItem(recoveryKey) === '1'; } catch (_) {}
    const notify = event => root.setTimeout(() => {
      root.dispatchEvent(new root.CustomEvent('slice-pop:auth-changed', { detail: { event } }));
    }, 0);
    client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') rememberRecovery(true);
      if (event === 'SIGNED_OUT') rememberRecovery(false);
      // Do not call an async Auth method while the SDK holds its session lock.
      notify(event);
    });
    const ready = client.auth.initialize().then(({ error }) => {
      if (error) initializationError = authError(error);
    }).catch(error => { initializationError = authError(error); }).then(() => {
      notify('INITIALIZED');
    });
    function redirect() {
      const url = new URL('./', root.location.href);
      return url.href;
    }
    function player(user) {
      if (!user) return null;
      let nickname = null;
      try {
        if (typeof user.user_metadata?.nickname === 'string') {
          nickname = root.TennisSlicePopRanking.normalizeNickname(user.user_metadata.nickname);
        }
      } catch (_) { /* Invalid legacy metadata is treated as an unset nickname. */ }
      const { nationality, gender } = user.user_metadata || {};
      const profile = root.TennisSlicePopProfile;
      const details = { nickname };
      if (profile?.validNationality(nationality)) details.nationality = nationality;
      if (profile?.validGender(gender)) details.gender = gender;
      if (details.nationality && details.gender) details.id = user.id;
      return details;
    }
    async function request(method, input) {
      await ready;
      try {
        const result = await client.auth[method](input);
        if (result.error) throw result.error;
        return result.data;
      } catch (error) { throw authError(error); }
    }
    function validPassword(password) {
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        throw new LocalisedError('passwordLength');
      }
      return password;
    }
    async function ranking(action, input) {
      await ready;
      const { data, error } = await client.functions.invoke('ranking', { body: { ...input, action } });
      if (error) throw new LocalisedError(action === 'leaderboard' ? 'rankingLoadError' : 'resultUnconfirmed');
      return data;
    }
    const challengeErrors = {
      challenge_source: 'duelNoSource', challenge_limit: 'duelLimit',
      challenge_unavailable: 'duelUnavailable', challenge_closed: 'duelClosed', challenge_used: 'duelUsed',
      rate_limited: 'friendsRateLimited',
    };
    async function friendsV2(input) {
      await ready;
      const { data, error } = await client.rpc(input.operation, input.payload);
      const labels = {
        login_required: 'friendsLogin', profile_required: 'friendsProfile',
        invite_invalid: 'friendsInviteInvalid', invite_self: 'friendsInviteSelf',
        friends_limit: 'friendsLimit', blocked: 'friendsBlockedError', rate_limited: 'friendsRateLimited',
        player_unavailable: 'friendsPlayerUnavailable', report_reason: 'friendsReportReason',
          nickname_blocked: 'friendsNicknameBlocked',
          ...challengeErrors,
        invalid_filters: 'rankingLoadError',
      };
      if (error || data?.error) {
        throw new LocalisedError(error?.code === 'PGRST202' ? 'friendsUnavailable' : labels[data?.error] || 'genericError');
      }
      return data;
    }
    async function validateNickname(nickname) {
      if (root.TennisSlicePopFriendsConfig?.FRIENDS_ENABLED) {
        await friendsV2({ operation: 'validate_nickname', payload: { nickname } });
      }
    }
    return Object.freeze({
      authAvailable: true,
      rankingAvailable: config.rankingEnabled === true,
      rankedPlayAvailable: config.rankingEnabled === true,
      startMatch: input => ranking('start', input),
      async startDuel(input) {
        const data = await ranking('start_duel', input);
        if (data?.error) throw new LocalisedError(challengeErrors[data.error] || 'duelUnavailable');
        return data;
      },
      async submitMatch(input) {
        const data = await ranking('submit', input);
        if (data?.error === 'rate_limited') throw new LocalisedError('friendsRateLimited');
        return data;
      },
      getLeaderboard: input => ranking('leaderboard', input),
      getDailyChallenge: () => root.TennisSlicePopRanking.practiceChallenge(),
      get state() { return { recovery, returned: Boolean(callback), error: initializationError?.message || '' }; },
      async getPlayer() {
        await ready;
        const { data, error } = await client.auth.getSession();
        if (error) throw authError(error);
        if (!data.session) { rememberRecovery(false); return null; }
        if (root.navigator.onLine === false) return player(data.session.user);
        const result = await client.auth.getUser();
        if (result.error) {
          if (['user_not_found', 'session_not_found', 'invalid_jwt', 'refresh_token_not_found'].includes(result.error.code) || result.error.name === 'AuthSessionMissingError') {
            try { await client.auth.signOut({ scope: 'local' }); } catch (_) {}
            rememberRecovery(false);
            return null;
          }
          throw authError(result.error);
        }
        return player(result.data.user);
      },
      signInGoogle: () => request('signInWithOAuth', { provider: 'google', options: { redirectTo: redirect() } }),
      signInEmail: ({ email, password }) => request('signInWithPassword', { email, password }),
      async signUp({ email, password }) {
        const data = await request('signUp', {
          email, password: validPassword(password), options: { emailRedirectTo: redirect() },
        });
        return { signedIn: Boolean(data.session) };
      },
      async resetPassword({ email }) {
        await ready;
        try {
          const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirect() });
          if (error) throw error;
        } catch (error) { throw authError(error); }
      },
      async updatePassword({ password }) {
        await request('updateUser', { password: validPassword(password) });
        rememberRecovery(false);
        notify('PASSWORD_UPDATED');
      },
      async saveNickname({ nickname }) {
        const normalized = root.TennisSlicePopRanking.normalizeNickname(nickname);
        // The database trigger independently enforces this, including concurrent/direct API writes.
        const existing = player((await request('getUser')).user);
        if (!existing) throw new LocalisedError('nicknameNeedsLogin');
        if (existing.nickname) throw new LocalisedError('fixedNickname');
        await validateNickname(normalized);
        const data = await request('updateUser', { data: { nickname: normalized } });
        return player(data.user);
      },
      async saveProfile({ nickname, nationality, gender }) {
        if (!root.TennisSlicePopProfile.valid(nationality, gender)) throw new LocalisedError('profileRequired');
        const existing = player((await request('getUser')).user);
        if (!existing) throw new LocalisedError('nicknameNeedsLogin');
        if ((existing.nationality && nationality !== existing.nationality) ||
            (existing.gender && gender !== existing.gender)) throw new LocalisedError('profileFixed');
        if (existing.nickname && existing.nationality && existing.gender) return existing;
        const name = existing.nickname || root.TennisSlicePopRanking.normalizeNickname(nickname);
        if (!existing.nickname) await validateNickname(name);
        const data = await request('updateUser', { data: { nickname: name, nationality, gender } });
        return player(data.user);
      },
      async matchChallenge(input) {
        await ready;
        const { data, error } = await client.rpc('tennis_slice_pop_match_challenge', input);
        if (error) throw new LocalisedError('matchInviteUnavailable');
        return data;
      },
      async friends(input) {
        await ready;
        const { data, error } = await client.rpc('tennis_slice_pop_friends', { payload: input });
        if (!error) return data;
        const labels = {
          TSP_FRIENDS_PROFILE: 'friendsProfile',
          TSP_INVITE_INVALID: 'friendsInviteInvalid',
          TSP_INVITE_SELF: 'friendsInviteSelf',
          TSP_FRIENDS_LOGIN: 'friendsLogin',
        };
        throw new LocalisedError(error.code === 'PGRST202' ? 'friendsUnavailable' : labels[error.message] || 'genericError');
      },
      friendsV2,
      async signOut() {
        await ready;
        // The official SDK clears this device before trying to revoke its refresh token.
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error && error.name !== 'AuthRetryableFetchError') throw authError(error);
        rememberRecovery(false);
      },
      async deleteAccount({ confirmation }) {
        if (confirmation !== 'APAGAR') throw new LocalisedError('deleteRequired');
        await ready;
        let result;
        try { result = await client.rpc('tennis_slice_pop_delete_account', { confirmation }); }
        catch (_) { throw new LocalisedError('deleteConnection'); }
        if (result.error || result.data !== true) {
          if (result.error?.code === 'PGRST202') throw new LocalisedError('deleteUnavailable');
          throw new LocalisedError('deleteFailed');
        }
        // Account deletion is already committed. A failed revocation must not report it as failed.
        try { await client.auth.signOut({ scope: 'local' }); } catch (_) {}
        rememberRecovery(false);
      },
    });
  }
  root.TennisSlicePopAuth = Object.freeze({ createAdapter, authError });
})(globalThis);
