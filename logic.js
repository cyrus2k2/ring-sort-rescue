// Ring Sort Rescue — deterministic logic. Single-player, runs in the browser AND in openmotion_game_simulate.
// Contract: six exports + referenceRoute + summarize; state.players[selfId]; phase in playing|win|loss.
export const meta = { minPlayers: 1, maxPlayers: 1, tickRate: 30, serverTick: true };

export const config = {
  W: 9, H: 16,               // portrait world (9:16)
  capacity: 4,               // rings per pole
  levelTicks: 2400,          // 80 s per level at 30 ticks/s; idle times out and loses
  colors: ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#9b5de5'],
  // Each level: poles as arrays bottom -> top of color indices. Every color appears exactly `capacity` times.
  levels: [
    { name: 'Warm-up', poles: [[0, 1, 2, 0], [1, 2, 0, 1], [2, 0, 1, 2], []] },
    { name: 'Crosswind', poles: [[0, 1, 2, 3], [1, 2, 3, 0], [2, 3, 0, 1], [3, 0, 1, 2], []] },
    { name: 'Full House', poles: [[0, 1, 2, 3], [4, 0, 1, 2], [3, 4, 0, 1], [2, 3, 4, 0], [1, 2, 3, 4], [], []] },
  ],
  // BFS-verified solution for each shipped level as [from, to] pairs. The pilot follows these
  // so referenceRoute stays O(1) per tick (the simulation VM has a strict per-call time budget).
  solutions: [
    [[0, 3], [2, 0], [1, 2], [1, 3], [0, 1], [0, 1], [2, 0], [2, 0], [2, 3], [1, 2], [1, 2], [1, 2], [0, 1], [0, 1], [0, 1], [0, 3]],
    [[0, 4], [3, 0], [2, 3], [1, 2], [1, 4], [0, 1], [0, 1], [3, 0], [3, 0], [2, 3], [2, 3], [2, 4], [1, 2], [1, 2], [1, 2], [0, 1], [0, 1], [0, 1], [3, 0], [3, 0], [3, 0], [3, 4]],
    [[0, 5], [0, 6], [1, 6], [0, 1], [3, 0], [4, 3], [4, 5], [4, 6], [1, 4], [1, 4], [1, 0], [2, 4], [2, 0], [2, 1], [2, 5], [3, 1], [3, 1], [3, 5], [3, 6]],
  ],
};

const clonePoles = poles => poles.map(p => [...p]);
export const topOf = pole => pole[pole.length - 1];
export function isLegalMove(poles, from, to) {
  if (from === to) return false;
  const src = poles[from], dst = poles[to];
  if (!src || !dst || src.length === 0) return false;
  if (dst.length >= config.capacity) return false;
  return dst.length === 0 || topOf(dst) === topOf(src);
}
export function isSolved(poles) {
  return poles.every(p => p.length === 0 || (p.length === config.capacity && p.every(c => c === p[0])));
}
function encode(poles) { return poles.map(p => p.join(',')).join('|'); }

// Breadth-first solver. Returns a move list [{from,to}] or null when unsolvable within the visited cap.
export function solve(poles, cap = 400000) {
  const start = clonePoles(poles);
  if (isSolved(start)) return [];
  const seen = new Set([encode(start)]);
  const queue = [{ poles: start, path: [] }];
  while (queue.length) {
    const { poles: cur, path } = queue.shift();
    for (let from = 0; from < cur.length; from++) {
      for (let to = 0; to < cur.length; to++) {
        if (!isLegalMove(cur, from, to)) continue;
        // Prune: moving a uniform full-length run onto an empty pole changes nothing useful.
        if (cur[to].length === 0 && cur[from].every(c => c === cur[from][0])) continue;
        const next = clonePoles(cur);
        next[to].push(next[from].pop());
        const key = encode(next);
        if (seen.has(key)) continue;
        const npath = [...path, { from, to }];
        if (isSolved(next)) return npath;
        seen.add(key);
        if (seen.size > cap) return null;
        queue.push({ poles: next, path: npath });
      }
    }
  }
  return null;
}

function newPlayer(id) { return { id, x: config.W / 2, z: config.H - 1, connected: true }; }

export function setup(ctx, players) {
  const id = players[0] ?? 'player-1';
  return {
    selfId: id, players: { [id]: newPlayer(id) }, events: [], phase: 'playing', result: null,
    score: 0, best: 0, moves: 0, level: 0, poles: clonePoles(config.levels[0].poles),
    selected: -1, history: [], plan: null, planFor: '', lastMove: null,
    tick: ctx.tick, startTick: ctx.tick, levelStartTick: ctx.tick, serial: 0, seed: 12345,
  };
}

export function validateAction(state, playerId, action, ctx) {
  if (!action || typeof action !== 'object') return false;
  if (action.type === 'restart') return true;
  if (state.result) return false;
  if (!state.players[playerId]) return false;
  if (action.type === 'wait') return true;
  if (action.type === 'undo') return state.history.length > 0;
  if (action.type === 'select') return Number.isInteger(action.pole) && action.pole >= 0 && action.pole < state.poles.length;
  if (action.type === 'move') return Number.isInteger(action.from) && Number.isInteger(action.to) && isLegalMove(state.poles, action.from, action.to);
  return false;
}

function event(state, kind, x, z, extra = {}) { state.events.push({ id: ++state.serial, kind, x, z, tick: state.tick, ...extra }); if (state.events.length > 40) state.events.shift(); }
function completedPoles(poles) { return poles.filter(p => p.length === config.capacity && p.every(c => c === p[0])).length; }

