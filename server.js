'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { WebSocketServer } = require('ws');
const uno = require('./src/uno');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const TURN_TIMEOUT = 15000;
const ROOM_IDLE_LIMIT = 10 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const COLOR_NAMES = { red: '红', yellow: '黄', green: '绿', blue: '蓝' };
const VALUE_NAMES = {
  skip: '跳过',
  reverse: '反转',
  draw2: '+2',
  wild: '万能',
  wild4: '+4',
};

function describeCard(card) {
  if (card.color === 'wild') return VALUE_NAMES[card.value];
  return COLOR_NAMES[card.color] + (VALUE_NAMES[card.value] || card.value);
}

const server = http.createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') console.error(err);
});
const rooms = new Map();

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  const n = String(name || '').trim().slice(0, 12);
  return n || '玩家';
}

function roomOf(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room) throw new Error('房间已不存在');
  return room;
}

function playerOf(room, ws) {
  const p = room.players.find((x) => x.id === ws.playerId);
  if (!p) throw new Error('你已不在这个房间');
  return p;
}

function snapshot(room, pid) {
  const me = room.players.find((p) => p.id === pid);
  const snap = {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    round: room.round,
    rules: room.rules,
    you: { id: pid, name: me ? me.name : '' },
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      score: p.score,
      wins: p.wins,
    })),
    chat: room.chat.slice(-40),
    results: room.results,
    lan: lanAddresses(),
  };
  if (room.game) snap.game = uno.view(room.game, pid);
  return snap;
}

function syncRoom(room) {
  room.lastActive = Date.now();
  for (const p of room.players) send(p.ws, { t: 'state', state: snapshot(room, p.id) });
}

function note(room, text) {
  room.chat.push({ id: ++room.seq, type: 'system', text, ts: Date.now() });
  if (room.chat.length > 80) room.chat.shift();
}

function armTurnTimer(room) {
  clearTimeout(room.timer);
  room.timer = null;
  if (room.phase !== 'playing' || !room.game || room.game.winner) return;
  const g = room.game;
  const cur = g.players[g.turn];
  const rp = room.players.find((p) => p.id === cur.id);
  if (rp && rp.connected) return;
  room.timer = setTimeout(() => {
    if (room.phase !== 'playing' || !room.game || room.game.winner) return;
    if (room.game.players[room.game.turn].id !== cur.id) return;
    try {
      uno.autoPlay(room.game, cur.id);
      note(room, `${cur.name} 掉线，已自动托管`);
    } catch {
      return;
    }
    afterAction(room);
  }, TURN_TIMEOUT);
}

function afterAction(room) {
  const g = room.game;
  if (g.winner) {
    const res = uno.roundScores(g);
    room.results = res;
    room.phase = 'finished';
    const wp = room.players.find((p) => p.id === res.winner.id);
    if (wp) {
      wp.score += res.winner.points;
      wp.wins += 1;
    }
    clearTimeout(room.timer);
    room.timer = null;
  }
  syncRoom(room);
  armTurnTimer(room);
}

function startRound(room) {
  if (room.players.length < 2) throw new Error('至少需要 2 名玩家');
  room.round += 1;
  room.phase = 'playing';
  room.results = null;
  room.game = uno.createGame(
    room.players.map((p) => ({ id: p.id, name: p.name })),
    room.rules
  );
  note(room, `第 ${room.round} 局开始`);
  syncRoom(room);
  armTurnTimer(room);
}

