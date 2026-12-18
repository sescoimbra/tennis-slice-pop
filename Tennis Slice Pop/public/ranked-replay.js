(function (root) {
  'use strict';
  const LEGACY_VERSION = 'slice-pop-replay-v1';
  const VERSION = 'slice-pop-replay-v2';
  const MAX_INPUTS = 4096;
  const MAX_DURATION = 300000;

  const spawnFactors = Object.freeze({ clay: 1.12, hard: 1, grass: 0.90 });
  const spawnInterval = (delay, surface) => Math.round(delay * (spawnFactors[surface] ?? 1));

  function create(seed, surface, version = VERSION) {
    let randomState = seed >>> 0;
    function random() {
      randomState = (randomState + 0x6D2B79F5) >>> 0;
      let n = Math.imul(randomState ^ (randomState >>> 15), randomState | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    }

    const cells = Array.from({ length: 9 }, () => ({ type: null, expires: Infinity, cooldown: 0 }));
    const stats = { score: 0, hits: 0, combo: 0, max_rally: 0, gold_hits: 0, bomb_hits: 0, outs_ignored: 0, match_point_hits: 0 };
    let now = 0;
    let deadline = 60000;
    let comboUntil = Infinity;
    let lastSpawn = -1;
    const frenzy = () => deadline - now <= 10000;
    const delay = (min, max) => min + Math.floor(random() * (max - min));
    const spawnDelay = () => spawnInterval(frenzy() ? delay(320, 620) : delay(620, 1250),
      version === VERSION ? surface : undefined);
    let nextSpawn = spawnDelay();

    function spawn() {
      const free = cells.map((cell, index) => !cell.type && cell.cooldown <= now && index !== lastSpawn ? index : -1)
        .filter(index => index !== -1);
      if (free.length) {
        lastSpawn = free[Math.floor(random() * free.length)];
        const cell = cells[lastSpawn];
        const chance = random();
        const isFrenzy = frenzy();
        const out = isFrenzy ? 0.20 : 0.13;
        const ace = isFrenzy ? 0.22 : 0.10;
        cell.type = chance < out ? 'bomb' : chance < out + ace ? 'gold' : 'mole';
        cell.expires = now + (isFrenzy ? delay(560, 880) : delay(820, 1450));
      }
      nextSpawn = now + spawnDelay();
    }

    function clearCombo() {
      stats.combo = 0;
      comboUntil = Infinity;
    }

    function advance(target) {
      while (true) {
        const eventTime = Math.min(nextSpawn, comboUntil, ...cells.map(cell => cell.expires));
        if (eventTime > target || eventTime >= deadline) break;
        now = eventTime;
        if (comboUntil === now) clearCombo();
        for (const cell of cells) {
          if (cell.expires !== now) continue;
          if (cell.type === 'bomb' && stats.combo > 0) {
            stats.outs_ignored++;
            comboUntil = now + 1600;
          }
          cell.type = null;
          cell.expires = Infinity;
        }
        if (nextSpawn === now) spawn();
      }
      now = Math.min(target, deadline);
      return now < deadline;
    }

    function tap(index, time) {
      if (!advance(time)) return false;
      const cell = cells[index];
      const type = cell.type;
      if (!type) {
        clearCombo();
        return true;
      }
      cell.type = null;
      cell.expires = Infinity;
      cell.cooldown = now + 350;
      if (type === 'bomb') {
        stats.bomb_hits++;
        stats.score = Math.max(0, stats.score - 30);
        clearCombo();
        return true;
      }
      stats.hits++;
      if (frenzy()) stats.match_point_hits++;
      stats.combo++;
      stats.max_rally = Math.max(stats.max_rally, stats.combo);
      comboUntil = time + 1600;
      const multiplier = 1 + [3, 6, 10, 15].filter(threshold => stats.combo >= threshold).length;
      stats.score += multiplier * (type === 'gold' ? 50 : 10);
      if (type === 'gold') {
        stats.gold_hits++;
        deadline = Math.min(MAX_DURATION, deadline + 2000);
      }
      return true;
    }

    return {
      cells, advance, tap,
      get deadline() { return deadline; },
      get comboStartedAt() { return comboUntil - 1600; },
      result: () => ({ ...stats, duration_ms: deadline }),
    };
  }

  function replay(seed, inputs, surface, version = VERSION) {
    if (version !== LEGACY_VERSION && (version !== VERSION || (surface !== undefined && !Object.hasOwn(spawnFactors, surface)))) return null;
    if (!Array.isArray(inputs) || inputs.length > MAX_INPUTS) return null;
    const match = create(seed, surface, version);
    let previous = 0;
    for (const input of inputs) {
      if (!Array.isArray(input) || input.length !== 2) return null;
      const [time, index] = input;
      if (!Number.isInteger(time) || time < previous || !Number.isInteger(index) || index < 0 || index >= 9 ||
          !match.tap(index, time)) return null;
      previous = time;
    }
    match.advance(match.deadline);
    return match.result();
  }

  root.TennisSlicePopRankedReplay = Object.freeze({ VERSION, LEGACY_VERSION, MAX_INPUTS, create, replay, spawnInterval });
})(globalThis);
