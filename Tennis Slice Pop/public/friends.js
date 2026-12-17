(function (root) {
  'use strict';
  const { t } = root.TennisSlicePopI18n;
  const config = root.TennisSlicePopFriendsConfig;
  const storageKey = 'slice-pop:friends:pending-invite';
  const el = id => document.getElementById(id);

  function create(request, errorText, duels) {
    let pending = null;
    let ownInvite = null;
    let ownLink = '';
    let inviteRequest;
    let generation = 0;
    let owner;
    let loading = false;
    let acting = false;

    function remember(value) {
      pending = value;
      try {
        if (value) root.localStorage.setItem(storageKey, JSON.stringify(value));
        else root.localStorage.removeItem(storageKey);
      } catch (_) { /* The current tab still has the invitation. */ }
    }
    function currentInvite() {
      if (!pending?.code || !Number.isFinite(pending.timestamp) || Date.now() - pending.timestamp >= config.pendingInviteMs) {
        if (pending) remember(null);
        return null;
      }
      return pending;
    }

    const url = new URL(root.location.href);
    if (url.searchParams.has('invite')) {
      const code = url.searchParams.get('invite').trim();
      remember(code ? { code, timestamp: Date.now(), via: 'invite_link' } : null);
      url.searchParams.delete('invite');
      try { root.history.replaceState(root.history.state, '', url.href); } catch (_) {}
    } else {
      try { pending = JSON.parse(root.localStorage.getItem(storageKey)); } catch (_) {}
      currentInvite();
    }

    const status = text => { el('friendsStatus').textContent = text; };
    const online = () => navigator.onLine !== false;
    const dialogOpen = () => el('friendsDialog').open;
    const errorIsInvite = error => ['friendsInviteInvalid', 'friendsInviteSelf', 'friendsBlockedError'].includes(error.key);
    const readableCode = code => {
      const middle = Math.floor(code.length / 2);
      return code.slice(0, middle) + '-' + code.slice(middle);
    };

    function button(label, operation) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'text-button friends-touch';
      control.textContent = t(label);
      control.addEventListener('click', () => run(control, operation));
      return control;
    }

    function row(member, blocked = false) {
      const item = document.createElement('li');
      const nickname = document.createElement('strong');
      const avatar = document.createElement('span');
      avatar.className = 'friends-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = Array.from(member.nickname || '?')[0].toLocaleUpperCase(root.TennisSlicePopI18n.language);
      nickname.append(avatar, document.createTextNode(member.nickname));
      const actions = document.createElement('div');
      actions.className = 'friends-actions';
      const change = action => async () => {
        await request(action, action === 'remove_friend' ? { friend_id: member.id } : { user_id: member.id });
        await load();
      };
      if (blocked) {
        actions.append(button('friendsUnblock', change('unblock_user')));
      } else {
        if (duels) {
          const challenge = button('duelCreate', () => duels.chooseSource(member));
          challenge.setAttribute('aria-label', t('duelSendTo', { name: member.nickname }));
          actions.append(challenge);
        }
        actions.append(button('friendsRemove', change('remove_friend')), button('friendsBlock', change('block_user')));
      }
      const report = document.createElement('details');
      const summary = document.createElement('summary');
      summary.className = 'friends-touch';
      summary.textContent = t('friendsReport');
      report.append(summary);
      for (const [reason, label] of [['offensive_nickname', 'friendsReportName'], ['spam', 'friendsReportSpam'], ['other', 'friendsReportOther']]) {
        report.append(button(label, async () => {
          await request('report_user', { user_id: member.id, reason });
          report.open = false;
          status(t('friendsReported'));
        }));
      }
      actions.append(report);
      item.append(nickname);
      if (!blocked) {
        const stats = document.createElement('p');
        const format = new Intl.NumberFormat(root.TennisSlicePopI18n.language);
        const summaries = [];
        if (typeof member.daily_score === 'number') summaries.push(t('friendsDailyScore', { n: format.format(member.daily_score) }));
        else if (member.played_today) summaries.push(t('friendsPlayedToday'));
        for (const surface of ['clay', 'grass', 'hard']) {
          const score = member.best_by_surface?.[surface];
          if (typeof score === 'number') summaries.push(t('friendsSurfaceScore', { surface: t(surface), n: format.format(score) }));
        }
        if (summaries.length) {
          stats.className = 'privacy-note';
          stats.textContent = summaries.join(' · ');
          item.append(stats);
        }
      }
      item.append(actions);
      return item;
    }

    function renderInvite() {
      el('friendsCodeBox').classList.toggle('hidden', !ownInvite);
      if (!ownInvite) return;
      const link = new URL(root.location.href);
      link.search = '';
      link.hash = '';
      link.searchParams.set('invite', ownInvite.code);
      ownLink = link.toString();
      el('friendsOwnCode').textContent = readableCode(ownInvite.code);
      el('friendsLinkV2').value = ownLink;
      el('friendsInviteUsage').textContent = t('friendsInviteUsage', {
        used: ownInvite.uses_count, max: ownInvite.max_uses,
        date: new Intl.DateTimeFormat(root.TennisSlicePopI18n.language, {
          dateStyle: 'medium', timeZone: 'Europe/Lisbon',
        }).format(new Date(ownInvite.expires_at)),
      });
    }

    function prepareInvite() {
      if (!owner || !online() || Date.parse(ownInvite?.expires_at) > Date.now()) return Promise.resolve();
      if (inviteRequest) return inviteRequest;
      const account = owner;
      inviteRequest = request('get_or_create_my_invite').then(invite => {
        if (owner !== account) return;
        ownInvite = invite;
        renderInvite();
      }).finally(() => { if (owner === account) inviteRequest = null; });
      return inviteRequest;
    }

    async function preview() {
      el('friendsInvitePrompt').classList.add('hidden');
      const previous = currentInvite();
      if (!previous) return;
      const token = generation;
      try {
        const result = await request('preview_invite', { code: previous.code });
        if (token !== generation || pending !== previous || !dialogOpen()) return;
        el('friendsInviteName').textContent = t('friendsInviteFrom', { name: result.nickname });
        el('friendsInvitePrompt').classList.remove('hidden');
        el('friendsAcceptBtn').focus();
      } catch (error) {
        if (token !== generation || pending !== previous) return;
        if (errorIsInvite(error)) remember(null);
        status(errorText(error));
      }
    }

    async function load() {
      if (!owner || !online() || !dialogOpen()) return;
      const token = ++generation;
      loading = true;
      el('friendsV2Controls').setAttribute('aria-busy', 'true');
      status(t('connecting'));
      try {
        const [list, blocks] = await Promise.all([request('list_friends'), request('list_blocked')]);
        if (token !== generation || !dialogOpen()) return;
        el('friendsListV2').replaceChildren(...list.friends.map(member => row(member)));
        el('friendsEmptyV2').classList.toggle('hidden', list.friends.length > 0);
        el('friendsBlockedList').replaceChildren(...blocks.blocked.map(member => row(member, true)));
        el('friendsBlocked').classList.toggle('hidden', !blocks.blocked.length);
        renderInvite();
        status('');
        await preview();
      } catch (error) {
        if (token === generation) status(errorText(error));
      } finally {
        if (token === generation) {
          loading = false;
          el('friendsV2Controls').setAttribute('aria-busy', 'false');
        }
      }
    }

    async function run(control, action, independent = false) {
      if (!owner || (loading && !independent) || acting || !online()) return;
      acting = true;
      control.disabled = true;
      const previous = owner;
      status('');
      try { await action(previous); }
      catch (error) { if (owner === previous) status(errorText(error)); }
      finally { acting = false; control.disabled = false; }
    }

    function bind(id, action, independent = false) {
      el(id).addEventListener('click', event => run(event.currentTarget, action, independent));
    }

    async function copyOrShare(share, account) {
      if (Date.parse(ownInvite?.expires_at) <= Date.now() || !ownLink) {
        await prepareInvite();
        if (owner !== account || !dialogOpen()) return;
      }
      if (!ownLink) return;
      if (share && typeof navigator.share === 'function') {
        try { await navigator.share({ text: t('friendsShareText', { link: ownLink }) }); return; }
        catch (error) { if (error.name === 'AbortError') return; }
      }
      try {
        await navigator.clipboard.writeText(ownLink);
        status(t('friendsCopied'));
      } catch (_) {
        const field = el('friendsLinkV2');
        field.classList.remove('hidden');
        field.focus();
        field.select();
        status(t('friendsCopyManual'));
      }
    }

    const inviteTab = document.querySelector('[data-friends-tab="invite"]');
    const loadInvite = () => prepareInvite().catch(error => { if (dialogOpen()) status(errorText(error)); });
    inviteTab.addEventListener('click', loadInvite);
    el('friendsCodeDetails').addEventListener('toggle', event => { if (event.currentTarget.open) loadInvite(); });
    bind('friendsNewCode', async previous => {
      if (inviteRequest) await inviteRequest;
      if (owner !== previous) return;
      const result = await request('regenerate_my_invite');
      if (owner !== previous) return;
      ownInvite = result;
      renderInvite();
    });
    bind('friendsCopyLinkV2', previous => copyOrShare(false, previous), true);
    bind('friendsShareV2', previous => copyOrShare(true, previous), true);
    bind('friendsPreviewCode', async () => {
      const code = el('friendsEnterCode').value.trim();
      if (!code) { status(t('friendsInviteInvalid')); return; }
      remember({ code, timestamp: Date.now(), via: 'invite_code' });
      await preview();
    });
    bind('friendsAcceptBtn', async previous => {
      const invite = currentInvite();
      if (!invite) { el('friendsInvitePrompt').classList.add('hidden'); return; }
      try { await request('redeem_invite', { code: invite.code, via: invite.via }); }
      catch (error) {
        if (errorIsInvite(error)) {
          remember(null);
          el('friendsInvitePrompt').classList.add('hidden');
        }
        throw error;
      }
      if (owner !== previous) return;
      remember(null);
      el('friendsEnterCode').value = '';
      await load();
      status(t('friendsAdded'));
    });
    el('friendsIgnoreBtn').addEventListener('click', () => {
      remember(null);
      el('friendsInvitePrompt').classList.add('hidden');
    });
    el('friendsRetryBtn').addEventListener('click', () => load());

    return {
      get hasInvite() { return Boolean(currentInvite()); },
      setPlayer(id) {
        if (id === owner) return;
        generation++;
        owner = id;
        ownInvite = null;
        ownLink = '';
        inviteRequest = null;
        loading = false;
        el('friendsCodeBox').classList.add('hidden');
        el('friendsCodeDetails').open = false;
        el('friendsLinkV2').classList.add('hidden');
        el('friendsInvitePrompt').classList.add('hidden');
        el('friendsListV2').replaceChildren();
        el('friendsBlockedList').replaceChildren();
      },
      show() {
        const canLoad = Boolean(owner) && online();
        el('friendsV2Controls').classList.toggle('hidden', !canLoad);
        el('friendsRetryBtn').classList.toggle('hidden', !owner);
        if (!canLoad) {
          generation++;
          el('friendsInvitePrompt').classList.add('hidden');
          return;
        }
        duels?.show();
        if (inviteTab.getAttribute('aria-pressed') === 'true') loadInvite();
        load();
      },
      forgetInvite() { remember(null); },
    };
  }

  root.TennisSlicePopFriends = Object.freeze({ create });
})(globalThis);