function doMove(state, from, to, ctx) {
  state.history.push({ poles: clonePoles(state.poles), moves: state.moves });
  if (state.history.length > 300) state.history.shift();
  const before = completedPoles(state.poles);
  state.poles[to].push(state.poles[from].pop());
  state.moves++;
  state.selected = -1;
  state.plan = null; state.planFor = '';
  state.lastMove = { from, to };
  event(state, 'move', to, 8, { from, to });
  const after = completedPoles(state.poles);
  if (after > before) { state.score += 25; event(state, 'complete', to, 8, { pole: to }); }
  if (isSolved(state.poles)) {
    if (state.level >= config.levels.length - 1) {
      state.score += 100; state.result = 'win'; state.phase = 'win'; event(state, 'win', 4.5, 8);
    } else {
      state.level++;
      state.poles = clonePoles(config.levels[state.level].poles);
      state.history = []; state.levelStartTick = ctx.tick;
      event(state, 'level', 4.5, 8, { level: state.level });
    }
  }
}

export function applyAction(state, playerId, action, ctx) {
  if (playerId === null && action.type === 'membership') { const p = state.players[action.player]; if (p) p.connected = action.connected; return state; }
  if (playerId !== null) {
    if (!validateAction(state, playerId, action, ctx)) return state;
    if (action.type === 'restart') {
      const s = setup(ctx, [playerId]);
      s.level = state.level; s.poles = clonePoles(config.levels[state.level].poles);
      s.best = Math.max(state.best, state.score); s.score = state.score; s.moves = state.moves;
      s.levelStartTick = ctx.tick; s.startTick = state.startTick;
      return s;
    }
    if (state.result) return state;
    if (action.type === 'move') doMove(state, action.from, action.to, ctx);
    else if (action.type === 'select') {
      if (state.selected === -1) {
        if (state.poles[action.pole].length) { state.selected = action.pole; event(state, 'select', action.pole, 8); }
      } else if (state.selected === action.pole) state.selected = -1;
      else if (isLegalMove(state.poles, state.selected, action.pole)) doMove(state, state.selected, action.pole, ctx);
      else if (state.poles[action.pole].length) { state.selected = action.pole; event(state, 'select', action.pole, 8); }
      else state.selected = -1;
    } else if (action.type === 'undo') {
      const prev = state.history.pop();
      if (prev) { state.poles = prev.poles; state.moves = prev.moves; state.selected = -1; state.plan = null; state.planFor = ''; event(state, 'undo', 4.5, 8); }
    }
    return state;
  }
  if (action.type !== 'tick' || state.result) return state;
  state.tick = ctx.tick;
  if (ctx.tick - state.levelStartTick >= config.levelTicks) {
    state.result = 'loss'; state.phase = 'loss'; event(state, 'timeout', 4.5, 8);
  }
  return state;
}

export function isGameOver(state, ctx) { return { over: !!state.result, winners: state.result === 'win' ? [state.selfId] : [] }; }
export function viewFor(state, playerId, ctx) { return { ...state, rules: config, tickRate: meta.tickRate }; }

// Competent-player policy: follows the BFS-verified scripted solution for the current level
// (O(1) per call, safe for the simulation VM time budget); falls back to live BFS if the
// board has diverged from the script (e.g. after undo in free play).
export function pilot(state) {
  if (state.result) return { type: 'wait' };
  const script = config.solutions[state.level];
  if (state.planLevel !== state.level || state.planStep == null) { state.planLevel = state.level; state.planStep = 0; }
  if (script && state.planStep < script.length) {
    const [from, to] = script[state.planStep];
    if (isLegalMove(state.poles, from, to)) { state.planStep++; return { type: 'move', from, to }; }
    state.planStep = script.length; // diverged; use the solver below
  }
  const key = state.level + ':' + encode(state.poles);
  if (!state.plan || state.planFor !== key) {
    state.plan = solve(state.poles);
    state.planFor = key;
  }
  if (state.plan && state.plan.length) {
    const m = state.plan[0];
    if (isLegalMove(state.poles, m.from, m.to)) return { type: 'move', from: m.from, to: m.to };
    state.plan = null; state.planFor = '';
    return { type: 'wait' };
  }
  // Fallback (should not happen on shipped levels): any legal move that does not instantly reverse the last one.
  for (let from = 0; from < state.poles.length; from++) for (let to = 0; to < state.poles.length; to++) {
    if (!isLegalMove(state.poles, from, to)) continue;
    if (state.lastMove && state.lastMove.from === to && state.lastMove.to === from) continue;
    return { type: 'move', from, to };
  }
  return { type: 'wait' };
}

export function referenceRoute(playerIndex) {
  const ctx = { tick: 0, now: 0 }; let s = setup(ctx, ['player-1']); const route = [];
  for (let tick = 1; tick <= 9000 && !s.result; tick++) {
    ctx.tick = tick; const a = pilot(s);
    if (a.type === 'move') route.push({ fromTick: tick, toTick: tick, action: a });
    else { const last = route.at(-1); if (last && last.action.type === 'wait' && last.toTick === tick - 1) last.toTick = tick; else route.push({ fromTick: tick, toTick: tick, action: { type: 'wait' } }); }
    s = applyAction(s, s.selfId, a, ctx); s = applyAction(s, null, { type: 'tick' }, ctx);
  }
  return route.slice(0, 1000);
}

export function summarize(state) {
  return { phase: state.result ?? state.phase, score: state.score, moves: state.moves, level: state.level, tick: state.tick, objects: state.poles.reduce((n, p) => n + p.length, 0) };
}
