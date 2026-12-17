(function (root) {
  'use strict';
  const { t } = root.TennisSlicePopI18n;
  const config = root.TennisSlicePopFriendsConfig;
  const storageKey = 'slice-pop:friends:pending-challenge';
  const el = id => document.getElementById(id);
  const isId = value => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || '');

  function create(request, play, errorText) {
    let owner = null;
    let pending = null;
    let peer = null;
    let activeTab = 'friends';
    let operation = false;
    let revision = 0;
    let composeRevision = 0;
    let inboxRequest;
    let incomingRequest;
    let hasPending = false;

    function remember(value) {
      pending = value;
      try {
        if (value) root.localStorage.setItem(storageKey, JSON.stringify(value));
        else root.localStorage.removeItem(storageKey);
      } catch (_) {}
    }

    function incoming() {
      if (!pending || !isId(pending.id) || !Number.isFinite(pending.timestamp) ||
          Date.now() - pending.timestamp >= config.pendingInviteMs) {
        if (pending) remember(null);
        return null;
      }
      return pending.id;
    }

    const url = new URL(root.location.href);
    if (isId(url.searchParams.get('challenge'))) {
      remember({ id: url.searchParams.get('challenge'), timestamp: Date.now() });
      url.searchParams.delete('challenge');
      try { root.history.replaceState(root.history.state, '', url.href); } catch (_) {}
    } else {
      try { pending = JSON.parse(root.localStorage.getItem(storageKey)); } catch (_) {}
    }

    const status = text => {
      el(el('incomingDuelDialog').open ? 'incomingDuelStatus' : 'friendsStatus').textContent = text;
    };
    const available = () => Boolean(owner) && navigator.onLine !== false;
    const inView = () => el('friendsDialog').open && activeTab === 'challenges';
    const scoreText = points => new Intl.NumberFormat(root.TennisSlicePopI18n.language).format(points);
    const surfaceName = surface => t(surface);
    const stateLabel = {
      pending: 'duelPending', started: 'duelUsed', completed: 'duelCompleted',
      cancelled: 'duelClosed', expired: 'duelClosed',
    };

    async function run(control, action) {
      if (!available() || operation) return;
      operation = true;
      control.disabled = true;
      status('');
      const current = revision;
      try { await action(current); }
      catch (error) { if (revision === current) status(errorText(error)); }
      finally { operation = false; control.disabled = false; }
    }

    function button(label, action) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'text-button friends-touch';
      control.textContent = t(label);
      control.addEventListener('click', () => run(control, action));
      return control;
    }

    function displayLink(id) {
      const link = new URL(root.location.href);
      link.search = '';
      link.hash = '';
      link.searchParams.set('challenge', id);
      el('duelLink').value = link.href;
      el('duelLinkBox').classList.remove('hidden');
    }

    function description(entry) {
      const hours = Math.max(0, Math.ceil((Date.parse(entry.expires_at) - Date.now()) / 3600000));
      const remaining = new Intl.RelativeTimeFormat(root.TennisSlicePopI18n.language, { numeric: 'always' });
      return t('duelTargetDetails', {
        surface: surfaceName(entry.surface), points: scoreText(entry.target_points),
        remaining: remaining.format(hours, 'hour'),
      });
    }

    function row(entry, received, incomingLink = false) {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = received
        ? t('duelFrom', { name: entry.creator })
        : entry.recipient ? t('duelTo', { name: entry.recipient }) : t('duelShared');
      const details = document.createElement('p');
      details.textContent = description(entry);
      item.append(title, details);

      if (received) {
        if (entry.state === 'pending') {
          const playButton = button(incomingLink ? 'duelPlayNow' : 'duelPlay', async () => {
            if (await play(entry.id)) {
              if (incoming() === entry.id) remember(null);
              refresh();
            }
          });
          if (incomingLink) playButton.className = 'btn-copy friends-touch';
          item.append(playButton);
          if (incomingLink) item.append(button('duelPlayLater', () => {
            remember(null);
            root.dispatchEvent(new Event('slice-pop:duel-play-later'));
          }));
        } else {
          const result = document.createElement('p');
          result.textContent = entry.state === 'completed'
            ? t('duelResult', { name: entry.creator, points: scoreText(entry.points), outcome: outcome(entry.points, entry.target_points) })
            : t(stateLabel[entry.state] || 'duelUnavailable');
          item.append(result);
        }
      } else {
        if (entry.results?.length) {
          const scores = document.createElement('ul');
          for (const result of entry.results) {
            const score = document.createElement('li');
            score.textContent = t('duelResult', {
              name: result.nickname, points: scoreText(result.points), outcome: outcome(result.points, entry.target_points),
            });
            scores.append(score);
          }
          item.append(scores);
        }
        if (entry.state === 'started' || entry.state === 'expired' || entry.state === 'cancelled') {
          const label = document.createElement('p');
          label.textContent = t(stateLabel[entry.state]);
          item.append(label);
        }
        if (entry.state === 'pending' && !entry.recipient) {
          item.append(button('duelGetLink', () => displayLink(entry.id)));
        }
      }
      return item;
    }

    function outcome(points, target) {
      return t(points > target ? 'duelWon' : points < target ? 'duelLost' : 'duelTied');
    }

    function renderInbox(inbox) {
      hasPending = inbox.received.some(entry => entry.state === 'pending');
      el('friendsDuelIndicator').classList.toggle('hidden', !hasPending);
      el('friendsBtn').setAttribute('aria-label', t(hasPending ? 'duelIndicatorLabel' : 'friendsTitle'));
      if (!inView()) return;
      el('duelReceived').replaceChildren(...inbox.received.map(entry => row(entry, true)));
      el('duelSent').replaceChildren(...inbox.sent.map(entry => row(entry, false)));
      el('duelReceivedEmpty').classList.toggle('hidden', inbox.received.length > 0);
      el('duelSentEmpty').classList.toggle('hidden', inbox.sent.length > 0);
    }

    function refresh() {
      if (!available()) return Promise.resolve();
      if (inboxRequest) return inboxRequest;
      const current = revision;
      inboxRequest = (async () => {
        try {
          const inbox = await request('list_my_challenges');
          if (current === revision) renderInbox(inbox);
        } catch (error) {
          if (current === revision && inView()) status(errorText(error));
        } finally { if (current === revision) inboxRequest = null; }
      })();
      return inboxRequest;
    }

    async function preview() {
      const id = incoming();
      if (!id || incomingRequest) return;
      const current = revision;
      const dialog = el('incomingDuelDialog');
      const prompt = el('duelIncoming');
      const message = el('incomingDuelStatus');
      message.textContent = t(available() ? 'connecting' : 'modeNeedsConnection');
      el('incomingDuelRetry').classList.toggle('hidden', available());
      if (!available()) return;
      incomingRequest = true;
      try {
        const entry = await request('accept_challenge_link', { id });
        if (current !== revision || !dialog.open || incoming() !== id) return;
        message.textContent = '';
        prompt.replaceChildren(row(entry, true, true));
        refresh();
      } catch (error) {
        if (current === revision && dialog.open) {
          message.textContent = errorText(error);
          const invalid = ['duelUnavailable', 'duelClosed', 'friendsBlockedError'].includes(error.key);
          if (invalid) remember(null);
          el('incomingDuelRetry').classList.toggle('hidden', invalid);
        }
      } finally {
        incomingRequest = false;
      }
    }

    function renderTabs() {
      el('friendsTabs').classList.toggle('hidden', !available());
      for (const button of document.querySelectorAll('[data-friends-tab]')) {
        button.setAttribute('aria-pressed', String(button.dataset.friendsTab === activeTab));
      }
      el('friendsMainPanel').classList.toggle('hidden', activeTab !== 'friends');
      el('friendsInvitePanel').classList.toggle('hidden', activeTab !== 'invite');
      el('friendsDuelPanel').classList.toggle('hidden', activeTab !== 'challenges');
    }

    function open() {
      activeTab = 'challenges';
      renderTabs();
      refresh();
    }

    async function chooseSource(member) {
      open();
      const current = revision;
      const compose = ++composeRevision;
      el('duelComposer').classList.add('hidden');
      const { runs } = await request('challenge_sources');
      if (current !== revision || compose !== composeRevision || !inView()) return;
      if (!runs.length) { status(t('duelNoSource')); return; }
      peer = member;
      el('duelLinkBox').classList.add('hidden');
      el('duelComposeTitle').textContent = member ? t('duelTo', { name: member.nickname }) : t('duelShared');
      el('duelCreate').textContent = member ? t('duelSendTo', { name: member.nickname }) : t('duelCreateLink');
      el('duelRun').replaceChildren(...runs.map(run => {
        const option = document.createElement('option');
        option.value = run.run_id;
        option.textContent = t('friendsSurfaceScore', { surface: surfaceName(run.surface), n: scoreText(run.score) });
        return option;
      }));
      el('duelComposer').classList.remove('hidden');
      el('duelRun').focus();
    }

    for (const control of document.querySelectorAll('[data-friends-tab]')) {
      control.addEventListener('click', () => {
        if (control.dataset.friendsTab === 'challenges') open();
        else { activeTab = control.dataset.friendsTab; renderTabs(); }
      });
    }
    const bind = (id, action) => el(id).addEventListener('click', event => run(event.currentTarget, action));
    bind('duelShareNew', () => chooseSource(null));
    bind('duelCreate', async current => {
      const option = el('duelRun').selectedOptions?.[0] || [...el('duelRun').options].find(item => item.selected) || el('duelRun').options[0];
      if (!option) return;
      const recipient = peer;
      const { id } = await request('create_challenge', { run_id: option.value, recipient_id: recipient?.id ?? null });
      if (current !== revision || !inView()) return;
      el('duelComposer').classList.add('hidden');
      if (!recipient) displayLink(id);
      await refresh();
      if (current === revision) status(recipient ? t('duelSentTo', { name: recipient.nickname }) : t('duelCreated'));
    });
    bind('duelCopy', async () => {
      const field = el('duelLink');
      try { await navigator.clipboard.writeText(field.value); status(t('friendsCopied')); }
      catch (_) { field.focus(); field.select(); status(t('friendsCopyManual')); }
    });
    el('duelCancelCompose').addEventListener('click', () => {
      composeRevision++;
      el('duelComposer').classList.add('hidden');
    });
    el('duelReload').addEventListener('click', open);
    el('incomingDuelRetry').addEventListener('click', preview);

    return {
      chooseSource,
      refresh,
      open,
      get hasPending() { return hasPending; },
      hasIncoming: () => Boolean(incoming()),
      preview,
      setPlayer(id) {
        if (id === owner) return;
        owner = id;
        hasPending = false;
        revision++;
        inboxRequest = null;
        el('duelIncoming').replaceChildren();
        el('duelReceived').replaceChildren();
        el('duelSent').replaceChildren();
        el('duelLinkBox').classList.add('hidden');
        el('duelComposer').classList.add('hidden');
        el('friendsDuelIndicator').classList.add('hidden');
      },
      show() {
        renderTabs();
        if (inView()) open();
      },
      forget() { remember(null); },
    };
  }

  root.TennisSlicePopChallenges = Object.freeze({ create, isId });
})(globalThis);
