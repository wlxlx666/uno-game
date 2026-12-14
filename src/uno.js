'use strict';

const COLORS = ['red', 'yellow', 'green', 'blue'];
const ACTIONS = ['skip', 'reverse', 'draw2'];

function buildDeck() {
  const deck = [];
  let id = 1;
  const add = (color, value) => deck.push({ id: id++, color, value });
  for (const color of COLORS) {
    add(color, '0');
    for (let v = 1; v <= 9; v++) {
      add(color, String(v));
      add(color, String(v));
    }
    for (const value of ACTIONS) {
      add(color, value);
      add(color, value);
    }
  }
  for (let i = 0; i < 4; i++) {
    add('wild', 'wild');
    add('wild', 'wild4');
  }
  return deck;
}

function shuffle(cards, rnd = Math.random) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function fail(message) {
  throw new Error(message);
}

function createGame(players, rules = {}) {
  const state = {
    rules: { stack: true, jumpIn: true, sevenZero: true, ...rules },
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      hand: [],
      unoCalled: false,
      vulnerable: false,
    })),
    draw: [],
    discard: [],
    color: null,
    turn: 0,
    dir: 1,
    pendingDraw: 0,
    drawnThisTurn: false,
    winner: null,
  };

  state.draw = shuffle(buildDeck());
  for (const p of state.players) {
    for (let i = 0; i < 7; i++) p.hand.push(state.draw.pop());
  }

  // 开局第一张必须是数字牌
  let idx = state.draw.length - 1;
  while (idx >= 0 && !/^\d$/.test(state.draw[idx].value)) idx--;
  const [first] = state.draw.splice(idx, 1);
  state.discard.push(first);
  state.color = first.color;
  return state;
}

const topCard = (s) => s.discard[s.discard.length - 1];
const playerIndex = (s, id) => s.players.findIndex((p) => p.id === id);

function advance(s, steps) {
  const n = s.players.length;
  s.turn = (((s.turn + s.dir * steps) % n) + n) % n;
}

function enterTurn(s) {
  s.drawnThisTurn = false;
  const cur = s.players[s.turn];
  cur.unoCalled = false;
  cur.vulnerable = false;
}

function giveCards(s, idx, count) {
  const got = [];
  for (let i = 0; i < count; i++) {
    if (s.draw.length === 0) {
      if (s.discard.length <= 1) break;
      const keep = s.discard.pop();
      s.draw = shuffle(s.discard);
      s.discard = [keep];
    }
    const card = s.draw.pop();
    s.players[idx].hand.push(card);
    got.push(card);
  }
  return got;
}

const isStackable = (card) => card.value === 'draw2' || card.value === 'wild4';

function canPlay(s, card) {
  if (s.pendingDraw > 0) return s.rules.stack && isStackable(card);
  if (card.color === 'wild') return true;
  if (card.color === s.color) return true;
  return card.value === topCard(s).value;
}

function canJumpIn(s, card) {
  if (!s.rules.jumpIn || s.drawnThisTurn) return false;
  const top = topCard(s);
  if (card.color === 'wild' || top.color === 'wild') return false;
  return card.color === top.color && card.value === top.value;
}

function playCard(s, playerId, cardId, opts = {}) {
  if (s.winner) fail('本局已经结束');
  const idx = playerIndex(s, playerId);
  if (idx < 0) fail('你不在牌局中');
  const player = s.players[idx];
  const pos = player.hand.findIndex((c) => c.id === cardId);
  if (pos < 0) fail('你没有这张牌');
  const card = player.hand[pos];
  const needsTarget = card.value === '7' && s.rules.sevenZero && player.hand.length > 1;
  if (needsTarget) {
    const targetIdx = playerIndex(s, opts.targetId);
    if (targetIdx < 0 || targetIdx === idx) fail('请选择要交换手牌的玩家');
  }

  const jumped = idx !== s.turn;
  if (jumped) {
    if (!canJumpIn(s, card)) fail('现在不能抢出这张牌');
    s.turn = idx;
  } else if (!canPlay(s, card)) {
    fail(s.pendingDraw > 0 ? '只能叠 +2/+4，或者把罚牌摸掉' : '这张牌现在不能出');
  }

  if (card.color === 'wild') {
    if (!COLORS.includes(opts.color)) fail('请先选择颜色');
    s.color = opts.color;
  } else {
    s.color = card.color;
  }

  player.hand.splice(pos, 1);
  s.discard.push(card);
  s.drawnThisTurn = false;
  const announced = player.unoCalled;
  player.unoCalled = false;

  const n = s.players.length;
  const result = { card, jumped, player: player.name, skipped: null, drew: null, swapped: null };

  if (card.value === 'reverse') {
    if (n === 2) {
      result.skipped = s.players[(idx + s.dir + n) % n].name;
      advance(s, 2);
    } else {
      s.dir = -s.dir;
      advance(s, 1);
    }
  } else if (card.value === 'skip') {
    result.skipped = s.players[(idx + s.dir + n) % n].name;
    advance(s, 2);
  } else if (card.value === 'draw2' || card.value === 'wild4') {
    const amount = card.value === 'draw2' ? 2 : 4;
    if (s.rules.stack) {
      s.pendingDraw += amount;
      advance(s, 1);
    } else {
      const victimIdx = (idx + s.dir + n) % n;
      giveCards(s, victimIdx, amount);
      result.drew = { name: s.players[victimIdx].name, count: amount };
      advance(s, 2);
    }
  } else {
    advance(s, 1);
  }

  const stillHolding = player.hand.length > 0;
  if (s.rules.sevenZero && stillHolding) {
    if (card.value === '7') {
      const targetIdx = playerIndex(s, opts.targetId);
      const mine = player.hand;
      player.hand = s.players[targetIdx].hand;
      s.players[targetIdx].hand = mine;
      result.swapped = s.players[targetIdx].name;
    } else if (card.value === '0') {
      const hands = s.players.map((p) => p.hand);
      for (let i = 0; i < n; i++) {
        const from = (((i - s.dir) % n) + n) % n;
        s.players[i].hand = hands[from];
      }
      result.rotated = true;
    }
  }

  player.vulnerable = player.hand.length === 1 && !announced;

  if (player.hand.length === 0) {
    s.winner = player.id;
    s.pendingDraw = 0;
    return result;
  }

  enterTurn(s);
  return result;
}

