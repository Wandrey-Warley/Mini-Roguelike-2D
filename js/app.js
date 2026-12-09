/* ============================================================================
   Masmorra do Aventureiro — mini roguelike 2D
   Canvas 2D + JavaScript puro (sem dependências). Comentários em português.
   Autor do projeto: Wandrey Warley (portfólio)

   Como funciona, em resumo:
   - O mapa é gerado proceduralmente a cada nível: salas retangulares
     ligadas por corredores em "L". Tudo é chão (0) ou parede (1).
   - O jogador se move com WASD/setas (ou joystick no celular), ataca com
     Espaço/clique (ou botão ⚔️) e precisa derrotar todos os inimigos
     para avançar. A cada nível, mais inimigos e mais rápidos.
   - Itens: 🪙 moeda (+10 pontos), ❤️ coração (+25 de vida),
     💪 poder (dano dobrado por 10 s).
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- Constantes ---------------- */
  var TILE = 32;          // tamanho do tile em pixels
  var MAP_W = 48;         // mapa em tiles (largura)
  var MAP_H = 36;         // mapa em tiles (altura)
  var WALL = 1, FLOOR = 0;

  // Tipos de inimigo: vida, velocidade, dano de contato, raio, cor e pontos.
  var ENEMY_TYPES = {
    slime:    { hp: 30, speed: 55,  dmg: 8,  r: 13, color: '#4ade80', score: 20 },
    bat:      { hp: 20, speed: 110, dmg: 6,  r: 11, color: '#c084fc', score: 30 },
    skeleton: { hp: 55, speed: 72,  dmg: 12, r: 13, color: '#e7e5e4', score: 50 }
  };

  /* ---------------- Estado do jogo ---------------- */
  var state = 'menu'; // menu | playing | paused | levelclear | gameover
  var level = 1, score = 0, kills = 0;
  var best = 0;
  try { best = parseInt(localStorage.getItem('roguelike-best') || '0', 10) || 0; } catch (e) { best = 0; }

  var map = [];        // grade MAP_H x MAP_W de WALL/FLOOR
  var rooms = [];      // salas geradas {x, y, w, h, cx, cy}
  var enemies = [];    // {type, x, y, hp, maxHp, speed, dmg, r, color, score, hitFlash, touchCd}
  var items = [];      // {kind: 'coin'|'heart'|'power', x, y, bob}
  var particles = [];  // {x, y, vx, vy, life, maxLife, color, size}
  var floaters = [];   // textos flutuantes "+10", "-8"...

  var player = {
    x: 0, y: 0, r: 13, hp: 100, maxHp: 100,
    speed: 175, facing: 0, damage: 25,
    attackCd: 0, swing: 0, invulnUntil: 0, powerUntil: 0
  };

  var camera = { x: 0, y: 0 };
  var shake = 0;                 // tremor da câmera ao levar dano
  var levelClearTimer = -1;      // contagem para mostrar "nível completo"
  var keys = {};                 // teclas pressionadas
  var joy = { active: false, dx: 0, dy: 0 }; // joystick virtual
  var muted = false;
  var audioCtx = null;

  /* ---------------- Elementos do DOM ---------------- */
  var canvas = document.getElementById('game');
  var ctx = canvas ? canvas.getContext('2d') : null;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- Utilidades ---------------- */
  function rand(min, max) { return min + Math.random() * (max - min); }
  function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function dist(x1, y1, x2, y2) { var dx = x2 - x1, dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); }
  // Variação determinística por tile (para o chão não ficar todo igual).
  function hash2(x, y) { var h = (x * 374761393 + y * 668265263) ^ 0x5bf03635; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; }

  /* ---------------- Áudio (WebAudio, sons sintetizados) ---------------- */
  function beep(freq, dur, type, vol) {
    if (muted) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.06, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* sem áudio: o jogo continua normalmente */ }
  }
  function sfx(name) {
    if (name === 'hit') beep(180, 0.08, 'square', 0.07);
    else if (name === 'kill') { beep(320, 0.1, 'square', 0.07); setTimeout(function () { beep(520, 0.14, 'square', 0.07); }, 70); }
    else if (name === 'coin') beep(880, 0.09, 'sine', 0.08);
    else if (name === 'heart') beep(660, 0.15, 'sine', 0.08);
    else if (name === 'hurt') beep(110, 0.18, 'sawtooth', 0.09);
    else if (name === 'power') { beep(440, 0.1, 'triangle', 0.08); setTimeout(function () { beep(660, 0.12, 'triangle', 0.08); }, 90); }
    else if (name === 'level') { [523, 659, 784].forEach(function (f, i) { setTimeout(function () { beep(f, 0.16, 'triangle', 0.08); }, i * 110); }); }
  }

  /* ---------------- Geração procedural do mapa ---------------- */
  // Cria grade cheia de paredes, escava salas e corredores. Retorna {map, rooms}.
  function generateMap() {
    var grid = [];
    var y, x;
    for (y = 0; y < MAP_H; y++) { grid.push([]); for (x = 0; x < MAP_W; x++) grid[y].push(WALL); }

    var list = [];
    var tries = 0;
    while (list.length < 8 && tries < 200) {
      tries++;
      var w = randInt(5, 10), h = randInt(4, 8);
      var rx = randInt(1, MAP_W - w - 1), ry = randInt(1, MAP_H - h - 1);
      var ok = true;
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (rx < r.x + r.w + 1 && rx + w + 1 > r.x && ry < r.y + r.h + 1 && ry + h + 1 > r.y) { ok = false; break; }
      }
      if (!ok) continue;
      // Escava a sala.
      for (y = ry; y < ry + h; y++) for (x = rx; x < rx + w; x++) grid[y][x] = FLOOR;
      list.push({ x: rx, y: ry, w: w, h: h, cx: rx + Math.floor(w / 2), cy: ry + Math.floor(h / 2) });
    }
    // Garante pelo menos 2 salas (fallback improvável, mas seguro).
    if (list.length < 2) return generateMap();

    // Liga os centros das salas em sequência com corredores em "L".
    for (var c = 1; c < list.length; c++) carveCorridor(grid, list[c - 1], list[c]);
    return { map: grid, rooms: list };
  }

  function carveCorridor(grid, a, b) {
    var x = a.cx, y = a.cy;
    while (x !== b.cx) { grid[y][x] = FLOOR; x += (b.cx > x ? 1 : -1); }
    while (y !== b.cy) { grid[y][x] = FLOOR; y += (b.cy > y ? 1 : -1); }
    grid[y][x] = FLOOR;
  }

  // BFS: confere se todo o chão é alcançável a partir de (sx, sy).
  function isConnected(grid, sx, sy) {
    var seen = [], y, x;
    for (y = 0; y < MAP_H; y++) { seen.push([]); for (x = 0; x < MAP_W; x++) seen[y].push(false); }
    var q = [[sx, sy]]; seen[sy][sx] = true;
    var total = 0, reached = 0;
    for (y = 0; y < MAP_H; y++) for (x = 0; x < MAP_W; x++) if (grid[y][x] === FLOOR) total++;
    while (q.length) {
      var cur = q.shift(); reached++;
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var i = 0; i < 4; i++) {
        var nx = cur[0] + dirs[i][0], ny = cur[1] + dirs[i][1];
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        if (grid[ny][nx] === FLOOR && !seen[ny][nx]) { seen[ny][nx] = true; q.push([nx, ny]); }
      }
    }
    return reached === total;
  }

  function randomFloorTile(minDistFromPlayer) {
    for (var tries = 0; tries < 300; tries++) {
      var r = rooms[randInt(0, rooms.length - 1)];
      var tx = randInt(r.x, r.x + r.w - 1), ty = randInt(r.y, r.y + r.h - 1);
      if (map[ty][tx] !== FLOOR) continue;
      var px = (tx + 0.5) * TILE, py = (ty + 0.5) * TILE;
      if (minDistFromPlayer && dist(px, py, player.x, player.y) < minDistFromPlayer) continue;
      return { tx: tx, ty: ty, x: px, y: py };
    }
    // Fallback: procura qualquer tile de chão longe do jogador (não devolve
    // o centro da sala 0, que pode estar em cima do jogador).
    for (var ri = 0; ri < rooms.length; ri++) {
      var rr = rooms[ri];
      for (var fy = rr.y; fy < rr.y + rr.h; fy++) {
        for (var fx = rr.x; fx < rr.x + rr.w; fx++) {
          if (map[fy][fx] !== FLOOR) continue;
          var qx = (fx + 0.5) * TILE, qy = (fy + 0.5) * TILE;
          if (!minDistFromPlayer || dist(qx, qy, player.x, player.y) >= minDistFromPlayer) {
            return { tx: fx, ty: fy, x: qx, y: qy };
          }
        }
      }
    }
    return { tx: rooms[0].cx, ty: rooms[0].cy, x: (rooms[0].cx + 0.5) * TILE, y: (rooms[0].cy + 0.5) * TILE };
  }

  /* ---------------- Colisão com paredes ---------------- */
  function tileAtPixel(px, py) {
    var tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return WALL;
    return map[ty][tx];
  }
  // O círculo (x, y, r) encosta em alguma parede?
  function collides(x, y, r) {
    var x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    var y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        var wall = (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) ? WALL : map[ty][tx];
        if (wall !== WALL) continue;
        // Interseção círculo x retângulo do tile.
        var cx = clamp(x, tx * TILE, tx * TILE + TILE);
        var cy = clamp(y, ty * TILE, ty * TILE + TILE);
        var dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
    return false;
  }

  /* ---------------- Inimigos e itens ---------------- */
  function makeEnemy(type, x, y) {
    var t = ENEMY_TYPES[type];
    return { type: type, x: x, y: y, hp: t.hp, maxHp: t.hp, speed: t.speed, dmg: t.dmg, r: t.r, color: t.color, score: t.score, hitFlash: 0, touchCd: 0 };
  }

  function spawnEnemies(count) {
    var types = level < 2 ? ['slime', 'bat'] : ['slime', 'bat', 'skeleton'];
    for (var i = 0; i < count; i++) {
      var spot = randomFloorTile(220);
      var type = types[randInt(0, types.length - 1)];
      var e = makeEnemy(type, spot.x, spot.y);
      // Dificuldade crescente: +8% de vida e +4% de velocidade por nível.
      e.hp = e.maxHp = Math.round(e.hp * (1 + 0.08 * (level - 1)));
      e.speed = Math.round(e.speed * (1 + 0.04 * (level - 1)));
      enemies.push(e);
    }
  }

  function spawnItems() {
    var kinds = ['coin', 'coin', 'coin', 'coin', 'heart', 'heart', 'power'];
    for (var i = 0; i < 9; i++) {
      var spot = randomFloorTile(120);
      items.push({ kind: kinds[i % kinds.length], x: spot.x, y: spot.y, bob: rand(0, 6.28) });
    }
  }

  /* ---------------- Nível / início / fim ---------------- */
  function startLevel(n) {
    level = n;
    var gen = generateMap();
    map = gen.map; rooms = gen.rooms;
    enemies = []; items = []; particles = []; floaters = [];
    levelClearTimer = -1;

    // Jogador nasce no centro da primeira sala, com a vida que tinha.
    player.x = (rooms[0].cx + 0.5) * TILE;
    player.y = (rooms[0].cy + 0.5) * TILE;
    player.invulnUntil = 0; player.powerUntil = 0; player.attackCd = 0; player.swing = 0;

    spawnEnemies(Math.min(5 + n * 2, 20));
    spawnItems();
    updateHUD();
  }

  function startGame() {
    score = 0; kills = 0;
    player.hp = player.maxHp; player.damage = 25;
    startLevel(1);
    state = 'playing';
    showOnly(null);
    toast('Nível 1 — derrote todos os inimigos!');
    sfx('level');
  }

  function gameOver() {
    state = 'gameover';
    if (score > best) { best = score; try { localStorage.setItem('roguelike-best', String(best)); } catch (e) {} }
    $('gameover-summary').textContent = 'Você chegou ao nível ' + level + ' com ' + score + ' pontos e ' + kills + ' inimigos derrotados.';
    $('best-score').textContent = '🏆 Recorde: ' + best + ' pontos';
    showOnly('gameover-screen');
  }

  function showOnly(id) {
    ['menu-screen', 'level-screen', 'gameover-screen'].forEach(function (s) {
      $(s).classList.toggle('hidden', s !== id);
    });
  }

  /* ---------------- HUD e mensagens ---------------- */
  function updateHUD() {
    $('score').textContent = score;
    $('level').textContent = level;
    $('kills').textContent = kills;
    $('enemies-left').textContent = enemies.length;
    $('hp-text').textContent = Math.max(0, Math.ceil(player.hp)) + ' / ' + player.maxHp;
    var fill = $('hp-fill');
    fill.style.width = clamp(player.hp / player.maxHp * 100, 0, 100) + '%';
    fill.classList.toggle('low', player.hp < player.maxHp * 0.3);
    var powered = performance.now() < player.powerUntil;
    $('powerup-badge').classList.toggle('hidden', !powered);
    if (powered) $('powerup-time').textContent = Math.ceil((player.powerUntil - performance.now()) / 1000) + 's';
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------------- Partículas e textos flutuantes ---------------- */
  function burst(x, y, color, n, speed) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
      particles.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, maxLife: 0.5, color: color, size: rand(2, 5) });
    }
  }
  function floater(x, y, text, color) {
    floaters.push({ x: x, y: y, text: text, color: color, life: 0.9, maxLife: 0.9 });
  }

  /* ---------------- Combate ---------------- */
  function attack() {
    if (state !== 'playing' || player.attackCd > 0) return;
    player.attackCd = 0.35;      // tempo entre golpes
    player.swing = 0.22;         // duração da animação do golpe
    var dmg = player.damage * (performance.now() < player.powerUntil ? 2 : 1);
    var range = 58, hitAny = false;
    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      var d = dist(player.x, player.y, e.x, e.y);
      if (d > range + e.r) continue;
      var ang = Math.atan2(e.y - player.y, e.x - player.x);
      var diff = Math.abs(((ang - player.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (diff > 1.2) continue; // fora do arco do golpe
      hitAny = true;
      e.hp -= dmg; e.hitFlash = 0.15;
      // Empurrão para trás.
      var kx = Math.cos(ang) * 26, ky = Math.sin(ang) * 26;
      if (!collides(e.x + kx, e.y + ky, e.r)) { e.x += kx; e.y += ky; }
      burst(e.x, e.y, '#ffd75e', 6, 120);
      floater(e.x, e.y - 18, '-' + dmg, '#ffd75e');
      if (e.hp <= 0) {
        burst(e.x, e.y, e.color, 16, 180);
        score += e.score; kills++;
        floater(e.x, e.y, '+' + e.score, '#4ade80');
        enemies.splice(i, 1);
        sfx('kill');
      }
    }
    if (hitAny) sfx('hit');
    updateHUD();
  }

  function damagePlayer(amount, fromX, fromY) {
    var now = performance.now();
    if (now < player.invulnUntil || state !== 'playing') return;
    player.hp -= amount;
    player.invulnUntil = now + 800; // 0,8 s de invulnerabilidade
    shake = 8;
    burst(player.x, player.y, '#ef4444', 10, 140);
    floater(player.x, player.y - 20, '-' + amount, '#ef4444');
    sfx('hurt');
    if (player.hp <= 0) { player.hp = 0; updateHUD(); gameOver(); }
    updateHUD();
  }

  /* ---------------- Atualização (lógica por frame) ---------------- */
  function update(dt) {
    var now = performance.now();

    // --- Movimento do jogador (teclado + joystick) ---
    var mx = 0, my = 0;
    if (keys['arrowup'] || keys['w']) my -= 1;
    if (keys['arrowdown'] || keys['s']) my += 1;
    if (keys['arrowleft'] || keys['a']) mx -= 1;
    if (keys['arrowright'] || keys['d']) mx += 1;
    if (joy.active) { mx += joy.dx; my += joy.dy; }
    var len = Math.sqrt(mx * mx + my * my);
    if (len > 1) { mx /= len; my /= len; }
    if (len > 0.1) {
      player.facing = Math.atan2(my, mx);
      var sp = player.speed * (now < player.powerUntil ? 1.15 : 1);
      var nx = player.x + mx * sp * dt, ny = player.y + my * sp * dt;
      if (!collides(nx, player.y, player.r)) player.x = nx;
      if (!collides(player.x, ny, player.r)) player.y = ny;
    }

    if (player.attackCd > 0) player.attackCd -= dt;
    if (player.swing > 0) player.swing -= dt;

    // --- Inimigos: perseguem o jogador ---
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.touchCd > 0) e.touchCd -= dt;
      var d = dist(e.x, e.y, player.x, player.y);
      if (d > 0.5) {
        var ex = (player.x - e.x) / d, ey = (player.y - e.y) / d;
        var step = e.speed * dt;
        // Tenta andar em diagonal; se bater na parede, tenta só um eixo.
        if (!collides(e.x + ex * step, e.y + ey * step, e.r)) { e.x += ex * step; e.y += ey * step; }
        else if (!collides(e.x + ex * step, e.y, e.r)) { e.x += ex * step; }
        else if (!collides(e.x, e.y + ey * step, e.r)) { e.y += ey * step; }
      }
      // Dano de contato (com intervalo por inimigo). Recalcula a distância
      // depois do movimento: usar o valor de antes do movimento atrasava o
      // dano em um frame e podia deixar o inimigo "dentro" do jogador sem dano.
      d = dist(e.x, e.y, player.x, player.y);
      if (d < e.r + player.r + 2 && e.touchCd <= 0) {
        e.touchCd = 0.9;
        damagePlayer(e.dmg, e.x, e.y);
      }
    }
    // Separa inimigos que se sobrepõem (evita que virem um só bloco).
    for (var a = 0; a < enemies.length; a++) {
      for (var b = a + 1; b < enemies.length; b++) {
        var ea = enemies[a], eb = enemies[b];
        var dd = dist(ea.x, ea.y, eb.x, eb.y), min = ea.r + eb.r;
        if (dd < min) {
          var push = (min - dd) / 2;
          // Exatamente sobrepostos (dd ~ 0): sem direção definida; empurra
          // na horizontal para os dois se separarem em vez de ficarem presos.
          var ux = dd > 0.01 ? (eb.x - ea.x) / dd : 1, uy = dd > 0.01 ? (eb.y - ea.y) / dd : 0;
          if (!collides(ea.x - ux * push, ea.y - uy * push, ea.r)) { ea.x -= ux * push; ea.y -= uy * push; }
          if (!collides(eb.x + ux * push, eb.y + uy * push, eb.r)) { eb.x += ux * push; eb.y += uy * push; }
        }
      }
    }

    // --- Itens: coleta por proximidade ---
    for (var j = items.length - 1; j >= 0; j--) {
      var it = items[j];
      it.bob += dt * 3;
      if (dist(it.x, it.y, player.x, player.y) < player.r + 14) {
        if (it.kind === 'coin') { score += 10; floater(it.x, it.y - 14, '+10', '#ffd75e'); burst(it.x, it.y, '#ffd75e', 8, 100); sfx('coin'); }
        else if (it.kind === 'heart') { player.hp = Math.min(player.maxHp, player.hp + 25); floater(it.x, it.y - 14, '+25 ❤', '#f87171'); burst(it.x, it.y, '#f87171', 8, 100); sfx('heart'); }
        else if (it.kind === 'power') { player.powerUntil = now + 10000; floater(it.x, it.y - 14, 'PODER x2!', '#c084fc'); burst(it.x, it.y, '#c084fc', 12, 130); sfx('power'); }
        items.splice(j, 1);
        updateHUD();
      }
    }

    // --- Partículas e textos ---
    for (var p = particles.length - 1; p >= 0; p--) {
      var pt = particles[p];
      pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.92; pt.vy *= 0.92;
      if (pt.life <= 0) particles.splice(p, 1);
    }
    for (var f = floaters.length - 1; f >= 0; f--) {
      floaters[f].life -= dt; floaters[f].y -= 28 * dt;
      if (floaters[f].life <= 0) floaters.splice(f, 1);
    }

    // --- Câmera segue o jogador (com tremor ao levar dano) ---
    var vw = canvas.width, vh = canvas.height;
    camera.x = clamp(player.x - vw / 2, 0, Math.max(0, MAP_W * TILE - vw));
    camera.y = clamp(player.y - vh / 2, 0, Math.max(0, MAP_H * TILE - vh));
    if (shake > 0) shake = Math.max(0, shake - dt * 30);

    // --- Nível completo: todos os inimigos derrotados ---
    if (enemies.length === 0 && state === 'playing') {
      if (levelClearTimer < 0) levelClearTimer = 1.0;
      levelClearTimer -= dt;
      if (levelClearTimer <= 0) {
        state = 'levelclear';
        $('level-summary').textContent = 'Nível ' + level + ' limpo! Pontos: ' + score + ' · Inimigos derrotados: ' + kills;
        showOnly('level-screen');
        sfx('level');
      }
    }
    updateHUD();
  }

  /* ---------------- Desenho ---------------- */
  function draw() {
    if (!ctx) return;
    var vw = canvas.width, vh = canvas.height;
    var shx = shake > 0 ? rand(-shake, shake) : 0, shy = shake > 0 ? rand(-shake, shake) : 0;

    ctx.fillStyle = '#0b0b14';
    ctx.fillRect(0, 0, vw, vh);
    ctx.save();
    ctx.translate(-camera.x + shx, -camera.y + shy);

    // Tiles visíveis.
    var x0 = Math.max(0, Math.floor(camera.x / TILE)), x1 = Math.min(MAP_W - 1, Math.ceil((camera.x + vw) / TILE));
    var y0 = Math.max(0, Math.floor(camera.y / TILE)), y1 = Math.min(MAP_H - 1, Math.ceil((camera.y + vh) / TILE));
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        var px = tx * TILE, py = ty * TILE, h = hash2(tx, ty);
        if (map[ty][tx] === WALL) {
          ctx.fillStyle = h > 0.5 ? '#2e2a3d' : '#272335';
          ctx.fillRect(px, py, TILE, TILE);
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fillRect(px, py, TILE, 4);
        } else {
          ctx.fillStyle = h > 0.66 ? '#3a3348' : (h > 0.33 ? '#37324a' : '#332e44');
          ctx.fillRect(px, py, TILE, TILE);
          ctx.strokeStyle = 'rgba(0,0,0,0.18)';
          ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
        }
      }
    }

    // Itens (com leve flutuação).
    for (var i = 0; i < items.length; i++) {
      var it = items[i], bobY = Math.sin(it.bob) * 3;
      if (it.kind === 'coin') {
        ctx.fillStyle = '#ffd75e';
        ctx.beginPath(); ctx.arc(it.x, it.y + bobY, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b8860b';
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('$', it.x, it.y + bobY + 0.5);
      } else if (it.kind === 'heart') {
        ctx.fillStyle = '#ef4444';
        ctx.font = '18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('❤', it.x, it.y + bobY);
      } else {
        ctx.fillStyle = '#c084fc';
        ctx.font = '18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('💪', it.x, it.y + bobY);
      }
    }

    // Inimigos (com barra de vida quando feridos).
    for (var e = 0; e < enemies.length; e++) {
      var en = enemies[e];
      ctx.fillStyle = en.hitFlash > 0 ? '#ffffff' : en.color;
      ctx.beginPath(); ctx.arc(en.x, en.y, en.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.arc(en.x - 4, en.y - 3, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(en.x + 4, en.y - 3, 2.2, 0, Math.PI * 2); ctx.fill();
      if (en.hp < en.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(en.x - 14, en.y - en.r - 9, 28, 4);
        ctx.fillStyle = '#4ade80'; ctx.fillRect(en.x - 14, en.y - en.r - 9, 28 * (en.hp / en.maxHp), 4);
      }
    }

    // Jogador (cavaleiro dourado; pisca durante a invulnerabilidade).
    var blink = performance.now() < player.invulnUntil && Math.floor(performance.now() / 90) % 2 === 0;
    if (!blink) {
      ctx.fillStyle = '#f5b942';
      ctx.beginPath(); ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7c4a12';
      ctx.beginPath(); ctx.arc(player.x, player.y - 4, 3, 0, Math.PI * 2); ctx.fill(); // elmo
      ctx.fillStyle = '#241a00';
      ctx.beginPath(); ctx.arc(player.x + Math.cos(player.facing) * 5, player.y + Math.sin(player.facing) * 5, 3, 0, Math.PI * 2); ctx.fill();
    }
    // Arco do golpe.
    if (player.swing > 0) {
      ctx.strokeStyle = 'rgba(255, 215, 94, 0.9)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(player.x, player.y, 44, player.facing - 1.1, player.facing + 1.1);
      ctx.stroke();
    }

    // Partículas e textos flutuantes.
    for (var p = 0; p < particles.length; p++) {
      var pt = particles[p];
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
    for (var f = 0; f < floaters.length; f++) {
      var fl = floaters[f];
      ctx.globalAlpha = clamp(fl.life / fl.maxLife, 0, 1);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    drawMinimap(vw, vh);
  }

  // Minimapa no canto superior direito, abaixo do HUD.
  function drawMinimap(vw, vh) {
    var scale = 3, mw = MAP_W * scale, mh = MAP_H * scale;
    var mx = vw - mw - 12, my = vw < 640 ? 86 : 64; // em telas pequenas o HUD ocupa 2 linhas
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
    for (var ty = 0; ty < MAP_H; ty++) {
      for (var tx = 0; tx < MAP_W; tx++) {
        if (map[ty] && map[ty][tx] === FLOOR) { ctx.fillStyle = '#6b6480'; ctx.fillRect(mx + tx * scale, my + ty * scale, scale, scale); }
      }
    }
    ctx.fillStyle = '#ef4444';
    for (var i = 0; i < enemies.length; i++) ctx.fillRect(mx + enemies[i].x / TILE * scale - 1, my + enemies[i].y / TILE * scale - 1, 3, 3);
    ctx.fillStyle = '#ffd75e';
    ctx.beginPath(); ctx.arc(mx + player.x / TILE * scale, my + player.y / TILE * scale, 3, 0, Math.PI * 2); ctx.fill();
  }

  /* ---------------- Loop principal ---------------- */
  var lastTime = 0;
  function loop(t) {
    var dt = Math.min(0.05, (t - lastTime) / 1000 || 0.016);
    lastTime = t;
    if (state === 'playing') update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  /* ---------------- Entradas: teclado, mouse, toque ---------------- */
  function resize() {
    if (!canvas) return;
    canvas.width = canvas.clientWidth || window.innerWidth;
    canvas.height = canvas.clientHeight || window.innerHeight;
  }

  function bindInputs() {
    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      keys[k] = true;
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
      if (k === ' ') attack();
      if (k === 'p') togglePause();
      if (k === 'enter') {
        if (state === 'menu' || state === 'gameover') startGame();
        else if (state === 'levelclear') nextLevel();
      }
    });
    window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });

    // Clique no canvas ataca na direção do mouse.
    canvas.addEventListener('mousedown', function (e) {
      if (state !== 'playing') return;
      var rect = canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left + camera.x, my = e.clientY - rect.top + camera.y;
      player.facing = Math.atan2(my - player.y, mx - player.x);
      attack();
    });

    $('start-btn').addEventListener('click', startGame);
    $('restart-btn').addEventListener('click', startGame);
    $('next-level-btn').addEventListener('click', nextLevel);
    $('pause-btn').addEventListener('click', togglePause);
    $('mute-btn').addEventListener('click', function () {
      muted = !muted;
      $('mute-btn').textContent = muted ? '🔇' : '🔊';
    });

    // Joystick virtual (toque).
    if ('ontouchstart' in window) document.body.classList.add('touch');
    var joyEl = $('joystick'), knob = $('joystick-knob'), joyId = null;
    function joyMove(e) {
      var rect = joyEl.getBoundingClientRect();
      var cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      var dx = (e.clientX - cx) / (rect.width / 2), dy = (e.clientY - cy) / (rect.height / 2);
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len > 1) { dx /= len; dy /= len; }
      joy.dx = dx; joy.dy = dy;
      knob.style.transform = 'translate(' + (dx * 34) + 'px,' + (dy * 34) + 'px)';
    }
    joyEl.addEventListener('pointerdown', function (e) { joyId = e.pointerId; joy.active = true; joyEl.setPointerCapture(joyId); joyMove(e); e.preventDefault(); });
    joyEl.addEventListener('pointermove', function (e) { if (e.pointerId === joyId) joyMove(e); });
    function joyEnd(e) { if (e.pointerId === joyId) { joyId = null; joy.active = false; joy.dx = 0; joy.dy = 0; knob.style.transform = ''; } }
    joyEl.addEventListener('pointerup', joyEnd);
    joyEl.addEventListener('pointercancel', joyEnd);
    $('attack-btn').addEventListener('pointerdown', function (e) { e.preventDefault(); attack(); });

    window.addEventListener('resize', resize);
  }

  function togglePause() {
    if (state === 'playing') { state = 'paused'; toast('⏸️ Pausado — pressione P para continuar'); }
    else if (state === 'paused') { state = 'playing'; toast('▶ Continuando...'); }
  }

  function nextLevel() {
    startLevel(level + 1);
    state = 'playing';
    showOnly(null);
    toast('Nível ' + level + ' — mais inimigos, mais fortes!');
  }

  /* ---------------- Inicialização ---------------- */
  function init() {
    if (!canvas || !ctx) return; // sem canvas (ex.: teste em Node), não inicia o loop
    resize();
    bindInputs();
    startLevel(1); // mapa de fundo atrás do menu
    state = 'menu';
    showOnly('menu-screen');
    requestAnimationFrame(loop);
  }

  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* ---------------- Exposto para testes (Node/jsdom) ---------------- */
  if (typeof window !== 'undefined') {
    window.__roguelikeTest = {
      generateMap: generateMap, isConnected: isConnected, collides: collides,
      makeEnemy: makeEnemy, ENEMY_TYPES: ENEMY_TYPES,
      getState: function () { return { state: state, level: level, score: score, map: map, rooms: rooms, enemies: enemies, items: items, player: player }; },
      setMap: function (m, r) { map = m; rooms = r; },
      startLevel: startLevel, startGame: startGame, attack: attack, update: update,
      draw: draw, togglePause: togglePause, nextLevel: nextLevel, damagePlayer: damagePlayer
    };
  }
})();
