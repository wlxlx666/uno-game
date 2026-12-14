(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const {
    el,
    cardEl,
    sparkEl,
    fx,
    shockwave,
    flyCard,
    slamCard,
    landCard,
    stackPop,
    launchConfetti,
    CARD_FX,
    stackScaleFor,
  } = window.UnoFX;

  const COLOR_NAMES = { red: '红', yellow: '黄', green: '绿', blue: '蓝' };
  const COLOR_LIST = ['red', 'yellow', 'green', 'blue'];
  const VALUES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'];
  const AVATAR_COLORS = ['#ffcf33', '#7fd1ff'];

  const screenEl = $('screen-game');
  const tableEl = document.querySelector('.table');
  const pile = $('pile-discard');
  const handEl = $('hand');

  let nextId = 1;
  let placeTimer = null;

  const state = {
    color: 'red',
    pending: 0,
    top: { id: 0, color: 'red', value: '7' },
    hand: [],
    myTurn: true,
    uno: false,
    flyStyle: 'slam',
    drawCount: 86,
    opponents: [
      { name: '小红', count: 5, vulnerable: false },
      { name: '小刚', count: 2, vulnerable: false },
    ],
  };

  function randCard() {
    const r = Math.random();
    if (r < 0.08) return { id: nextId++, color: 'wild', value: 'wild' };
    if (r < 0.16) return { id: nextId++, color: 'wild', value: 'wild4' };
    return {
      id: nextId++,
      color: COLOR_LIST[(Math.random() * COLOR_LIST.length) | 0],
      value: VALUES[(Math.random() * VALUES.length) | 0],
    };
  }

  function toast(text) {
    const node = el('div', text, 'toast');
    $('toasts').appendChild(node);
    setTimeout(() => node.remove(), 2600);
  }

  function shakeNode(node, text) {
    toast(text);
    node.classList.remove('shake');
    void node.offsetWidth;
    node.classList.add('shake');
    setTimeout(() => node.classList.remove('shake'), 280);
  }

  /* ---------- 状态与中央牌区 ---------- */

  function nextColor() {
    const i = COLOR_LIST.indexOf(state.color);
    return COLOR_LIST[(i + 1) % COLOR_LIST.length];
  }

  function updateAmbient() {
    const rect = pile.getBoundingClientRect();
    if (!rect.width) return;
    fx.setAmbient({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      spread: rect.width * 1.5,
      interval: 230,
      colors: CARD_FX[state.color] || CARD_FX.wild,
    });
  }

  function setColor(color) {
    state.color = color;
    pile.style.setProperty('--glow', `var(--${color})`);
    $('color-dot').style.background = `var(--${color})`;
    $('color-dot').style.color = `var(--${color})`;
    $('color-name').textContent = COLOR_NAMES[color] || '';
    updateAmbient();
  }

  function updateHeat() {
    screenEl.classList.toggle('danger', state.uno);
    const heat = state.pending > 0 ? Math.min(1, 0.35 + state.pending / 14) : state.uno ? 1 : 0;
    screenEl.style.setProperty('--heat', heat.toFixed(2));
  }

  function updateStackVisuals() {
    const now = state.pending;
    pile.style.setProperty('--stack-scale', stackScaleFor(now).toFixed(3));
    pile.style.setProperty('--stack-rot', `${now > 0 ? ((now * 37) % 13) - 6 : 0}deg`);
    pile.classList.toggle('pending-draw', now > 0);
    const badge = $('stack-badge');
    badge.classList.toggle('hidden', !(now > 0));
    if (now > 0) badge.textContent = `+${now}`;
    const row = $('pending-row');
    row.classList.toggle('hidden', !(now > 0));
    if (now > 0) row.textContent = `+${now} 待摸`;
    updateHeat();
  }

  function renderStatus() {
    const line = $('status');
    if (state.pending > 0) line.textContent = `+${state.pending} 待摸：继续叠 +2 / +4 会越来越大，点「结算罚牌」还原`;
    else if (state.uno) line.textContent = '小红只剩 1 张牌，点「抓！」试试抢抓';
    else if (!state.myTurn) line.textContent = '对手回合：手牌变暗，点「轮到我」切回来';
    else line.textContent = '轮到你出牌：直接点手牌，或者点下面的按钮看特效';
  }

  function pileTargetRect() {
    const rect = pile.getBoundingClientRect();
    const baseW = pile.offsetWidth || rect.width;
    const baseH = pile.offsetHeight || rect.height;
    return {
      left: rect.left + rect.width / 2 - baseW / 2,
      top: rect.top + rect.height / 2 - baseH / 2,
      width: baseW,
      height: baseH,
    };
  }

  function playCardOnPile(card, from, opts = {}) {
    const isDraw = card.value === 'draw2' || card.value === 'wild4';
    if (isDraw) state.pending += card.value === 'draw2' ? 2 : 4;
    const p = state.pending;

    if (card.color === 'wild') {
      if (opts.pickColor !== false) {
        state.color = nextColor();
        toast(`选色：${COLOR_NAMES[state.color]}`);
      }
    } else {
      state.color = card.color;
    }
    setColor(state.color);
    state.top = card;

    const slam = state.flyStyle === 'slam';
    const node = cardEl(card);
    node.dataset.id = card.id;
    pile.replaceChildren(node);
    node.classList.add('pending');
    const to = pileTargetRect();

    (slam ? slamCard : flyCard)(card, from, to, { turns: 1 + Math.min(2, Math.floor(p / 6)) });
    updateStackVisuals();
    renderStatus();

    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => {
      node.classList.remove('pending');
      node.classList.add('landed');
      if (slam) node.classList.add('slam');
      setTimeout(() => node.classList.remove('landed', 'slam'), 520);
      landCard(card, to, p, { slam });
    }, 380);
  }

  /* ---------- 手牌 ---------- */

  function layoutHand() {
    const cards = [...handEl.children];
    const n = cards.length;
    if (!n) return;
    const cw = cards[0].offsetWidth;
    const avail = handEl.clientWidth - 20;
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

  function renderHand(opts = {}) {
    const enterIds = opts.enterIds || null;
    const stagger = !!opts.stagger;
    const delay = opts.delay || 0;
    handEl.textContent = '';
    state.hand.forEach((card, i) => {
      const node = cardEl(card);
      node.dataset.id = card.id;
      node.appendChild(sparkEl());
      node.classList.add(state.myTurn ? 'playable' : 'dim');
      if (stagger || (enterIds && enterIds.has(card.id))) {
        node.classList.add('enter');
        const d = stagger ? Math.min(i * 45, 420) : delay;
        if (d) node.style.animationDelay = `${d}ms`;
      }
      node.addEventListener('animationend', () => node.classList.remove('enter'), { once: true });
      if (node.classList.contains('enter')) setTimeout(() => node.classList.remove('enter'), 900 + 420);
      node.onclick = () => onHandClick(card, node);
      handEl.appendChild(node);
    });
    layoutHand();
  }

  function refillHand() {
    if (state.hand.length >= 7) return;
    const fresh = randCard();
    state.hand.push(fresh);
    renderHand({ enterIds: new Set([fresh.id]) });
  }

  function onHandClick(card, node) {
    if (!state.myTurn) {
      shakeNode(node, '还没轮到你，点「轮到我」切回来');
      return;
    }
    if (state.pending > 0 && card.value !== 'draw2' && card.value !== 'wild4') {
      shakeNode(node, '正在叠牌，只能出 +2 / +4，或者点「结算罚牌」');
      return;
    }
    const idx = state.hand.findIndex((c) => c.id === card.id);
    if (idx < 0) return;
    const from = node.getBoundingClientRect();
    state.hand.splice(idx, 1);
    renderHand();
    playCardOnPile(card, from);
    setTimeout(refillHand, 480);
  }

  function drawFromDeck() {
    if (state.hand.length >= 10) {
      toast('手牌满啦，先出几张吧');
      return;
    }
    if (state.drawCount <= 0) {
      toast('牌堆摸完啦，点「重新发牌」');
      return;
    }
    const card = randCard();
    state.drawCount -= 1;
    $('draw-count').textContent = String(state.drawCount);
    const src = $('pile-draw').querySelector('.card.back').getBoundingClientRect();
    fx.burst(src.left + src.width / 2, src.top + src.height / 2, ['#ffffff', '#7fd1ff', '#ffd84a'], {
      count: 14,
      speed: 3.6,
    });
    state.hand.push(card);
    renderHand({ enterIds: new Set([card.id]), delay: 120 });
    renderStatus();
  }

  /* ---------- 叠牌按钮 ---------- */

  function sourceRect() {
    const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 86;
    const ch = cw * 1.5;
    return {
      left: Math.min(window.innerWidth - cw - 12, window.innerWidth / 2 + 90),
      top: window.innerHeight - ch - 26,
      width: cw,
      height: ch,
    };
  }

  function stackFromButton(value) {
    const card =
      value === 'draw2'
        ? { id: nextId++, color: COLOR_LIST[(Math.random() * COLOR_LIST.length) | 0], value: 'draw2' }
        : { id: nextId++, color: 'wild', value: 'wild4' };
    playCardOnPile(card, sourceRect(), { pickColor: false });
  }

  function clearPending() {
    if (state.pending === 0) {
      toast('现在没有待摸的罚牌');
      return;
    }
    state.pending = 0;
    updateStackVisuals();
    const rect = pile.getBoundingClientRect();
    fx.burst(rect.left + rect.width / 2, rect.top + rect.height / 2, ['#ffffff', '#ffd84a'], {
      count: 18,
      speed: 4,
    });
    toast('罚牌已结算，牌堆恢复原样');
    renderStatus();
  }

  /* ---------- 对手与回合 ---------- */

  function catchOpp(opp, seat) {
    if (opp.count !== 1) return;
    const r = seat.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    fx.burst(cx, cy, CARD_FX.wild, { count: 44, speed: 6.5 });
    shockwave(cx, cy, r.width * 2.4, '#ffd84a');
    stackPop(cx, cy, 2);
    opp.count = 3;
    opp.vulnerable = false;
    state.uno = false;
    $('btn-uno').classList.remove('active');
    renderOpponents();
    updateHeat();
    renderStatus();
    toast('抓到了！小红被罚摸 2 张');
  }

  function renderOpponents() {
    const box = $('opponents');
    box.textContent = '';
    state.opponents.forEach((opp, i) => {
      const node = el('div', null, 'opp');
      if (!state.myTurn && i === 0) node.classList.add('turn');
      const avatar = el('div', opp.name.slice(0, 1), 'opp-avatar');
      avatar.style.background = AVATAR_COLORS[i % AVATAR_COLORS.length];
      node.append(avatar, el('div', opp.name, 'opp-name'));
      const mini = el('div', null, 'opp-hand');
      const shown = Math.min(3, Math.ceil(opp.count / 3));
      for (let k = 0; k < shown; k++) mini.appendChild(el('span', null, 'mini-card'));
      node.appendChild(mini);
      node.appendChild(el('div', `${opp.count} 张`, 'opp-count'));
      if (opp.count === 1) node.appendChild(el('span', 'UNO', 'tag-uno'));
      if (opp.vulnerable) {
        const catchBtn = el('button', '抓！', 'catch-btn');
        catchBtn.onclick = () => catchOpp(opp, node);
        node.appendChild(catchBtn);
      }
      box.appendChild(node);
    });
  }

  function setTurn(myTurn) {
    state.myTurn = myTurn;
    tableEl.classList.toggle('my-turn', myTurn);
    for (const c of handEl.children) {
      c.classList.toggle('playable', myTurn);
      c.classList.toggle('dim', !myTurn);
    }
    $('btn-turn').textContent = myTurn ? '对手回合' : '轮到我';
    renderOpponents();
    renderStatus();
  }

  function setUno(on) {
    state.uno = on;
    const opp = state.opponents[0];
    if (on) {
      opp.count = 1;
      opp.vulnerable = true;
    } else {
      opp.count = 5;
      opp.vulnerable = false;
    }
    $('btn-uno').classList.toggle('active', on);
    renderOpponents();
    updateHeat();
    renderStatus();
    if (on) toast('小红只剩 1 张牌，危险！');
  }

  function redeal() {
    state.pending = 0;
    state.drawCount = 86;
    $('draw-count').textContent = String(state.drawCount);
    const start = { id: nextId++, color: COLOR_LIST[(Math.random() * COLOR_LIST.length) | 0], value: '7' };
    state.top = start;
    pile.replaceChildren(cardEl(start));
    setColor(start.color);
    updateStackVisuals();
    state.hand = Array.from({ length: 7 }, randCard);
    renderHand({ stagger: true });
    renderStatus();
    toast('重新发牌！');
  }

  function confetti() {
    launchConfetti();
    toast('胜利！彩带和烟花来啦');
  }

  function setFlyStyle(style) {
    state.flyStyle = style;
    const btn = $('btn-style');
    btn.textContent = style === 'slam' ? '出牌：摔牌' : '出牌：旋转飞出';
    btn.classList.toggle('active', style === 'slam');
  }

  $('pile-draw').onclick = drawFromDeck;
  $('btn-style').onclick = () => setFlyStyle(state.flyStyle === 'slam' ? 'spin' : 'slam');
  $('btn-stack2').onclick = () => stackFromButton('draw2');
  $('btn-stack4').onclick = () => stackFromButton('wild4');
  $('btn-clear').onclick = clearPending;
  $('btn-uno').onclick = () => setUno(!state.uno);
  $('btn-turn').onclick = () => setTurn(!state.myTurn);
  $('btn-redeal').onclick = redeal;
  $('btn-confetti').onclick = confetti;

  window.addEventListener('resize', () => {
    layoutHand();
    updateAmbient();
  });

  let tiltCard = null;
  function resetTilt(card) {
    card.style.setProperty('--rx', '0deg');
    card.style.setProperty('--ry', '0deg');
    card.style.setProperty('--sc', '1');
  }
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    handEl.addEventListener('mousemove', (e) => {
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
    handEl.addEventListener('mouseleave', () => {
      if (tiltCard) resetTilt(tiltCard);
      tiltCard = null;
    });
  }

  /* ---------- 启动 ---------- */

  $('draw-count').textContent = String(state.drawCount);
  pile.replaceChildren(cardEl(state.top));
  setColor(state.color);
  state.hand = [
    { id: nextId++, color: 'blue', value: 'reverse' },
    { id: nextId++, color: 'yellow', value: '3' },
    { id: nextId++, color: 'green', value: 'draw2' },
    { id: nextId++, color: 'red', value: 'skip' },
    { id: nextId++, color: 'wild', value: 'wild' },
    { id: nextId++, color: 'blue', value: '9' },
    { id: nextId++, color: 'wild', value: 'wild4' },
  ];
  renderHand({ stagger: true });
  updateStackVisuals();
  setFlyStyle('slam');
  setTurn(true);
})();
