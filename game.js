(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const ui = {
    level: document.querySelector('#level-value'),
    levelName: document.querySelector('#level-name'),
    score: document.querySelector('#score-value'),
    timer: document.querySelector('#timer-value'),
    sync: document.querySelector('#sync-value'),
    syncCaption: document.querySelector('#sync-caption'),
    integrity: document.querySelector('#integrity-value'),
    restart: document.querySelector('#restart-button')
  };
  const W = canvas.width;
  const H = canvas.height;
  let audioContext;
  let nextTick = 0;
  const state = {
    scene: 'START',
    level: 1,
    score: 0,
    time: 0,
    integrity: 3,
    gears: [],
    player: { x: 120, y: 450, facing: 1, invulnerable: 0 },
    door: { open: 0 },
    hazards: [],
    keys: new Set(),
    selected: 0,
    tutorialStep: 0,
    transition: 0,
    lastFrame: 0,
    elapsed: 0,
    anim: 0
  };

  function reset() {
    state.scene = 'START';
    state.level = 1;
    state.score = 0;
    state.time = 0;
    state.integrity = 3;
    state.gears = [];
    state.player.x = 120;
    state.player.y = 450;
    state.door.open = 0;
    state.tutorialStep = 0;
    state.transition = 0;
  }

  function normalizeAngle(angle) {
    return ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  }

  function setupLevel(level) {
    state.level = level;
    state.scene = level === 1 ? 'LEVEL1' : 'LEVEL2';
    state.time = level === 1 ? 180 : 150;
    state.integrity = 3;
    state.door.open = 0;
    state.player.x = 115;
    state.player.y = 465;
    state.selected = 0;
    state.gears = level === 1 ? [
      { x: 335, y: 306, radius: 49, angle: Math.PI / 3, links: [1] },
      { x: 433, y: 306, radius: 49, angle: -Math.PI / 3, links: [0, 2] },
      { x: 531, y: 306, radius: 49, angle: Math.PI / 3, links: [1] }
    ] : [
      { x: 300, y: 300, radius: 42, angle: Math.PI / 3, links: [1] },
      { x: 384, y: 300, radius: 42, angle: -Math.PI / 3, links: [0, 2] },
      { x: 468, y: 300, radius: 42, angle: Math.PI / 3, links: [1, 3] },
      { x: 552, y: 300, radius: 42, angle: -Math.PI / 3, links: [2] },
      { x: 636, y: 300, radius: 42, angle: Math.PI / 6, links: [] }
    ];
    state.hazards = level === 2 ? [
      { type: 'pendulum', x: 500, y: 112, length: 205, phase: 0 },
      { type: 'vent', x: 245, y: 490, phase: 0, period: 4.2 },
      { type: 'vent', x: 755, y: 490, phase: 2.1, period: 4.2 }
    ] : [];
    state.tutorialStep = 0;
    state.elapsed = 0;
  }

  function playSound(kind) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!audioContext) audioContext = new Audio();
    if (audioContext.state === 'suspended') audioContext.resume();
    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const settings = {
      tick: [920, .025, 'square'],
      gear: [kind === 'zap' ? 170 : 310, kind === 'zap' ? .14 : .075, 'sawtooth'],
      unlock: [kind === 'unlock' ? 520 : 310, .22, 'triangle']
    };
    const [frequency, duration, waveform] = settings[kind] || settings.gear;
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(frequency, now);
    if (kind === 'unlock') oscillator.frequency.exponentialRampToValueAtTime(980, now + duration);
    if (kind === 'zap') oscillator.frequency.exponentialRampToValueAtTime(65, now + duration);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === 'tick' ? .035 : .09, now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + .02);
  }

  function update(dt) {
    state.elapsed += dt;
    state.anim += dt;
    if (state.scene === 'TRANSITION') {
      state.transition -= dt;
      if (state.transition <= 0) setupLevel(2);
      return;
    }
    if (state.scene === 'LEVEL1' || state.scene === 'LEVEL2') {
      state.time = Math.max(0, state.time - dt);
      if (state.time <= 0 || state.integrity <= 0) state.scene = 'LOSE';
    }
    if (state.elapsed >= nextTick) {
      playSound('tick');
      nextTick = state.elapsed + 1;
    }
    const speed = 180;
    let dx = 0;
    let dy = 0;
    if (state.keys.has('ArrowLeft') || state.keys.has('a')) dx -= 1;
    if (state.keys.has('ArrowRight') || state.keys.has('d')) dx += 1;
    if (state.keys.has('ArrowUp') || state.keys.has('w')) dy -= 1;
    if (state.keys.has('ArrowDown') || state.keys.has('s')) dy += 1;
    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      state.player.x += dx / length * speed * dt;
      state.player.y += dy / length * speed * dt;
      if (dx) state.player.facing = Math.sign(dx);
      if (state.level === 1) state.tutorialStep = Math.max(state.tutorialStep, 1);
    }
    state.player.x = Math.max(54, Math.min(W - 54, state.player.x));
    state.player.y = Math.max(90, Math.min(H - 58, state.player.y));
    state.player.invulnerable = Math.max(0, state.player.invulnerable - dt);
    checkHazardCollisions();
    evaluateSynchronization(dt);
    const reachedDoor = Math.hypot(state.player.x - 880, state.player.y - 338) < 80;
    if (state.level === 1 && state.door.open >= 1 && reachedDoor && state.scene === 'LEVEL1') {
      state.score += 500;
      state.scene = 'TRANSITION';
      state.transition = 2.2;
    } else if (state.level === 2 && state.door.open >= 1 && reachedDoor && state.scene === 'LEVEL2') {
      state.score += 1000;
      state.scene = 'WIN';
    }
  }

  function checkHazardCollisions() {
    if (state.level !== 2 || state.player.invulnerable > 0) return;
    const p = state.player;
    for (const hazard of state.hazards) {
      let hit = false;
      if (hazard.type === 'pendulum') {
        const angle = Math.sin(state.elapsed * 1.15) * .63;
        const x = hazard.x + Math.sin(angle) * hazard.length;
        const y = hazard.y + Math.cos(angle) * hazard.length;
        hit = Math.hypot(p.x - x, p.y - y) < 30;
      } else {
        const phase = ((state.elapsed + hazard.phase) % hazard.period) / hazard.period;
        hit = phase > .25 && phase < .62 && Math.abs(p.x - hazard.x) < 27 && p.y > hazard.y - 46 && p.y < hazard.y + 22;
      }
      if (hit) {
        state.integrity = Math.max(0, state.integrity - 1);
        state.score = Math.max(0, state.score - 100);
        p.invulnerable = 1.35;
        const direction = Math.sign(p.x - (hazard.x || p.x)) || 1;
        p.x = Math.max(54, Math.min(W - 54, p.x + direction * 34));
        playSound('zap');
        break;
      }
    }
  }

  function evaluateSynchronization(dt) {
    state.gears.forEach((gear) => {
      const difference = Math.atan2(Math.sin(gear.angle || 0), Math.cos(gear.angle || 0));
      gear.synced = Math.abs(difference) < 0.075;
    });
    if (state.gears.length && state.gears.every((gear) => gear.synced)) {
      if (state.door.open === 0) playSound('unlock');
      if (state.level === 1) state.tutorialStep = 3;
      state.door.open = Math.min(1, state.door.open + 0.8 * dt);
    } else {
      state.door.open = Math.max(0, state.door.open - 0.25 * dt);
    }
  }

  function drawDoor() {
    const x = 850;
    const y = 245;
    const w = 88;
    const h = 186;
    ctx.fillStyle = '#090807';
    ctx.fillRect(x - 9, y - 10, w + 18, h + 18);
    ctx.fillStyle = '#704c2d';
    ctx.fillRect(x - 5, y - 6, w + 10, h + 12);
    const panelOffset = state.door.open * (w * .46);
    ctx.fillStyle = '#32251a';
    ctx.fillRect(x - panelOffset, y, w / 2, h);
    ctx.fillRect(x + w / 2 + panelOffset, y, w / 2, h);
    ctx.strokeStyle = '#c69a55';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 4 - panelOffset, y + 5, w / 2 - 4, h - 10);
    ctx.strokeRect(x + w / 2 + panelOffset, y + 5, w / 2 - 4, h - 10);
    if (state.door.open < .9) {
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, 28, 0, Math.PI * 2);
      ctx.strokeStyle = '#aa8046';
      ctx.stroke();
    }
    for (let bolt = 0; bolt < 3; bolt++) {
      const offset = state.door.open * 46;
      ctx.fillStyle = '#d7b16b';
      ctx.fillRect(x + 12 + bolt * 28 + offset, y + h / 2 - 3, 17, 6);
      ctx.fillStyle = '#f1d48b';
      ctx.beginPath();
      ctx.arc(x + 19 + bolt * 28 + offset, y + h / 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.door.open > .9) {
      ctx.fillStyle = `rgba(224, 185, 102, ${.12 + Math.sin(state.anim * 4) * .04})`;
      ctx.fillRect(x + 5, y + 5, w - 10, h - 10);
    }
  }

  function drawHazards() {
    state.hazards.forEach((hazard) => {
      if (hazard.type === 'pendulum') {
        const angle = Math.sin(state.elapsed * 1.15) * .63;
        const endX = hazard.x + Math.sin(angle) * hazard.length;
        const endY = hazard.y + Math.cos(angle) * hazard.length;
        ctx.beginPath();
        ctx.moveTo(hazard.x, hazard.y);
        ctx.lineTo(endX, endY);
        ctx.strokeStyle = '#b18a51';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(endX, endY, 20, 0, Math.PI * 2);
        ctx.fillStyle = '#43301e';
        ctx.fill();
        ctx.strokeStyle = '#d7aa5d';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(endX - 18, endY - 5);
        ctx.lineTo(endX + 18, endY + 5);
        ctx.moveTo(endX - 18, endY + 5);
        ctx.lineTo(endX + 18, endY - 5);
        ctx.strokeStyle = '#e0c58f';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hazard.x, hazard.y, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#e2bd73';
        ctx.fill();
      } else {
        const phase = ((state.elapsed + hazard.phase) % hazard.period) / hazard.period;
        const active = phase > .25 && phase < .62;
        const warning = phase > .16 && phase <= .25;
        ctx.fillStyle = '#4c3624';
        ctx.fillRect(hazard.x - 26, hazard.y, 52, 18);
        ctx.fillStyle = warning ? '#d49b4f' : '#8d693d';
        ctx.fillRect(hazard.x - 22, hazard.y + 3, 44, 8);
        if (warning) {
          ctx.fillStyle = `rgba(242, 174, 76, ${.16 + Math.sin(state.elapsed * 16) * .1})`;
          ctx.fillRect(hazard.x - 28, hazard.y - 7, 56, 16);
        }
        if (active) {
          const height = 30 + Math.sin(state.elapsed * 17 + hazard.phase) * 7;
          ctx.fillStyle = 'rgba(255, 116, 61, .38)';
          ctx.fillRect(hazard.x - 24, hazard.y - height, 48, height);
          ctx.fillStyle = 'rgba(255, 166, 82, .9)';
          ctx.fillRect(hazard.x - 12, hazard.y - height + 5, 24, height - 5);
        }
      }
    });
  }

  const tutorialSteps = [
    { title: '01 / MEET YOUR ENGINEER', text: 'Use WASD or the arrow keys to walk the vault floor.' },
    { title: '02 / TURN THE MESH', text: 'Select a clock, then tap Q / E to turn it. Linked gears move together.' },
    { title: '03 / FIND HIGH NOON', text: 'Align all three hands with their bright brass 12 o’clock notches.' },
    { title: '04 / OPEN THE VAULT', text: 'When every pin glows green, walk to the final door.' }
  ];

  function drawTutorial() {
    if (state.scene !== 'LEVEL1') return;
    const step = tutorialSteps[Math.min(state.tutorialStep, tutorialSteps.length - 1)];
    ctx.fillStyle = 'rgba(24, 18, 13, .92)';
    ctx.fillRect(54, 72, 254, 67);
    ctx.strokeStyle = '#957144';
    ctx.lineWidth = 1;
    ctx.strokeRect(54.5, 72.5, 253, 66);
    ctx.fillStyle = '#e0bd79';
    ctx.font = '10px "DM Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(step.title, 67, 94);
    ctx.fillStyle = '#c9baa1';
    ctx.font = '11px "DM Sans", sans-serif';
    ctx.fillText(step.text, 67, 116, 225);
  }

  function drawSyncPulse() {
    if (state.level !== 2 || state.gears.filter((gear) => gear.synced).length !== 4) return;
    const alpha = .55 + Math.sin(state.anim * 5) * .35;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2d27e';
    ctx.font = 'bold 10px "DM Mono", monospace';
    ctx.shadowColor = '#e5b955';
    ctx.shadowBlur = 12;
    ctx.fillText('FOUR CLOCKS IN PHASE  /  ONE MORE TO GO', W / 2, 78);
    ctx.restore();
  }

  function drawTransition() {
    if (state.scene !== 'TRANSITION') return;
    ctx.fillStyle = 'rgba(12, 9, 7, .82)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e6c576';
    ctx.font = 'bold 27px Georgia';
    ctx.fillText('FIRST LOCK RELEASED', W / 2, H / 2 - 8);
    ctx.fillStyle = '#d1bea0';
    ctx.font = '12px "DM Mono", monospace';
    ctx.fillText('THE LOWER CLOCKWORK IS WAKING…', W / 2, H / 2 + 23);
  }

  function drawStartScreen() {
    if (state.scene !== 'START') return;
    ctx.fillStyle = 'rgba(17, 12, 9, .88)';
    ctx.fillRect(38, 38, W - 76, H - 76);
    ctx.strokeStyle = '#9b7543';
    ctx.lineWidth = 1;
    ctx.strokeRect(51.5, 51.5, W - 103, H - 103);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d9ae63';
    ctx.font = '11px "DM Mono", monospace';
    ctx.fillText('A CLOCKWORK PUZZLE / FIELD RECORD 025', W / 2, 119);
    ctx.fillStyle = '#f1dfbf';
    ctx.font = 'bold 42px Georgia';
    ctx.fillText('Clockwork Doors', W / 2, 177);
    ctx.fillStyle = '#c9baa1';
    ctx.font = '14px "DM Sans", sans-serif';
    ctx.fillText('Synchronize the clock faces. Release the vault.', W / 2, 213);
    ctx.fillStyle = '#d9c8a9';
    ctx.font = '11px "DM Mono", monospace';
    ctx.fillText('LEVEL I  /  3 COUPLED CLOCKS  /  A GUIDED FIRST LOCK', W / 2, 274);
    ctx.fillText('LEVEL II  /  5 CLOCKS & MESHES  /  PENDULUMS & STEAM', W / 2, 300);
    ctx.fillStyle = '#9c8b73';
    ctx.font = '10px "DM Mono", monospace';
    ctx.fillText('WASD / ARROWS MOVE     CLICK CLOCK TO TURN CCW     Q / E ROTATE', W / 2, 365);
    ctx.fillText('RIGHT-CLICK CLOCK TO TURN CW     R RESTARTS THE CHAMBER', W / 2, 390);
    ctx.fillStyle = '#edca79';
    ctx.font = 'bold 12px "DM Mono", monospace';
    ctx.fillText('CLICK ANYWHERE OR PRESS ENTER TO WIND UP', W / 2, 461);
    ctx.fillStyle = '#927243';
    ctx.font = '10px Georgia';
    ctx.fillText('NO TWO TICKS ALIKE', W / 2, 494);
  }

  function drawEndScreen() {
    if (state.scene !== 'WIN' && state.scene !== 'LOSE') return;
    const won = state.scene === 'WIN';
    ctx.fillStyle = 'rgba(17, 12, 9, .88)';
    ctx.fillRect(38, 38, W - 76, H - 76);
    ctx.strokeStyle = won ? '#a7bd82' : '#a05f48';
    ctx.lineWidth = 1;
    ctx.strokeRect(51.5, 51.5, W - 103, H - 103);
    ctx.textAlign = 'center';
    ctx.fillStyle = won ? '#d9e3ad' : '#df9674';
    ctx.font = '11px "DM Mono", monospace';
    ctx.fillText(won ? 'BOTH VAULTS RELEASED' : 'THE CLOCKWORK FALLS SILENT', W / 2, 177);
    ctx.fillStyle = '#f1dfbf';
    ctx.font = 'bold 42px Georgia';
    ctx.fillText(won ? 'A Perfect Mechanism' : 'Time Has Run Out', W / 2, 235);
    ctx.fillStyle = '#d9c8a9';
    ctx.font = '12px "DM Mono", monospace';
    ctx.fillText(`FINAL SCORE  /  ${String(state.score).padStart(4, '0')}`, W / 2, 296);
    ctx.fillStyle = '#edca79';
    ctx.font = 'bold 12px "DM Mono", monospace';
    ctx.fillText('PRESS R OR CLICK RESTART TO PLAY AGAIN', W / 2, 375);
  }

  function updateHud() {
    const active = state.scene === 'LEVEL1' || state.scene === 'LEVEL2' || state.scene === 'TRANSITION';
    ui.level.textContent = active ? `LEVEL ${state.level}` : '—';
    ui.levelName.textContent = active ? (state.level === 1 ? 'The First Lock' : 'Pendulum Vault') : 'Awaiting entry';
    ui.score.textContent = String(state.score).padStart(4, '0');
    const seconds = Math.ceil(state.time);
    ui.timer.textContent = active ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '—:—';
    const synchronized = state.gears.filter((gear) => gear.synced).length;
    ui.sync.textContent = state.gears.length ? `${synchronized} / ${state.gears.length}` : '— / —';
    ui.syncCaption.textContent = synchronized === state.gears.length && state.gears.length ? 'ALL HANDS ALIGNED' : 'ALIGN ALL HANDS';
    ui.integrity.textContent = state.integrity > 0 ? `${'♥ '.repeat(state.integrity).trim()}${' ·'.repeat(3 - state.integrity)}` : '— · ·';
  }

  function drawPlayer() {
    const p = state.player;
    ctx.save();
    if (p.invulnerable > 0 && Math.floor(state.anim * 12) % 2 === 0) ctx.globalAlpha = .38;
    ctx.translate(p.x, p.y);
    ctx.scale(p.facing, 1);
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    ctx.ellipse(0, 18, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f4a30';
    ctx.fillRect(-10, -5, 20, 19);
    ctx.fillStyle = '#b88b51';
    ctx.fillRect(-12, -9, 24, 5);
    ctx.beginPath();
    ctx.arc(0, -16, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#d5b77f';
    ctx.fill();
    ctx.fillStyle = '#34251b';
    ctx.fillRect(-10, -21, 20, 4);
    ctx.fillRect(-7, -27, 14, 7);
    ctx.fillStyle = '#edca79';
    ctx.fillRect(2, -17, 3, 3);
    ctx.restore();
  }

  function rotateSelected(direction) {
    if (!state.gears[state.selected]) return;
    const delta = direction * Math.PI / 6;
    const visited = new Set();
    const propagate = (index, amount) => {
      if (visited.has(index)) return;
      visited.add(index);
      const gear = state.gears[index];
      gear.angle = normalizeAngle((gear.angle || 0) + amount);
      (gear.links || []).forEach((linkedIndex) => {
        const linked = state.gears[linkedIndex];
        if (linked) propagate(linkedIndex, -amount * gear.radius / linked.radius);
      });
    };
    propagate(state.selected, delta);
    if (state.level === 1) state.tutorialStep = Math.max(state.tutorialStep, 2);
    playSound('gear');
  }

  function selectGearAt(x, y) {
    let nearest = -1;
    let distance = Infinity;
    state.gears.forEach((gear, index) => {
      const gap = Math.hypot(x - gear.x, y - gear.y);
      if (gap <= gear.radius + 14 && gap < distance) {
        nearest = index;
        distance = gap;
      }
    });
    if (nearest >= 0) state.selected = nearest;
    return nearest;
  }

  function drawVault() {
    const wall = ctx.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, '#32271d');
    wall.addColorStop(1, '#1a1511');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, W, H);
    for (let x = 20; x < W; x += 80) {
      ctx.fillStyle = 'rgba(217, 171, 101, .025)';
      ctx.fillRect(x, 0, 1, H);
    }
    ctx.fillStyle = '#18130f';
    ctx.fillRect(20, 20, W - 40, H - 40);
    ctx.strokeStyle = '#8d693d';
    ctx.lineWidth = 2;
    ctx.strokeRect(29, 29, W - 58, H - 58);
    ctx.strokeStyle = 'rgba(224, 180, 110, .18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(36, 36, W - 72, H - 72);
    for (let x = 47; x < W - 45; x += 38) {
      for (const y of [47, H - 47]) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#aa8351';
        ctx.fill();
      }
    }
    ctx.fillStyle = '#49331f';
    ctx.fillRect(45, 547, W - 90, 2);
    for (let x = 60; x < W - 60; x += 42) {
      ctx.fillStyle = 'rgba(222, 169, 91, .08)';
      ctx.fillRect(x, 550, 20, 2);
    }
  }

  function drawGear(gear) {
    const teeth = 12;
    const outer = gear.radius;
    const root = outer * 0.83;
    ctx.save();
    ctx.translate(gear.x, gear.y);
    if (state.gears[state.selected] === gear) {
      ctx.beginPath();
      ctx.arc(0, 0, outer + 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#edca79';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (gear.synced) {
      ctx.beginPath();
      ctx.arc(0, 0, outer + 8, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(170, 214, 143, .75)';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#a8d58b';
      ctx.shadowBlur = 15;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.rotate(gear.angle || 0);
    ctx.beginPath();
    for (let i = 0; i < teeth * 4; i++) {
      const radius = i % 4 < 2 ? outer : root;
      const angle = i * Math.PI / (teeth * 2);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const metal = ctx.createLinearGradient(-outer, -outer, outer, outer);
    metal.addColorStop(0, '#d7ad64');
    metal.addColorStop(.48, '#826039');
    metal.addColorStop(1, '#3c2b1c');
    ctx.fillStyle = metal;
    ctx.strokeStyle = '#e0bd79';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, root * .7, 0, Math.PI * 2);
    const dialRadius = root * .68;
    ctx.fillStyle = '#d9c89f';
    ctx.fill();
    ctx.strokeStyle = '#3c2b1c';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let mark = 0; mark < 12; mark++) {
      const angle = mark * Math.PI / 6 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * dialRadius * .78, Math.sin(angle) * dialRadius * .78);
      ctx.lineTo(Math.cos(angle) * dialRadius * .91, Math.sin(angle) * dialRadius * .91);
      ctx.strokeStyle = '#543e26';
      ctx.lineWidth = mark % 3 === 0 ? 2 : 1;
      ctx.stroke();
      ctx.fillStyle = '#49361f';
      ctx.font = `bold ${Math.max(7, dialRadius * .17)}px Georgia`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(mark || 12), Math.cos(angle) * dialRadius * .68, Math.sin(angle) * dialRadius * .68);
    }
    ctx.beginPath();
    ctx.moveTo(0, -dialRadius * .88);
    ctx.lineTo(0, -dialRadius * .63);
    ctx.strokeStyle = '#f6d487';
    ctx.lineWidth = 4;
    ctx.stroke();
    const handAngle = (gear.angle || 0) - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(handAngle) * dialRadius * .5, Math.sin(handAngle) * dialRadius * .5);
    ctx.strokeStyle = '#762f24';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#452d1d';
    ctx.fill();
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    updateHud();
    drawVault();
    drawDoor();
    drawHazards();
    state.gears.forEach(drawGear);
    drawSyncPulse();
    drawPlayer();
    drawTutorial();
    drawTransition();
    drawStartScreen();
    drawEndScreen();
  }

  window.addEventListener('keydown', (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(key)) event.preventDefault();
    if (state.scene === 'START' && (key === 'Enter' || key === ' ')) {
      setupLevel(1);
      playSound('unlock');
    }
    if (key === 'r') reset();
    if (!event.repeat && key === 'q') rotateSelected(-1);
    if (!event.repeat && key === 'e') rotateSelected(1);
    state.keys.add(key);
  });
  window.addEventListener('keyup', (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    state.keys.delete(key);
  });
  window.addEventListener('blur', () => state.keys.clear());
  canvas.addEventListener('click', (event) => {
    if (state.scene === 'START') {
      setupLevel(1);
      playSound('unlock');
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    const index = selectGearAt((event.clientX - bounds.left) * W / bounds.width, (event.clientY - bounds.top) * H / bounds.height);
    if (index >= 0) rotateSelected(-1);
    else playSound('gear');
  });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    playSound('gear');
    const bounds = canvas.getBoundingClientRect();
    const index = selectGearAt((event.clientX - bounds.left) * W / bounds.width, (event.clientY - bounds.top) * H / bounds.height);
    if (index >= 0) rotateSelected(1);
  });

  function frame(timestamp) {
    const dt = Math.min((timestamp - (state.lastFrame || timestamp)) / 1000, 0.05);
    state.lastFrame = timestamp;
    if (state.scene !== 'START' && state.scene !== 'WIN' && state.scene !== 'LOSE') update(dt);
    render();
    requestAnimationFrame(frame);
  }

  ui.restart.addEventListener('click', reset);
  requestAnimationFrame(frame);
})();