function enterRoom(ws, msg, create) {
  const pid = String(msg.pid || '');
  const secret = String(msg.secret || '');
  if (pid.length < 8 || secret.length < 8) throw new Error('身份信息无效');
  const name = cleanName(msg.name);
  if (ws.roomCode) leaveRoom(ws);

  let room;
  if (create) {
    room = {
      code: makeCode(),
      hostId: pid,
      phase: 'lobby',
      rules: { stack: true, jumpIn: true, sevenZero: true },
      players: [],
      game: null,
      results: null,
      chat: [],
      seq: 0,
      round: 0,
      timer: null,
      lastActive: Date.now(),
    };
    rooms.set(room.code, room);
  } else {
    room = rooms.get(String(msg.code || '').toUpperCase());
    if (!room) throw new Error('房间不存在，请确认房间码');
  }

  let p = room.players.find((x) => x.id === pid);
  const isNew = !p;
  if (p) {
    if (p.secret !== secret) throw new Error('身份校验失败');
    if (p.ws && p.ws !== ws && p.ws.readyState === 1) {
      try {
        p.ws.close(4001, 'replaced');
      } catch {}
    }
    p.ws = ws;
    p.connected = true;
    if (String(msg.name || '').trim()) p.name = name;
  } else {
    if (room.phase === 'playing') throw new Error('牌局进行中，暂时无法加入');
    if (room.players.length >= MAX_PLAYERS) throw new Error('房间已满');
    p = { id: pid, secret, name, ws, connected: true, score: 0, wins: 0 };
    room.players.push(p);
  }

  ws.roomCode = room.code;
  ws.playerId = pid;
  send(ws, { t: 'joined', code: room.code, pid });
  note(room, `${name} ${create ? '创建了房间' : isNew ? '加入了房间' : '重新连接'}`);
  syncRoom(room);
  armTurnTimer(room);
}

function leaveRoom(ws) {
  const room = rooms.get(ws.roomCode);
  ws.roomCode = null;
  if (!room) return;
  const idx = room.players.findIndex((p) => p.id === ws.playerId);
  if (idx < 0) return;
  const p = room.players[idx];

  if (room.phase === 'playing') {
    p.connected = false;
    p.ws = null;
    note(room, `${p.name} 离开了牌局`);
  } else {
    room.players.splice(idx, 1);
    note(room, `${p.name} 离开了房间`);
    if (room.players.length === 0) {
      clearTimeout(room.timer);
      rooms.delete(room.code);
      return;
    }
  }

  if (room.hostId === p.id) {
    const next = room.players.find((x) => x.connected) || room.players[0];
    room.hostId = next.id;
  }
  syncRoom(room);
  armTurnTimer(room);
}

function handlePlay(room, ws, msg) {
  const me = playerOf(room, ws);
  if (room.phase !== 'playing') throw new Error('牌局还没开始');
  const r = uno.playCard(room.game, me.id, Number(msg.cardId), {
    color: msg.color,
    targetId: msg.targetId,
  });
  if (r.jumped) note(room, `${me.name} 抢出 ${describeCard(r.card)}！`);
  if (r.skipped) note(room, `${r.skipped} 被跳过`);
  if (r.drew) note(room, `${r.drew.name} 被罚摸 ${r.drew.count} 张`);
  if (r.swapped) note(room, `${me.name} 和 ${r.swapped} 交换了手牌`);
  if (r.rotated) note(room, `${me.name} 打出 0，全场手牌轮转`);
  afterAction(room);
}

