(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  /* ---------- 卡牌 ---------- */

  const SVG_SKIP =
    '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="29" fill="none" stroke="currentColor" stroke-width="11"/><line x1="30" y1="30" x2="70" y2="70" stroke="currentColor" stroke-width="11"/></svg>';
  const SVG_REVERSE =
    '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 36 H78 M64 22 L80 36 L64 50"/><path d="M80 64 H22 M36 50 L20 64 L36 78"/></svg>';

  function cornerLabel(card) {
    switch (card.value) {
      case 'draw2':
        return '+2';
      case 'wild':
        return 'W';
      case 'wild4':
        return '+4';
      case 'skip':
        return '⊘';
      case 'reverse':
        return '⇄';
      default:
        return card.value;
    }
  }

  function cornerEl(card, cls) {
    const node = el('span', null, `corner ${cls}`);
    if (card.value === 'skip') node.innerHTML = SVG_SKIP;
    else if (card.value === 'reverse') node.innerHTML = SVG_REVERSE;
    else node.textContent = cornerLabel(card);
    return node;
  }

  function cardEl(card) {
    const node = el('div', null, `card ${card.color}`);
    const face = el('span', null, 'card-face');

    face.appendChild(cornerEl(card, 'tl'));

    if (card.color === 'wild') {
      face.appendChild(el('span', null, 'wheel'));
      if (card.value === 'wild4') face.appendChild(el('span', '+4', 'wheel-label'));
    } else {
      face.appendChild(el('span', null, 'oval'));
      const glyph = el('span', null, 'glyph');
      if (card.value === 'skip') glyph.innerHTML = SVG_SKIP;
      else if (card.value === 'reverse') glyph.innerHTML = SVG_REVERSE;
      else glyph.textContent = card.value === 'draw2' ? '+2' : card.value;
      face.appendChild(glyph);
    }

    face.appendChild(cornerEl(card, 'br'));
    face.appendChild(el('span', null, 'sheen'));
    face.appendChild(el('span', null, 'holo'));
    node.appendChild(face);
    return node;
  }

  function sparkEl() {
    const box = el('span', null, 'sparks');
    for (let i = 0; i < 6; i++) box.appendChild(el('i'));
    return box;
  }

  /* ---------- 粒子 ---------- */

  const CARD_FX = {
    red: ['#ff6b6e', '#ffd23f', '#ffffff'],
    yellow: ['#ffd23f', '#fff3b0', '#ffffff'],
    green: ['#5fe08a', '#d8ffe6', '#ffffff'],
    blue: ['#6cc3ff', '#d6efff', '#ffffff'],
    wild: ['#ff6b6e', '#ffd23f', '#5fe08a', '#6cc3ff', '#ffffff'],
  };
  const COLOR_FX = { red: '#ff5a5f', yellow: '#ffd23f', green: '#4dff9a', blue: '#4db8ff' };

  const fx = (() => {
    const canvas = $('fx-canvas');
    const ctx = canvas.getContext('2d');
    const parts = [];
    let ambient = null;
    let running = false;
    let last = 0;
    let w = 0;
    let h = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    function tick(now) {
      if (!last) last = now;
      const dt = Math.min(40, Math.max(1, now - last));
      last = now;
      const k = dt / 16.67;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      if (ambient) {
        ambient.acc = (ambient.acc || 0) + dt;
        while (ambient.acc > ambient.interval) {
          ambient.acc -= ambient.interval;
          parts.push({
            x: ambient.x + (Math.random() - 0.5) * ambient.spread,
            y: ambient.y + (Math.random() - 0.5) * ambient.spread * 0.4,
            vx: (Math.random() - 0.5) * 12,
            vy: -16 - Math.random() * 24,
            life: 0,
            max: 1300 + Math.random() * 900,
            size: 1.4 + Math.random() * 2.2,
            color: ambient.colors[(Math.random() * ambient.colors.length) | 0],
            g: -0.004,
            drag: 0.994,
          });
        }
      }

      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life += dt;
        if (p.life >= p.max) {
          parts.splice(i, 1);
          continue;
        }
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.g * k;
        p.x += p.vx * k;
        p.y += p.vy * k;
        const t = 1 - p.life / p.max;
        const a = Math.min(1, t * 1.8);
        const s = p.size * (0.5 + t * 0.7);
        ctx.globalAlpha = a * 0.9;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s, 0, 6.2832);
        ctx.fill();
        ctx.globalAlpha = a * 0.22;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s * 2.8, 0, 6.2832);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      if (parts.length || ambient) {
        requestAnimationFrame(tick);
      } else {
        running = false;
        last = 0;
        ctx.clearRect(0, 0, w, h);
      }
    }

    function start() {
      if (running) return;
      running = true;
      last = 0;
      requestAnimationFrame(tick);
    }

    function burst(x, y, colors, opts = {}) {
      const count = opts.count || 26;
      const speed = opts.speed || 5;
      const flat = !!opts.flat;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const v = (0.3 + Math.random() * 0.7) * speed;
        parts.push({
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 8,
          vx: flat ? (Math.random() < 0.5 ? -1 : 1) * v * 1.25 : Math.cos(ang) * v,
          vy: flat ? (Math.random() - 0.5) * speed * 0.28 - 0.6 : Math.sin(ang) * v - 1.4,
          life: 0,
          max: flat ? 380 + Math.random() * 480 : 450 + Math.random() * 650,
          size: flat ? 1.2 + Math.random() * 1.9 : 1.4 + Math.random() * 2.6,
          color: colors[(Math.random() * colors.length) | 0],
          g: flat ? 0.02 : 0.1,
          drag: flat ? 0.9 : 0.95,
        });
      }
      if (parts.length > 360) parts.splice(0, parts.length - 360);
      start();
    }

    function setAmbient(cfg) {
      if (!cfg) {
        ambient = null;
        return;
      }
      if (ambient) Object.assign(ambient, cfg);
      else ambient = { acc: 0, ...cfg };
      start();
    }

    return { burst, setAmbient, resize };
  })();

  function shockwave(x, y, size, color) {
    const ring = el('i', null, 'shockwave');
    ring.style.setProperty('--sw', color);
    ring.style.left = `${x - size / 2}px`;
    ring.style.top = `${y - size / 2}px`;
    ring.style.width = `${size}px`;
    ring.style.height = `${size}px`;
    $('fx-layer').appendChild(ring);
    setTimeout(() => ring.remove(), 540);
  }

  function flyCard(card, from, to, opts = {}) {
    const ghost = cardEl(card);
    ghost.classList.add('fly-ghost');
    ghost.style.left = `${from.left}px`;
    ghost.style.top = `${from.top}px`;
    ghost.style.setProperty('--card-w', `${from.width}px`);
    ghost.style.setProperty('--card-h', `${from.height}px`);
    $('fx-layer').appendChild(ghost);
    const fcx = from.left + from.width / 2;
    const fcy = from.top + from.height / 2;
    const tcx = to.left + to.width / 2;
    const tcy = to.top + to.height / 2;
    const dx = tcx - fcx;
    const dy = tcy - fcy;
    const scale = to.width / from.width;
    const turns = opts.turns || 1;
    const rot = (Math.random() < 0.5 ? -1 : 1) * (360 * turns + 90 + Math.random() * 140);
    const lift = -Math.min(150, Math.max(56, Math.hypot(dx, dy) * 0.4));
    const midScale = ((1 + scale) / 2) * 1.16;
    ghost.animate(
      [
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)' },
        {
          offset: 0.55,
          transform: `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.5 + lift).toFixed(1)}px) scale(${midScale.toFixed(3)}) rotate(${(rot * 0.55).toFixed(0)}deg)`,
        },
        {
          transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(0)}deg)`,
        },
      ],
      { duration: 400, easing: 'cubic-bezier(0.3, 0.05, 0.3, 1)', fill: 'forwards' }
    );
    fx.burst(fcx, fcy, CARD_FX[card.color] || CARD_FX.wild, { count: 12, speed: 3.4 });
    setTimeout(() => ghost.remove(), 430);
  }

  function slamCard(card, from, to, opts = {}) {
    const ghost = cardEl(card);
    ghost.classList.add('fly-ghost');
    ghost.style.left = `${from.left}px`;
    ghost.style.top = `${from.top}px`;
    ghost.style.setProperty('--card-w', `${from.width}px`);
    ghost.style.setProperty('--card-h', `${from.height}px`);
    $('fx-layer').appendChild(ghost);
    const fcx = from.left + from.width / 2;
    const fcy = from.top + from.height / 2;
    const tcx = to.left + to.width / 2;
    const tcy = to.top + to.height / 2;
    const dx = tcx - fcx;
    const dy = tcy - fcy;
    const scale = to.width / from.width;
    const turns = opts.turns || 1;
    const rot = (Math.random() < 0.5 ? -1 : 1) * 360 * turns;
    const lift = -Math.min(130, Math.max(44, Math.hypot(dx, dy) * 0.26));
    const midScale = ((1 + scale) / 2) * 1.28;
    ghost.animate(
      [
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', easing: 'cubic-bezier(0.2, 0.55, 0.4, 1)' },
        {
          offset: 0.48,
          transform: `translate(${(dx * 0.44).toFixed(1)}px, ${(dy * 0.44 + lift).toFixed(1)}px) scale(${midScale.toFixed(3)}) rotate(${(rot * 0.52).toFixed(0)}deg)`,
          easing: 'cubic-bezier(0.5, 0, 0.85, 0.35)',
        },
        {
          offset: 0.9,
          transform: `translate(${(dx * 0.97).toFixed(1)}px, ${(dy * 0.97).toFixed(1)}px) scale(${(scale * 1.18).toFixed(3)}) rotate(${(rot * 0.97).toFixed(0)}deg)`,
          easing: 'cubic-bezier(0.4, 0, 1, 1)',
        },
        {
          transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(0)}deg)`,
        },
      ],
      { duration: 360, fill: 'forwards' }
    );
    fx.burst(fcx, fcy, CARD_FX[card.color] || CARD_FX.wild, { count: 12, speed: 3.4 });
    setTimeout(() => ghost.remove(), 400);
  }

  function slamRing(cx, cy, cardW, card, p) {
    const color = card.color === 'wild' ? '#ffd84a' : COLOR_FX[card.color] || '#ffffff';
    const base = cardW * (1.9 + Math.min(p, 24) * 0.2);
    for (let i = 0; i < 2; i++) {
      setTimeout(() => {
        const ring = el('i', null, 'slam-ring');
        ring.style.setProperty('--sr', i === 0 ? color : '#ffffff');
        ring.style.left = `${cx}px`;
        ring.style.top = `${cy}px`;
        ring.style.width = `${base}px`;
        ring.style.height = `${base}px`;
        $('fx-layer').appendChild(ring);
        setTimeout(() => ring.remove(), 580);
      }, i * 70);
    }
  }

  function landCard(card, to, p, opts = {}) {
    const slam = opts.slam !== false;
    const cx = to.left + to.width / 2;
    const cy = to.top + to.height / 2;
    const action = card.color === 'wild' || ['skip', 'reverse', 'draw2'].includes(card.value);
    const colors = CARD_FX[card.color] || CARD_FX.wild;
    const k = Math.min(p, 30);
    if (slam) {
      slamRing(cx, cy + to.height * 0.34, to.width, card, p);
      fx.burst(cx, cy + to.height * 0.34, ['#fff6df', '#e9dcc4', '#ffffff', colors[0]], {
        count: 20 + Math.round(k * 0.9),
        speed: 4.2 + Math.sqrt(p) * 0.9,
        flat: true,
      });
      screenShake(Math.min((action ? 8 : 5) + p * 1.5, 26));
    }
    fx.burst(cx, cy, colors, {
      count: Math.round((action ? 46 : 24) * (1 + k * 0.28)),
      speed: (action ? 6.4 : 4.4) * (1 + k * 0.07),
    });
    if (action) {
      shockwave(cx, cy, to.width * (2.6 + p * 0.5), card.color === 'wild' ? '#ffd84a' : COLOR_FX[card.color]);
    }
    if (p > 0) {
      if (!slam) screenShake(Math.min(4 + p * 1.3, 26));
      stackPop(cx, cy - to.height * 0.2, p);
      fx.burst(cx, cy, ['#ff4d4f', '#ffd84a', '#ffffff'], { count: 18 + p * 7, speed: 7 + p * 0.7 });
      if (p >= 4) setTimeout(() => shockwave(cx, cy, to.width * (4.2 + p * 0.6), '#ff4d4f'), 100);
      if (p >= 8) setTimeout(() => shockwave(cx, cy, to.width * (6 + p * 0.7), '#ffd84a'), 200);
    }
  }

  let shakeTimer = null;
  function screenShake(amp) {
    const table = document.querySelector('.table');
    if (!table) return;
    table.style.setProperty('--shake', `${Math.min(amp, 26).toFixed(1)}px`);
    table.classList.remove('fx-shake');
    void table.offsetWidth;
    table.classList.add('fx-shake');
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => table.classList.remove('fx-shake'), 480);
  }

  function stackPop(x, y, pending) {
    const node = el('div', `+${pending}`, 'stack-pop');
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.fontSize = `${28 + pending * 5}px`;
    $('fx-layer').appendChild(node);
    setTimeout(() => node.remove(), 1000);
  }

  function launchConfetti() {
    const layer = $('fx-layer');
    const colors = ['#e5383b', '#f2b01e', '#2eab57', '#1c7ed6', '#ffcf33', '#ffffff', '#ff7ab8', '#7fd1ff'];
    for (let i = 0; i < 90; i++) {
      const piece = el('i', null, 'confetti');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.width = `${6 + Math.random() * 8}px`;
      piece.style.height = `${8 + Math.random() * 10}px`;
      piece.style.setProperty('--dx', `${(Math.random() - 0.5) * 260}px`);
      piece.style.setProperty('--rot', `${Math.random() * 900 - 450}deg`);
      piece.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
      piece.style.animationDelay = `${Math.random() * 0.6}s`;
      layer.appendChild(piece);
      setTimeout(() => piece.remove(), 4600);
    }
    for (let k = 0; k < 4; k++) {
      setTimeout(() => {
        fx.burst(
          window.innerWidth * (0.2 + Math.random() * 0.6),
          window.innerHeight * (0.2 + Math.random() * 0.3),
          CARD_FX.wild,
          { count: 70, speed: 8 }
        );
      }, 150 + k * 300);
    }
  }

  function stackScaleFor(pending) {
    if (pending <= 0) return 1;
    if (pending === 2) return 1.5;
    return 1 + 0.074 * pending + 0.044 * pending * pending;
  }

  window.UnoFX = {
    el,
    cardEl,
    sparkEl,
    CARD_FX,
    COLOR_FX,
    fx,
    shockwave,
    flyCard,
    slamCard,
    landCard,
    screenShake,
    stackPop,
    launchConfetti,
    stackScaleFor,
  };
})();