function drawCards(s, playerId) {
  if (s.winner) fail('本局已经结束');
  const idx = playerIndex(s, playerId);
  if (idx !== s.turn) fail('还没轮到你');
  const player = s.players[idx];
  player.unoCalled = false;
  player.vulnerable = false;

  if (s.pendingDraw > 0) {
    const count = s.pendingDraw;
    s.pendingDraw = 0;
    const got = giveCards(s, idx, count);
    advance(s, 1);
    enterTurn(s);
    return { drew: got.length, penalty: true, playable: false };
  }

  if (s.drawnThisTurn) fail('这回合已经摸过牌了');
  const got = giveCards(s, idx, 1);
  if (got.length === 0) {
    advance(s, 1);
    enterTurn(s);
    return { drew: 0, penalty: false, playable: false };
  }
  if (canPlay(s, got[0])) {
    s.drawnThisTurn = true;
    return { drew: 1, penalty: false, playable: true };
  }
  advance(s, 1);
  enterTurn(s);
  return { drew: 1, penalty: false, playable: false };
}

function passTurn(s, playerId) {
  if (s.winner) fail('本局已经结束');
  if (playerIndex(s, playerId) !== s.turn) fail('还没轮到你');
  if (!s.drawnThisTurn) fail('现在不能不出');
  advance(s, 1);
  enterTurn(s);
}

function sayUno(s, playerId) {
  const player = s.players[playerIndex(s, playerId)];
  if (!player) fail('你不在牌局中');
  if (player.hand.length === 2) {
    if (player.unoCalled) fail('已经喊过 UNO 了');
    player.unoCalled = true;
    return { announced: true };
  }
  if (player.hand.length === 1 && player.vulnerable) {
    player.vulnerable = false;
    return { rescued: true };
  }
  fail('现在不用喊 UNO');
}

function catchUno(s, byId, targetId) {
  if (byId === targetId) fail('不能抓自己');
  const idx = playerIndex(s, targetId);
  const target = s.players[idx];
  if (!target || !target.vulnerable) fail('对方没有漏喊 UNO');
  giveCards(s, idx, 2);
  target.vulnerable = false;
  target.unoCalled = false;
  return { name: target.name };
}

function autoPlay(s, playerId) {
  if (s.winner || playerIndex(s, playerId) !== s.turn) return null;
  if (s.pendingDraw > 0) return drawCards(s, playerId);
  if (s.drawnThisTurn) {
    passTurn(s, playerId);
    return { passed: true };
  }
  const result = drawCards(s, playerId);
  if (s.drawnThisTurn) passTurn(s, playerId);
  return result;
}

function cardScore(card) {
  if (card.color === 'wild') return 50;
  if (ACTIONS.includes(card.value)) return 20;
  return Number(card.value);
}

function roundScores(s) {
  const winner = s.players.find((p) => p.id === s.winner);
  if (!winner) return null;
  let total = 0;
  const others = [];
  for (const p of s.players) {
    if (p.id === s.winner) continue;
    const points = p.hand.reduce((sum, c) => sum + cardScore(c), 0);
    total += points;
    others.push({ id: p.id, name: p.name, cards: p.hand.length, points });
  }
  return { winner: { id: winner.id, name: winner.name, points: total }, others };
}

function view(s, playerId) {
  return {
    turnId: s.players[s.turn].id,
    dir: s.dir,
    color: s.color,
    pendingDraw: s.pendingDraw,
    drawCount: s.draw.length,
    discardCount: s.discard.length,
    top: topCard(s),
    drawnThisTurn: s.drawnThisTurn,
    winner: s.winner,
    hand: (s.players.find((p) => p.id === playerId) || { hand: [] }).hand,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      count: p.hand.length,
      called: p.unoCalled,
      vulnerable: p.vulnerable,
    })),
  };
}

module.exports = {
  COLORS,
  buildDeck,
  shuffle,
  createGame,
  canPlay,
  canJumpIn,
  playCard,
  drawCards,
  passTurn,
  sayUno,
  catchUno,
  autoPlay,
  roundScores,
  view,
};