const handlers = {
  create(ws, msg) {
    enterRoom(ws, msg, true);
  },
  join(ws, msg) {
    enterRoom(ws, msg, false);
  },
  config(ws, msg) {
    const room = roomOf(ws);
    if (room.hostId !== ws.playerId) throw new Error('只有房主可以修改规则');
    if (room.phase === 'playing') throw new Error('牌局进行中不能改规则');
    for (const key of ['stack', 'jumpIn', 'sevenZero']) {
      if (typeof msg[key] === 'boolean') room.rules[key] = msg[key];
    }
    syncRoom(room);
  },
  start(ws) {
    const room = roomOf(ws);
    if (room.hostId !== ws.playerId) throw new Error('只有房主可以开始');
    if (room.phase === 'playing') throw new Error('牌局已经在进行');
    startRound(room);
  },
  toLobby(ws) {
    const room = roomOf(ws);
    if (room.hostId !== ws.playerId) throw new Error('只有房主可以返回大厅');
    if (room.phase === 'playing') throw new Error('牌局进行中不能返回大厅');
    room.phase = 'lobby';
    room.game = null;
    room.results = null;
    syncRoom(room);
  },
  play(ws, msg) {
    handlePlay(roomOf(ws), ws, msg);
  },
  draw(ws) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    if (room.phase !== 'playing') throw new Error('牌局还没开始');
    const r = uno.drawCards(room.game, me.id);
    if (r.penalty) note(room, `${me.name} 摸走了 ${r.drew} 张罚牌`);
    else if (r.drew === 0) note(room, `${me.name} 无牌可摸`);
    else note(room, `${me.name} 摸了一张牌`);
    afterAction(room);
  },
  pass(ws) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    if (room.phase !== 'playing') throw new Error('牌局还没开始');
    uno.passTurn(room.game, me.id);
    note(room, `${me.name} 选择不出`);
    afterAction(room);
  },
  uno(ws) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    if (room.phase !== 'playing') throw new Error('牌局还没开始');
    const r = uno.sayUno(room.game, me.id);
    if (r.announced) note(room, `${me.name} 喊了 UNO！`);
    else note(room, `${me.name} 补喊了 UNO`);
    afterAction(room);
  },
  catch(ws, msg) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    if (room.phase !== 'playing') throw new Error('牌局还没开始');
    const r = uno.catchUno(room.game, me.id, String(msg.targetId));
    note(room, `${me.name} 抓到 ${r.name} 漏喊 UNO，罚摸 2 张`);
    afterAction(room);
  },
  chat(ws, msg) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    const text = String(msg.text || '').trim().slice(0, 200);
    if (!text) return;
    room.chat.push({ id: ++room.seq, type: 'chat', name: me.name, text, ts: Date.now() });
    if (room.chat.length > 80) room.chat.shift();
    syncRoom(room);
  },
  emoji(ws, msg) {
    const room = roomOf(ws);
    const me = playerOf(room, ws);
    const emoji = String(msg.emoji || '').slice(0, 8);
    if (!emoji) return;
    room.chat.push({ id: ++room.seq, type: 'emoji', name: me.name, text: emoji, ts: Date.now() });
    if (room.chat.length > 80) room.chat.shift();
    syncRoom(room);
    for (const p of room.players) send(p.ws, { t: 'emoji', from: me.id, emoji });
  },
  leave(ws) {
    leaveRoom(ws);
  },
  ping(ws) {
    send(ws, { t: 'pong' });
  },
};

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(ws, { t: 'error', message: '消息格式错误' });
    }
    const fn = handlers[msg && msg.t];
    if (!fn) return send(ws, { t: 'error', message: '未知操作' });
    try {
      fn(ws, msg);
    } catch (err) {
      send(ws, { t: 'error', message: err.message || '操作失败' });
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    const p = room.players.find((x) => x.id === ws.playerId);
    if (!p || p.ws !== ws) return;
    p.connected = false;
    p.ws = null;
    if (room.phase === 'playing') note(room, `${p.name} 掉线了`);
    if (room.hostId === p.id) {
      const next = room.players.find((x) => x.connected);
      if (next) room.hostId = next.id;
    }
    if (room.players.every((x) => !x.connected)) room.lastActive = Date.now();
    syncRoom(room);
    armTurnTimer(room);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {}
  }
}, 20000);

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const idle = room.players.every((p) => !p.connected);
    if (idle && now - room.lastActive > ROOM_IDLE_LIMIT) {
      clearTimeout(room.timer);
      rooms.delete(code);
    }
  }
}, 60000);

function ipRank(ip) {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

function lanAddresses() {
  const list = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const e of entries || []) {
      if (e.family === 'IPv4' && !e.internal) list.push(e.address);
    }
  }
  return list.sort((a, b) => ipRank(a) - ipRank(b));
}

function openBrowser(url, done) {
  const cmd =
    process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, { windowsHide: true }, () => {
    if (done) done();
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用：可能已经有一个 UNO 服务在运行，直接把浏览器打开到 http://localhost:${PORT} 即可。`);
    if (process.argv.includes('--open')) {
      openBrowser(`http://localhost:${PORT}`, () => process.exit(1));
      setTimeout(() => process.exit(1), 2000);
    } else {
      process.exit(1);
    }
    return;
  }
  throw err;
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('UNO 联机服务已启动');
  console.log(`  本机访问:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  局域网访问: http://${ip}:${PORT}`);
  console.log('同一 WiFi 下的朋友用浏览器打开局域网地址即可。关闭此窗口或按 Ctrl+C 停止服务。');
  if (process.argv.includes('--open')) openBrowser(`http://localhost:${PORT}`);
});

process.on('SIGINT', () => {
  clearInterval(heartbeat);
  clearInterval(cleanup);
  wss.close();
  server.close(() => process.exit(0));
});
