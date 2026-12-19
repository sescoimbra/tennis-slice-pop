(function (root) {
  'use strict';
  const { lisbonDay } = root.TennisSlicePopRanking;
  const prefix = 'slice-pop-progress-v1:';
  const dayMs = 86_400_000;
  const memory = new Map();
  const tips = ['tipAce', 'tipRally', 'tipOut', 'tipMatchPoint'];
  const boostMinutes = 60;
  const boostCost = 100;
  const extraSeconds = 10;
  const moreReactionTime = 20;
  const higherBallFrequency = 15;
  const boosts = Object.freeze({
    time: Object.freeze({ key: 'boostTime', amount: extraSeconds, extraSeconds }),
    reaction: Object.freeze({ key: 'boostReaction', amount: moreReactionTime, lifetimeFactor: 1 + moreReactionTime / 100 }),
    balls: Object.freeze({ key: 'boostBalls', amount: higherBallFrequency, spawnFactor: 1 / (1 + higherBallFrequency / 100) }),
  });
  const periodNames = ['day', 'week', 'month'];
  const dailyMatchPointHits = 5;
  const monthlyRallyTarget = 10;
  const definitions = {
    day: [
      { key: 'objectiveMatches', target: 1, points: 20, measure: () => 1 },
      { key: 'objectiveAces', target: 3, points: 30, measure: run => run.gold_hits },
      { key: 'objectiveRally', target: day => [6, 8, 10][day % 3], points: 30, best: true, measure: run => run.max_rally },
      { key: 'objectiveOuts', target: day => [2, 3][day % 2], points: 25, measure: run => run.outs_ignored },
      // Reuse the saved keys of the retired objectives so existing credit is kept.
      { key: 'objectiveDaily', label: 'objectiveMatchPointRound', criterion: dailyMatchPointHits,
        target: 1, points: 35, measure: run => Number(run.match_point_hits >= dailyMatchPointHits) },
    ],
    week: [
      { key: 'objectiveMatches', target: 8, points: 40, measure: () => 1 },
      { key: 'objectiveAces', target: 25, points: 45, measure: run => run.gold_hits },
      { key: 'objectiveSurfaces', target: 3, points: 50, distinct: true, measure: run => run.surface },
      { key: 'objectiveRally', target: 18, points: 55, best: true, measure: run => run.max_rally },
      { key: 'objectiveMatchPoint', target: 35, points: 65, measure: run => run.match_point_hits },
    ],
    month: [
      { key: 'objectiveMatches', target: 30, points: 80, measure: () => 1 },
      { key: 'objectiveAces', target: 100, points: 90, measure: run => run.gold_hits },
      { key: 'objectiveDays', target: 12, points: 100, distinct: true, measure: run => run.day },
      { key: 'objectiveRally', target: 30, points: 110, best: true, measure: run => run.max_rally },
      { key: 'objectiveDailyDays', label: 'objectiveRallyDays', criterion: monthlyRallyTarget,
        target: 8, points: 120, distinct: true, measure: run => run.max_rally >= monthlyRallyTarget ? run.day : null },
    ],
  };

  function read(key) {
    if (memory.has(key)) return memory.get(key);
    try { return root.localStorage.getItem(prefix + key); }
    catch (_) { return memory.get(key); }
  }
  function write(key, value) {
    try {
      root.localStorage.setItem(prefix + key, String(value));
      memory.delete(key);
    } catch (_) { memory.set(key, String(value)); }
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
  const objectivesKey = owner => recordKey(owner, 'objectives');
  function readObjectives(owner) {
    if (owner) {
      try {
        const saved = JSON.parse(read(objectivesKey(owner)) ?? 'null');
        if (saved && Number.isSafeInteger(saved.balance) && saved.balance >= 0 && saved.periods) return saved;
      } catch (_) { /* Start again if the local state cannot be read. */ }
    }
    return { balance: 0, periods: {}, boost: null };
  }
  function periodStart(period, day) {
    if (period === 'day') return day;
    if (period === 'month') return day.slice(0, 7);
    const weekday = new Date(day).getUTCDay();
    return calendarDay(day, -((weekday + 6) % 7));
  }
  function periodObjectives(period, day, values = {}) {
    return definitions[period].map(objective => {
      const { key, label = key, criterion, points, distinct } = objective;
      const target = typeof objective.target === 'function' ? objective.target(Date.parse(day) / dayMs) : objective.target;
      const value = values[key];
      const progress = distinct ? (Array.isArray(value) ? value.length : 0) : (Number(value) || 0);
      return { key, label, criterion, points, target, progress: Math.min(target, progress) };
    });
  }
  function activeBoost(data, now) {
    const boost = data.boost;
    return boost && Object.hasOwn(boosts, boost.id) && boost.expiresAt > now ? boost : null;
  }
  function objectives(owner, period = 'day', date = new Date()) {
    const day = lisbonDay(date);
    const data = readObjectives(owner);
    const id = periodStart(period, day);
    return {
      balance: data.balance,
      boost: activeBoost(data, date.getTime()),
      entries: periodObjectives(period, day, data.periods[period]?.[id]),
    };
  }
  function withObjectives(owner, action) {
    const key = prefix + objectivesKey(owner);
    const locks = root.navigator?.locks;
    return locks ? locks.request(key, action) : action();
  }
  function recordObjectives(run, owner) {
    if (!owner || run.abandoned || run.boosted || run.missionEligible === false ||
        !(run.hits > 0) || !Number.isFinite(Date.parse(run.day))) return 0;
    return withObjectives(owner, () => {
      const data = readObjectives(owner);
      let earned = 0;
      for (const period of periodNames) {
        const id = periodStart(period, run.day);
        const saved = data.periods[period] ??= {};
        const values = saved[id] ??= {};
        // Keep the latest two windows so a match finishing across a boundary can still count.
        const old = Object.keys(saved).sort().slice(0, -2);
        if (old.includes(id)) { delete saved[id]; continue; }
        const entries = periodObjectives(period, run.day, values);
        for (const [index, { key, progress, target, points }] of entries.entries()) {
          if (progress === target) continue;
          const objective = definitions[period][index];
          const increment = objective.measure(run);
          if (objective.distinct) {
            if (increment) values[key] = [...new Set([...(values[key] ?? []), increment])];
            if (values[key]?.length === target) earned += points;
          } else {
            const amount = Math.max(0, Number(increment) || 0);
            values[key] = Math.min(target, objective.best ? Math.max(progress, amount) : progress + amount);
            if (values[key] === target) earned += points;
          }
        }
        for (const expired of old) delete saved[expired];
      }
      data.balance += earned;
      write(objectivesKey(owner), JSON.stringify(data));
      return earned;
    });
  }
  function startBoost(owner, id, start, now = () => Date.now()) {
    if (!owner || !Object.hasOwn(boosts, id)) return false;
    return withObjectives(owner, () => {
      const time = now();
      const data = readObjectives(owner);
      const active = activeBoost(data, time);
      if (active) return active.id === id && start(active);
      if (data.balance < boostCost) return false;
      const boost = { id, expiresAt: time + boostMinutes * 60_000 };
      if (!start(boost)) return false;
      data.balance -= boostCost;
      data.boost = boost;
      write(objectivesKey(owner), JSON.stringify(data));
      return true;
    });
  }
  function clearObjectives(owner) {
    return withObjectives(owner, () => {
      const key = objectivesKey(owner);
      memory.delete(key);
      try { root.localStorage.removeItem(prefix + key); } catch (_) {}
    });
  }
  function status(day = lisbonDay(), owner = null) {
    let cursor = read('played:' + day) ? day : calendarDay(day, -1);
    let streak = 0;
    while (read('played:' + cursor)) {
      streak++;
      cursor = calendarDay(cursor, -1);
    }
    return {
      day, streak,
      personalBest: personalBest(owner),
      dailyBest: readRecord(owner, 'daily-best:' + day),
      monthlyBest: readRecord(owner, 'monthly-best:' + day.slice(0, 7)),
    };
  }

  function resultFeedback(run, levels) {
    if (run.abandoned) return null;
    const recordEligible = !run.boosted && run.recordEligible !== false;
    if (recordEligible && run.previousBest !== null && run.previousBest !== undefined) {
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
    if (recordEligible && run.previousBestRally >= 6 && run.max_rally < run.previousBestRally &&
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
    if (run.streakEligible !== false) write('played:' + run.day, true);
    if (owner && !run.boosted && run.recordEligible !== false) {
      const previousBest = personalBest(owner);
      if (previousBest === null || run.score > previousBest) write(recordKey(owner, 'personal-best'), run.score);
      const dailyKey = 'daily-best:' + run.day;
      const previousDaily = readRecord(owner, dailyKey);
      if (previousDaily === null || run.score > previousDaily) write(recordKey(owner, dailyKey), run.score);
      const monthlyKey = 'monthly-best:' + run.day.slice(0, 7);
      const previousMonthly = readRecord(owner, monthlyKey);
      if (previousMonthly === null || run.score > previousMonthly) write(recordKey(owner, monthlyKey), run.score);
      if (run.max_rally > previousBestRally) write(recordKey(owner, 'best-rally'), run.max_rally);
    }
    return { feedback, ...status(run.day, owner) };
  }

  root.TennisSlicePopProgress = Object.freeze({
    complete, personalBest, resultFeedback, status, objectives, recordObjectives, startBoost, clearObjectives,
    boosts, boostCost, boostMinutes,
  });
})(globalThis);
