(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const { el, cardEl, sparkEl, fx, slamCard, landCard, launchConfetti, CARD_FX, COLOR_FX, stackScaleFor } = window.UnoFX;
  const EMOJIS = ['👍', '😂', '😱', '🔥', '😭', '🎉', '😡', '🤔'];
  const COLOR_NAMES = { red: '红', yellow: '黄', green: '绿', blue: '蓝' };
  const AVATAR_COLORS = ['#ffcf33', '#7fd1ff', '#ff9f6b', '#b8f07a', '#f78fd0', '#c9b6ff'];

  let ws = null;
  let state = null;
  let joining = false;
  let queued = null;
  let chatOpen = window.innerWidth > 860;
  let wideLayout = chatOpen;
  let lastChatId = 0;
  let lastTopId = null;
  let lastHandKey = '';
  let lastRound = -1;
  let prevPhase = '';
  let prevCounts = new Map();
  let placeTimer = null;
  let lastPending = 0;
  let resultsRound = -1;

  function randomHex(n) {
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function identity() {
    let pid = sessionStorage.getItem('uno.pid');
    let secret = sessionStorage.getItem('uno.secret');
    if (!pid || !secret) {
      pid = randomHex(8);
      secret = randomHex(12);
      sessionStorage.setItem('uno.pid', pid);
      sessionStorage.setItem('uno.secret', secret);
    }
    return { pid, secret };
  }

  function send(msg) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);
    ws.onopen = () => {
      $('conn').classList.add('hidden');
      const saved = sessionStorage.getItem('uno.room');
      if (queued) {
        send(queued);
        queued = null;
      } else if (saved) {
        joining = true;
        send({ t: 'join', code: saved, ...identity(), name: localStorage.getItem('uno.name') || '' });
      }
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      onMessage(msg);
    };
    ws.onclose = () => {
      $('conn').classList.remove('hidden');
      setTimeout(connect, 1500);
    };
    ws.onerror = () => {
      try {
        ws.close();
      } catch {}
    };
  }

  function onMessage(msg) {
    if (msg.t === 'state') {
      joining = false;
      state = msg.state;
      sessionStorage.setItem('uno.room', state.code);
      render();
    } else if (msg.t === 'error') {
      if (joining || msg.message === '房间已不存在') {
        joining = false;
        state = null;
        sessionStorage.removeItem('uno.room');
        closeModal();
        showScreen('home');
      }
      toast(msg.message);
    } else if (msg.t === 'emoji') {
      popEmoji(msg.from, msg.emoji);
    }
  }

  /* ---------- 通用小工具 ---------- */

  function toast(text) {
    const node = el('div', text, 'toast');
    $('toasts').appendChild(node);
    setTimeout(() => node.remove(), 2600);
  }

  function shake(cardEl, text) {
    toast(text);
    cardEl.classList.add('shake');
    setTimeout(() => cardEl.classList.remove('shake'), 260);
  }

  function openModal(kind, content) {
    const root = $('modal-root');
    root.textContent = '';
    const backdrop = el('div', null, 'modal-backdrop');
    const box = el('div', null, 'modal');
    box.appendChild(content);
    backdrop.appendChild(box);
    root.appendChild(backdrop);
    root.dataset.kind = kind;
  }

  function closeModal() {
    $('modal-root').textContent = '';
    delete $('modal-root').dataset.kind;
  }

  function showScreen(name) {
    $('screen-home').classList.toggle('hidden', name !== 'home');
    $('screen-lobby').classList.toggle('hidden', name !== 'lobby');
    $('screen-game').classList.toggle('hidden', name !== 'game');
  }

  function canPlayLocal(g, card) {
    if (g.pendingDraw > 0) {
      return state.rules.stack && (card.value === 'draw2' || card.value === 'wild4');
    }
    if (card.color === 'wild') return true;
    if (card.color === g.color) return true;
    return card.value === g.top.value;
  }

  function canJumpInLocal(g, card) {
    if (!state.rules.jumpIn || g.drawnThisTurn) return false;
    if (card.color === 'wild' || g.top.color === 'wild') return false;
    return card.color === g.top.color && card.value === g.top.value;
  }

  /* ---------- 首页 ---------- */

  function readName() {
    const input = $('input-name');
    const name = input.value.trim().slice(0, 12);
    if (!name) {
      input.focus();
      toast('先起个昵称');
      return '';
    }
    localStorage.setItem('uno.name', name);
    return name;
  }

  function enterRoom(msg) {
    joining = true;
    const full = { ...msg, ...identity(), name: readName() };
    if (!full.name) {
      joining = false;
      return;
    }
    if (!send(full)) queued = full;
  }

  $('btn-create').onclick = () => enterRoom({ t: 'create' });

  $('btn-join').onclick = () => {
    const code = $('input-code').value.trim().toUpperCase();
    if (code.length !== 4) return toast('房间码是 4 位字符');
    enterRoom({ t: 'join', code });
  };

  $('input-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-create').click();
  });

  $('input-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-join').click();
  });

  function leave() {
    send({ t: 'leave' });
    fx.setAmbient(null);
    sessionStorage.removeItem('uno.room');
    state = null;
    lastChatId = 0;
    lastTopId = null;
    lastHandKey = '';
    lastRound = -1;
    prevPhase = '';
    prevCounts = new Map();
    lastPending = 0;
    resultsRound = -1;
    closeModal();
    showScreen('home');
  }

  $('btn-leave-lobby').onclick = leave;
  $('btn-leave-game').onclick = leave;

  /* ---------- 渲染 ---------- */

  function render() {
    if (!state) return;
    if (state.phase === 'lobby') {
      closeModal();
      showScreen('lobby');
      renderLobby();
    } else {
      showScreen('game');
      renderGame();
    }
    renderChat();
  }

  function boardEl() {
    const rows = [...state.players].sort((a, b) => b.score - a.score || b.wins - a.wins);
    const table = el('table', null, 'board');
    const head = el('tr');
    head.append(el('th', '玩家'), el('th', '胜场', 'num'), el('th', '积分', 'num'));
    table.appendChild(head);
    for (const p of rows) {
      const tr = el('tr', null, p.id === state.you.id ? 'me' : '');
      tr.append(el('td', p.name), el('td', String(p.wins), 'num'), el('td', String(p.score), 'num'));
      table.appendChild(tr);
    }
    return table;
  }

  function lanBase(ip) {
    const port = location.port ? `:${location.port}` : '';
    return `http://${ip}${port}`;
  }

  function renderLobby() {
    fx.setAmbient(null);
    $('screen-game').classList.remove('danger');
    const isHost = state.hostId === state.you.id;
    $('lobby-code').textContent = state.code;
    $('lobby-count').textContent = `${state.players.length}/6`;

    const lan = state.lan || [];
    const hint = $('lan-hint');
    hint.classList.toggle('hidden', !lan.length);
    if (lan.length) hint.textContent = `朋友在同一 WiFi 下打开：${lan.map(lanBase).join(' 或 ')}`;

    const list = $('lobby-players');
    list.textContent = '';
    for (const p of state.players) {
      const li = el('li');
      li.appendChild(el('span', p.id === state.you.id ? `${p.name}（你）` : p.name, 'name'));
      if (p.id === state.hostId) li.appendChild(el('span', '房主', 'tag'));
      if (!p.connected) li.appendChild(el('span', '离线', 'tag off'));
      list.appendChild(li);
    }

    for (const [id, key] of [
      ['rule-stack', 'stack'],
      ['rule-jump', 'jumpIn'],
      ['rule-seven', 'sevenZero'],
    ]) {
      const box = $(id);
      box.checked = !!state.rules[key];
      box.disabled = !isHost;
    }
    $('rule-hint').textContent = isHost ? '' : '规则由房主设置';

    const start = $('btn-start');
    const enough = state.players.length >= 2;
    start.disabled = !isHost || !enough;
    start.textContent = !isHost ? '等待房主开始' : enough ? '开始游戏' : '至少 2 人才能开始';

    $('lobby-board').replaceChildren(boardEl());
  }

  for (const [id, key] of [
    ['rule-stack', 'stack'],
    ['rule-jump', 'jumpIn'],
    ['rule-seven', 'sevenZero'],
  ]) {
    $(id).addEventListener('change', (e) => send({ t: 'config', [key]: e.target.checked }));
  }

  $('btn-start').onclick = () => send({ t: 'start' });

  $('btn-copy').onclick = async () => {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const lan = (state.lan || [])[0];
    const base = local && lan ? lanBase(lan) : location.origin;
    const link = `${base}/?room=${state.code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('邀请链接已复制');
    } catch {
      const input = el('input');
      input.value = link;
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      toast(ok ? '邀请链接已复制' : `邀请链接：${link}`);
    }
  };

  function renderGame() {
    const g = state.game;
    const playing = state.phase === 'playing';
    const myTurn = playing && g.turnId === state.you.id;
    const freshDeal = prevPhase !== 'playing' || lastRound !== state.round;
    if (freshDeal) {
      lastTopId = null;
      lastPending = 0;
    }

    $('game-room').textContent = `房间 ${state.code}`;
    $('game-round').textContent = `第 ${state.round} 局`;

    // 动画前先记录旧位置
    const handEl = $('hand');
    const prevRects = new Map();
    for (const child of handEl.children) {
      const id = Number(child.dataset.id);
      if (id) prevRects.set(id, child.getBoundingClientRect());
    }
    const prevSeatRects = new Map();
    for (const seat of document.querySelectorAll('.opp')) {
      prevSeatRects.set(seat.dataset.pid, seat.getBoundingClientRect());
    }
    const prevTopId = lastTopId;

    // 对手
    const meIdx = state.players.findIndex((p) => p.id === state.you.id);
    const box = $('opponents');
    box.textContent = '';
    for (let i = 1; i < state.players.length; i++) {
      const seat = state.players[(meIdx + i) % state.players.length];
      const info = g.players.find((x) => x.id === seat.id);
      const node = el('div', null, 'opp');
      node.dataset.pid = seat.id;
      if (playing && g.turnId === seat.id) node.classList.add('turn');
      if (!seat.connected) node.classList.add('offline');
      const avatar = el('div', seat.name.slice(0, 1), 'opp-avatar');
      avatar.style.background = AVATAR_COLORS[(meIdx + i) % AVATAR_COLORS.length];
      node.append(avatar, el('div', seat.name, 'opp-name'));
      const mini = el('div', null, 'opp-hand');
      const shown = Math.min(3, Math.ceil(info.count / 3));
      for (let k = 0; k < shown; k++) mini.appendChild(el('span', null, 'mini-card'));
      node.appendChild(mini);
      node.appendChild(el('div', `${info.count} 张`, 'opp-count'));
      if (info.count === 1) node.appendChild(el('span', 'UNO', 'tag-uno'));
      if (playing && info.vulnerable) {
        const catchBtn = el('button', '抓！', 'catch-btn');
        catchBtn.onclick = () => send({ t: 'catch', targetId: seat.id });
        node.appendChild(catchBtn);
      }
      box.appendChild(node);
    }

    // 中央牌区
    $('draw-count').textContent = String(g.drawCount);
    const pile = $('pile-discard');
    const drawCard = g.top && (g.top.value === 'draw2' || g.top.value === 'wild4');
    const stackNow = drawCard ? g.pendingDraw : 0;
    let placedNow = false;
    if (g.top && g.top.id !== lastTopId) {
      const placed = prevTopId !== null && prevTopId !== g.top.id;
      placedNow = placed;
      let from = prevRects.get(g.top.id) || null;
      if (placed && !from) {
        for (const p of g.players) {
          const before = prevCounts.get(p.id);
          if (before !== undefined && before > p.count) {
            const r = prevSeatRects.get(p.id);
            if (r) {
              from = { left: r.left + r.width / 2 - 34, top: r.top + r.height / 2 - 50, width: 68, height: 102 };
            }
            break;
          }
        }
      }
      lastTopId = g.top.id;
      const node = cardEl(g.top);
      node.dataset.id = g.top.id;
      pile.replaceChildren(node);
      if (placed) {
        const rect = pile.getBoundingClientRect();
        const baseW = pile.offsetWidth || rect.width;
        const baseH = pile.offsetHeight || rect.height;
        const to = {
          left: rect.left + rect.width / 2 - baseW / 2,
          top: rect.top + rect.height / 2 - baseH / 2,
          width: baseW,
          height: baseH,
        };
        if (!from) from = { left: to.left, top: to.top - 48, width: to.width, height: to.height };
        node.classList.add('pending');
        slamCard(g.top, from, to, { turns: 1 + Math.min(2, Math.floor(stackNow / 6)) });
        clearTimeout(placeTimer);
        placeTimer = setTimeout(() => {
          node.classList.remove('pending');
          node.classList.add('landed', 'slam');
          setTimeout(() => node.classList.remove('landed', 'slam'), 520);
          landCard(g.top, to, stackNow);
        }, 380);
      }
    }

    const stackScale = stackScaleFor(stackNow);
    pile.style.setProperty('--stack-scale', stackScale.toFixed(3));
    pile.style.setProperty('--stack-rot', `${stackNow > 0 ? ((stackNow * 37) % 13) - 6 : 0}deg`);
    pile.classList.toggle('pending-draw', stackNow > 0);
    const badge = $('stack-badge');
    badge.classList.toggle('hidden', !(stackNow > 0));
    if (stackNow > 0) badge.textContent = `+${stackNow}`;
    document.querySelector('.table').classList.toggle('my-turn', myTurn);
    const anyoneUno = playing && g.players.some((p) => p.count === 1);
    $('screen-game').classList.toggle('danger', anyoneUno);
    const heat = stackNow > 0 ? Math.min(1, 0.35 + stackNow / 14) : anyoneUno ? 1 : 0;
    $('screen-game').style.setProperty('--heat', heat.toFixed(2));
    if (lastPending > 0 && g.pendingDraw === 0 && !placedNow && playing) {
      const rect = pile.getBoundingClientRect();
      fx.burst(rect.left + rect.width / 2, rect.top + rect.height / 2, ['#ffffff', '#ffd84a'], { count: 18, speed: 4 });
    }
    lastPending = g.pendingDraw;
    const pileRect = pile.getBoundingClientRect();
    if (playing && pileRect.width) {
      fx.setAmbient({
        x: pileRect.left + pileRect.width / 2,
        y: pileRect.top + pileRect.height / 2,
        spread: pileRect.width * 1.5,
        interval: 230,
        colors: CARD_FX[g.color] || CARD_FX.wild,
      });
    } else {
      fx.setAmbient(null);
    }
    pile.style.setProperty('--glow', `var(--${g.color})`);
    $('color-dot').style.background = `var(--${g.color})`;
    $('color-dot').style.color = `var(--${g.color})`;
    $('color-name').textContent = COLOR_NAMES[g.color] || '';
    $('dir-badge').classList.toggle('rev', g.dir === -1);
    $('dir-text').textContent = g.dir === 1 ? '顺时针' : '逆时针';
    const pending = $('pending-row');
    pending.classList.toggle('hidden', !(g.pendingDraw > 0));
    pending.textContent = `+${g.pendingDraw} 待摸`;

    // 手牌
    const canJump = playing && !myTurn && g.hand.some((c) => canJumpInLocal(g, c));
    const handKey =
      JSON.stringify(g.hand) +
      '|' +
      g.turnId +
      '|' +
      (g.top ? g.top.id : '') +
      '|' +
      g.color +
      '|' +
      g.pendingDraw +
      '|' +
      g.drawnThisTurn +
      '|' +
      state.phase +
      '|' +
      state.round +
      '|' +
      JSON.stringify(state.rules);
    if (handKey !== lastHandKey) {
      lastHandKey = handKey;
      handEl.textContent = '';
      g.hand.forEach((card, i) => {
        const node = cardEl(card);
        node.dataset.id = card.id;
        node.appendChild(sparkEl());
        if (playing) {
          if (myTurn) node.classList.add(canPlayLocal(g, card) ? 'playable' : 'dim');
          else if (canJumpInLocal(g, card)) node.classList.add('playable');
        }
        if (freshDeal) {
          node.classList.add('enter');
          node.style.animationDelay = `${Math.min(i * 45, 420)}ms`;
        } else if (!prevRects.has(card.id)) {
          node.classList.add('enter');
        }
        node.addEventListener('animationend', () => node.classList.remove('enter'), { once: true });
        if (node.classList.contains('enter')) setTimeout(() => node.classList.remove('enter'), 900);
        node.onclick = () => onCardClick(card, node);
        handEl.appendChild(node);
      });
      layoutHand();
    }

    const status = $('status');
    if (!playing) {
      status.textContent = '本局结束';
    } else if (myTurn) {
      if (g.pendingDraw > 0) status.textContent = `你可以叠 +2/+4，或者摸 ${g.pendingDraw} 张`;
      else if (g.drawnThisTurn) status.textContent = '摸到的牌可以出，也可以选择不出';
      else status.textContent = '轮到你出牌';
    } else {
      const cur = g.players.find((p) => p.id === g.turnId);
      if (canJump) status.textContent = '你有完全相同的牌，可以抢出！';
      else if (g.pendingDraw > 0) status.textContent = `${cur.name} 需要叠牌或摸 ${g.pendingDraw} 张`;
      else status.textContent = `${cur.name} 思考中…`;
    }

    const myInfo = g.players.find((p) => p.id === state.you.id);
    const draw = $('btn-draw');
    draw.disabled = !(myTurn && !g.drawnThisTurn);
    draw.textContent = g.pendingDraw > 0 ? `摸 ${g.pendingDraw} 张` : '摸牌';
    $('btn-pass').disabled = !(myTurn && g.drawnThisTurn);
    $('btn-uno').disabled = !(
      playing &&
      myInfo &&
      ((myInfo.count === 2 && !myInfo.called) || (myInfo.count === 1 && myInfo.vulnerable))
    );

    prevPhase = state.phase;
    lastRound = state.round;
    prevCounts = new Map(g.players.map((p) => [p.id, p.count]));

    if (state.phase === 'finished' && resultsRound !== state.round) {
      resultsRound = state.round;
      openBoard(true);
    }
  }

  function initHomeBackground() {
    const box = $('bg-cards');
    const samples = [
      ['red', '7'],
      ['blue', 'reverse'],
      ['yellow', '0'],
      ['green', 'draw2'],
      ['wild', 'wild'],
      ['red', 'skip'],
      ['blue', '9'],
      ['wild', 'wild4'],
      ['green', '5'],
      ['yellow', 'draw2'],
    ];
    const spots = [
      [3, 8, 88, -18, 9, 12],
      [86, 10, 80, 16, -10, 13],
      [7, 64, 96, 12, -14, 10],
      [84, 68, 84, -12, 10, 14],
      [20, 38, 72, -8, 6, 11],
      [75, 34, 70, 8, -6, 15],
      [42, 2, 66, -6, 4, 12],
      [56, 88, 70, 8, -8, 10],
      [28, 87, 64, 10, -10, 13],
      [66, 5, 60, -8, 6, 9],
    ];
    samples.forEach(([color, value], i) => {
      const [left, top, size, r1, r2, dur, delay] = spots[i];
      const node = cardEl({ color, value });
      node.classList.add('bg-card');
      node.style.left = `${left}%`;
      node.style.top = `${top}%`;
      node.style.setProperty('--card-w', `${size}px`);
      node.style.setProperty('--card-h', `${Math.round(size * 1.5)}px`);
      node.style.setProperty('--r1', `${r1}deg`);
      node.style.setProperty('--r2', `${r2}deg`);
      node.style.setProperty('--dur', `${dur}s`);
      node.style.setProperty('--delay', `${delay}s`);
      box.appendChild(node);
    });
  }

  function layoutHand() {
    const hand = $('hand');
    const cards = [...hand.children];
    const n = cards.length;
    if (!n) return;
    const cw = cards[0].offsetWidth;
    const avail = hand.clientWidth - 20;
    const step = n > 1 ? Math.min(cw + 8, Math.max(18, (avail - cw) / (n - 1))) : 0;
    const maxRot = n > 1 ? Math.min(5, n * 0.75) : 0;
    const arcH = n > 1 ? Math.min(12, n * 1.3) : 0;
    cards.forEach((card, i) => {
      const t = n > 1 ? (i - (n - 1) / 2) / ((n - 1) / 2) : 0;
      card.style.marginLeft = i === 0 ? '' : `${step - cw}px`;
      card.style.setProperty('--rot', `${(t * maxRot).toFixed(2)}deg`);
      card.style.setProperty('--arc', `${(t * t * arcH).toFixed(1)}px`);
      card.style.zIndex = String(i + 1);
    });
  }

  window.addEventListener('resize', () => {
    layoutHand();
    fx.resize();
    const wide = window.innerWidth > 860;
    if (wide !== wideLayout) {
      wideLayout = wide;
      setChat(wide);
    }
  });

  let tiltCard = null;
  function resetTilt(card) {
    card.style.setProperty('--rx', '0deg');
    card.style.setProperty('--ry', '0deg');
    card.style.setProperty('--sc', '1');
  }
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const handBox = $('hand');
    handBox.addEventListener('mousemove', (e) => {
      const card = e.target.closest('.card');
      if (card !== tiltCard) {
        if (tiltCard) resetTilt(tiltCard);
        tiltCard = card;
      }
      if (!card) return;
      const r = card.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      card.style.setProperty('--ry', `${((px - 0.5) * 24).toFixed(1)}deg`);
      card.style.setProperty('--rx', `${((0.5 - py) * 18).toFixed(1)}deg`);
      card.style.setProperty('--sc', '1.07');
      card.style.setProperty('--mx', `${Math.round(px * 100)}%`);
      card.style.setProperty('--my', `${Math.round(py * 100)}%`);
    });
    handBox.addEventListener('mouseleave', () => {
      if (tiltCard) resetTilt(tiltCard);
      tiltCard = null;
    });
  }

  function onCardClick(card, node) {
    if (state.phase !== 'playing') return;
    const g = state.game;
    const myTurn = g.turnId === state.you.id;
    if (myTurn) {
      if (!canPlayLocal(g, card)) return shake(node, '这张牌现在不能出');
    } else if (!canJumpInLocal(g, card)) {
      return toast('还没轮到你');
    }

    if (card.color === 'wild') {
      return pickColor((color) => send({ t: 'play', cardId: card.id, color }));
    }
    if (card.value === '7' && state.rules.sevenZero && g.hand.length > 1) {
      return pickTarget((targetId) => send({ t: 'play', cardId: card.id, targetId }));
    }
    send({ t: 'play', cardId: card.id });
  }

  function pickColor(done) {
    const box = el('div');
    box.appendChild(el('h2', '选择颜色'));
    const grid = el('div', null, 'color-grid');
    for (const color of ['red', 'yellow', 'green', 'blue']) {
      const btn = el('button', COLOR_NAMES[color], 'color-pick');
      btn.style.background = `var(--${color})`;
      btn.onclick = () => {
        closeModal();
        done(color);
      };
      grid.appendChild(btn);
    }
    box.appendChild(grid);
    openModal('color', box);
  }

  function pickTarget(done) {
    const box = el('div');
    box.appendChild(el('h2', '和谁交换手牌？'));
    const list = el('div', null, 'target-list');
    for (const p of state.players) {
      if (p.id === state.you.id) continue;
      const info = state.game.players.find((x) => x.id === p.id);
      const btn = el('button', `${p.name}（${info.count} 张）`, 'btn');
      btn.onclick = () => {
        closeModal();
        done(p.id);
      };
      list.appendChild(btn);
    }
    const foot = el('div', null, 'modal-foot');
    const cancel = el('button', '取消', 'btn ghost');
    cancel.onclick = closeModal;
    foot.appendChild(cancel);
    box.append(list, foot);
    openModal('target', box);
  }

  function openBoard(celebrate = false) {
    const box = el('div');
    const finished = state.phase === 'finished' && state.results;
    if (finished) {
      if (celebrate) launchConfetti();
      box.appendChild(el('div', `${state.results.winner.name} 获胜`, 'winner'));
      box.appendChild(el('div', `本局得分 +${state.results.winner.points}`, 'winner-sub'));
      const table = el('table', null, 'board');
      const head = el('tr');
      head.append(el('th', '玩家'), el('th', '剩余手牌', 'num'), el('th', '牌面分', 'num'));
      table.appendChild(head);
      for (const row of state.results.others) {
        const tr = el('tr', null, row.id === state.you.id ? 'me' : '');
        tr.append(el('td', row.name), el('td', `${row.cards} 张`, 'num'), el('td', String(row.points), 'num'));
        table.appendChild(tr);
      }
      box.appendChild(table);
      box.appendChild(el('h2', '总排行榜'));
    } else {
      box.appendChild(el('h2', '排行榜'));
    }
    box.appendChild(boardEl());

    const foot = el('div', null, 'modal-foot');
    const close = el('button', '关闭', 'btn ghost');
    close.onclick = closeModal;
    if (finished && state.hostId === state.you.id) {
      const lobby = el('button', '回到大厅', 'btn ghost');
      lobby.onclick = () => {
        closeModal();
        send({ t: 'toLobby' });
      };
      const again = el('button', '再来一局', 'btn primary');
      again.onclick = () => {
        closeModal();
        send({ t: 'start' });
      };
      foot.append(close, lobby, again);
    } else {
      if (finished) foot.appendChild(el('span', '等待房主开始下一局', 'hint'));
      foot.appendChild(close);
    }
    box.appendChild(foot);
    openModal('board', box);
  }

  $('btn-board').onclick = () => openBoard();
  $('btn-draw').onclick = () => send({ t: 'draw' });
  $('btn-pass').onclick = () => send({ t: 'pass' });
  $('btn-uno').onclick = () => send({ t: 'uno' });

  /* ---------- 聊天 ---------- */

  function setChat(open) {
    chatOpen = open;
    $('screen-game').classList.toggle('no-chat', !open);
    if (open) {
      $('chat-dot').classList.add('hidden');
      const log = $('chat-log');
      log.scrollTop = log.scrollHeight;
    }
  }

  $('btn-chat').onclick = () => setChat(!chatOpen);
  $('btn-chat-close').onclick = () => setChat(false);

  function renderChat() {
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    log.textContent = '';
    for (const m of state.chat) {
      const node = el('div', null, `msg ${m.type}`);
      if (m.type === 'system') {
        node.textContent = m.text;
      } else {
        node.append(el('span', `${m.name}：`, 'who'), el('span', m.text, 'text'));
      }
      log.appendChild(node);
    }
    if (atBottom) log.scrollTop = log.scrollHeight;

    const lastId = state.chat.length ? state.chat[state.chat.length - 1].id : 0;
    if (lastChatId && lastId > lastChatId && !chatOpen) $('chat-dot').classList.remove('hidden');
    lastChatId = lastId;
  }

  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    if (!text) return;
    send({ t: 'chat', text });
    input.value = '';
  });

  for (const emoji of EMOJIS) {
    const btn = el('button', emoji);
    btn.type = 'button';
    btn.onclick = () => send({ t: 'emoji', emoji });
    $('emoji-row').appendChild(btn);
  }

  function popEmoji(from, emoji) {
    if (!state) return;
    const host =
      from === state.you.id ? document.querySelector('.actions') : document.querySelector(`.opp[data-pid="${from}"]`);
    if (!host) return;
    const node = el('div', emoji, 'emoji-pop');
    host.appendChild(node);
    setTimeout(() => node.remove(), 2400);
  }

  /* ---------- 启动 ---------- */

  $('input-name').value = localStorage.getItem('uno.name') || '';
  const roomParam = new URLSearchParams(location.search).get('room');
  if (roomParam) $('input-code').value = roomParam.toUpperCase().slice(0, 4);
  initHomeBackground();
  $('pile-draw').onclick = () => {
    const btn = $('btn-draw');
    if (!btn.disabled) btn.click();
  };
  setChat(chatOpen);
  connect();
})();
