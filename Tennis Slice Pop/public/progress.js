(function (root) {
  'use strict';
  const { lisbonDay } = root.TennisSlicePopRanking;
  const prefix = 'slice-pop-progress-v1:';
  const dayMs = 86_400_000;
  const memory = new Map();
  const missions = [
    { key: 'missionRallyFour', achieved: run => run.max_rally >= 10 },
    { key: 'missionAces', achieved: run => run.gold_hits >= 3 },
    { key: 'missionGrass', surface: 'grass', achieved: run => run.surface === 'grass' },
    { key: 'missionOut', achieved: run => run.outs_ignored >= 2 },
    { key: 'missionDaily', mode: 'daily', achieved: run => run.mode === 'daily' },
    { key: 'missionRallyFive', achieved: run => run.max_rally >= 15 },
    { key: 'missionMatchPoint', achieved: run => run.match_point_hits >= 5 },
  ];
  const tips = ['tipAce', 'tipRally', 'tipOut', 'tipMatchPoint'];

  function read(key) {
    try { return root.localStorage.getItem(prefix + key) ?? memory.get(key); }
    catch (_) { return memory.get(key); }
  }
  function write(key, value) {
    memory.set(key, String(value));
    try { root.localStorage.setItem(prefix + key, String(value)); } catch (_) {}
  }
  function recordKey(owner, key) {
    return 'record:' + owner + ':' + key;
  }
  function readRecord(owner, key) {
    if (!owner) return null;
    const stored = read(recordKey(owner, key));
    const score = Number(stored);
    return stored != null && stored !== '' && Number.isSafeInteger(score) && score >= 0 ? score : null;
  }
  const personalBest = owner => readRecord(owner, 'personal-best');
  function calendarDay(day, offset = 0) {
    return new Date(Date.parse(day) + offset * dayMs).toISOString().slice(0, 10);
  }
  function missionFor(day) {
    const index = Math.floor(Date.parse(day) / dayMs);
    return missions[((index % missions.length) + missions.length) % missions.length];
  }
  function status(day = lisbonDay(), owner = null) {
    const mission = missionFor(day);
    let cursor = read('played:' + day) ? day : calendarDay(day, -1);
    let streak = 0;
    while (read('played:' + cursor)) {
      streak++;
      cursor = calendarDay(cursor, -1);
    }
    return {
      day, mission: mission.key, mode: mission.mode || 'free', surface: mission.surface,
      completed: Boolean(read('mission:' + day)), streak,
      personalBest: personalBest(owner),
      monthlyBest: readRecord(owner, 'monthly-best:' + day.slice(0, 7)),
    };
  }

  function resultFeedback(run, levels) {
    if (run.abandoned) return null;
    if (run.friendTarget !== null && run.friendTarget !== undefined) {
      const gap = run.friendTarget - run.score;
      if (gap < 0) return { key: 'nearFriendWon', n: -gap };
      if (gap === 0) return { key: 'nearFriendTied' };
      if (gap * 4 < run.friendTarget) return { key: 'nearFriendLost', n: gap };
    }
    if (run.previousBest !== null && run.previousBest !== undefined) {
      const gap = run.previousBest - run.score;
      if (gap < 0) return { key: 'nearRecordWon', n: -gap };
      if (gap > 0 && gap * 100 < run.previousBest * 15) return { key: 'nearRecordLost', n: gap };
    }
    const next = levels.findIndex(level => level.min > run.score);
    if (next > 0) {
      const gap = levels[next].min - run.score;
      if (gap * 5 < levels[next].min - levels[next - 1].min) {
        return { key: 'nearLevel', n: gap, level: levels[next].label };
      }
    }
    if (run.previousBestRally >= 6 && run.max_rally < run.previousBestRally &&
        run.max_rally * 5 >= run.previousBestRally * 4) {
      return { key: 'nearRally', rally: run.max_rally, best: run.previousBestRally };
    }
    return null;
  }

  function complete(run, levels, owner = null) {
    if (run.abandoned) return null;
    const previousBestRally = readRecord(owner, 'best-rally') ?? 0;
    let feedback = resultFeedback({ ...run, previousBestRally }, levels);
    if (!feedback) {
      const last = tips.indexOf(read('last-tip'));
      const key = tips[(last + 1) % tips.length];
      write('last-tip', key);
      feedback = { key };
    }
    const mission = missionFor(run.day);
    const missionJustCompleted = run.missionEligible !== false && !read('mission:' + run.day) && mission.achieved(run);
    if (missionJustCompleted) write('mission:' + run.day, true);
    if (run.streakEligible !== false) write('played:' + run.day, true);
    if (owner) {
      const previousBest = personalBest(owner);
      if (previousBest === null || run.score > previousBest) write(recordKey(owner, 'personal-best'), run.score);
      const monthlyKey = 'monthly-best:' + run.day.slice(0, 7);
      const previousMonthly = readRecord(owner, monthlyKey);
      if (previousMonthly === null || run.score > previousMonthly) write(recordKey(owner, monthlyKey), run.score);
      if (run.max_rally > previousBestRally) write(recordKey(owner, 'best-rally'), run.max_rally);
    }
    return { feedback, missionJustCompleted, ...status(run.day, owner) };
  }

  root.TennisSlicePopProgress = Object.freeze({ complete, personalBest, resultFeedback, status });
})(globalThis);
