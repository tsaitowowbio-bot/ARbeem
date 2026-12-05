'use strict';
// ---- 詠唱で出る生き物 ----
// 絵（画像）は使わない。竜・鳥・狼・魚は、3D モデルから作ったポリゴン（models.js）を、面と稜線で描く（mesh.js）。
// 蛇と玉は、節をつないだ体で描く。どれにも、属性の気配（粒・ゆらぎ）を重ねる。
// 見せ方：中は淡く透かし、ふちを明るくして形を読ませる（白く塗りつぶさない）。体の下とまわりを少し暗くして、うしろの魔法陣の線から浮かせる。
// 位置と姿勢：flight.js の立体の道すじで決める。体の節は、頭が通ったあとを時間でさかのぼってたどり、光の尾になる。
// 姿から光へ：ポリゴンの姿は、飛行の中ほどで、うしろから光にほどけ、終わりは光の玉（頭）と光の尾だけになって、加速して的へ。
//             命中は、的に吸いこまれて弾ける。はずれは、止まらずに通りぬけて、小さく遠ざかって消える。
// 時間：すべて演出の時計（引数の t）で動く。時計が止まっている間は、何も動かず、何も生まれない。
// main.js から呼ばれる入口：
//   spawnCreature(spec, n, rarity, t)：出す。spec＝{ element, form, motion, speed(-1/0/1), seed }（どれも必ず入っている）、
//                                      n＝装填の枚数（1〜3）、rarity＝0〜3（N・R・SR・SSR）。狙った先に着くまでの秒数を返す。
//   stepCreature(t, dt)：進める。狙った先に着いたコマで 1 回だけ true を返す。dt は 0 のことがある（絵が止まっている間）。
//   creatureZ()：頭の奥行き（main.js が、陣を通り抜ける判定と、カメラ映像の光の位置に使う）。
//   creatureEnd(hit, t)：着いたあとの知らせ。hit＝的に当たったか。当たれば属性の粒になって散り、はずれなら遠くへ消えていく。
//   drawCreature(t)：描く（加算合成の状態で呼ばれる）。消え終わったら、自分で片づける。
//   clearCreature()：すぐ消す。
//   CREATURE_FORMS：描ける姿の一覧（ここにない姿は、main.js が「玉」に置きかえる）。

// ---- 調整用の値 ----
const CR_SCALE = 1.5;                       // 生き物ぜんたいの大きさ
const CR_SIZE_RARE = [0.88, 1, 1.1, 1.2];   // レア度ごとの大きさ（N・R・SR・SSR）
const CR_SIZE_N = [0.74, 0.88, 1];          // 装填の枚数ごとの大きさ（1・2・3 枚）
const CR_AURA_RARE = [0.55, 1, 1.4, 1.8];   // レア度ごとの、気配（粒）の多さ
const CR_AURA_N = [0.6, 0.8, 1];            // 装填の枚数ごとの、気配の多さ
const CR_FILL = 1;                          // 体の中の濃さの倍率（小さいほど透ける）
const CR_RIM = 1;                           // ふちの明るさの倍率
const CR_UNDER = 0.5;                       // 体の下に敷く暗い色の濃さ（うしろの魔法陣の線や明るい景色から、形を浮かせる。0 で敷かない。小さくすると、より透ける）
const CR_SHADE = 0.24;                      // 体のまわりに落とす、やわらかい影の濃さ（0 で落とさない）
const CR_GOLD = 45;                         // SR・SSR の差し色（金）の色相
const CR_END_SEC = 0.45;                    // 着いたあと、消えきるまでの秒数
const CR_BURST_Q = 0.67;                    // 命中で散る粒の大きさ
const CR_PMAX = 240;                        // 粒の数の上限
const CR_NMAX = 56;                         // 体の節の数の上限
const CR_ORB_W = 12, CR_ORB_HEAD = 44, CR_ORB_MIN = 17;      // 姿から光へ：光の玉の尾の太さ・玉の大きさ・いちばん小さいときの玉（px。幅 390px の画面で）
const CR_ORB_GLOW = [0.2, 0.3];            // 姿から光へ：光の玉のまわりのにじみと、芯のあかりの濃さ（白く飛ばないように、ひかえめに）

// ---- 姿ごとの値（長さは、幅 390px の画面で、出てきたときの px）----
// nodes：節の数、gap：節の間隔、wide：体の太さ（半分）、head：頭の長さ、swim：体のくねりの大きさ、swimK：くねりの細かさ
// ポリゴンの姿だけの値（この姿では、節は、体のうしろに流れる「光の尾」になる）。len：体の長さ、
//   eye：目の大きさ（体の長さの何倍）、bob：足の運びに合わせて体がはずむ高さ（体の長さの何倍）、
//   melt：ここよりうしろ（頭 +0.5 〜 尾 −0.5）の面が、破片になってほどける、drift：破片が流れる距離（体の長さの何倍）
const CR_FORM = {
  dragon:  { nodes: 30, gap: 8,   wide: 16, head: 46, swim: 6,  swimK: 0.45, len: 235, eye: 0.018, melt: -0.1,  drift: 0.5 },      // 竜：はばたいて飛ぶ。長い尾は、光の尾にほどける
  serpent: { nodes: 46, gap: 5.4, wide: 9,  head: 34, swim: 11, swimK: 0.42 },
  orb:     { nodes: 12, gap: 7,   wide: 19, head: 29, swim: 4,  swimK: 0.6 },
  bird:    { nodes: 26, gap: 8,   wide: 12, head: 40, swim: 4,  swimK: 0.5,  len: 118, eye: 0.03,  melt: -0.12, drift: 0.9 },      // 鳥：はばたいて飛ぶ
  wolf:    { nodes: 28, gap: 8,   wide: 16, head: 44, swim: 5,  swimK: 0.5,  len: 195, eye: 0.02,  melt: -0.02, drift: 0.6, bob: 0.03 },    // 狼：4 本の足で駆ける
  fish:    { nodes: 26, gap: 8,   wide: 13, head: 40, swim: 6,  swimK: 0.5,  len: 145, eye: 0.03,  melt: -0.08, drift: 0.7 },      // 魚：尾を振って泳ぐ
  // 生き物でない姿（shot.js で描く）。len：姿の長さ（矢・弾）・大きさ（刃・群れ）、aura：気配（粒）の多さの倍率。節は、うしろへ流れる光の筋になる
  arrow:   { shot: true, nodes: 22, gap: 9, wide: 3, head: 0, swim: 0, swimK: 0, len: 190, aura: 0.5 },
  bullet:  { shot: true, nodes: 20, gap: 9, wide: 3, head: 0, swim: 0, swimK: 0, len: 100, aura: 0.5 },
  blade:   { shot: true, nodes: 18, gap: 8, wide: 4, head: 0, swim: 0, swimK: 0, len: 120, aura: 0.7 },
  swarm:   { shot: true, nodes: 14, gap: 8, wide: 4, head: 0, swim: 0, swimK: 0, len: 110, aura: 0.6 },
};
const CREATURE_FORMS = Object.keys(CR_FORM);

// ---- 属性ごとの値 ----
// rim・fill・hot：ふち・中・強い所の色 [色相のずれ, あざやかさ%, 明るさ%]。fillA・rimA：中とふちの濃さ。under：下に敷く暗さの倍率。rate：1 秒に出す粒の数
// core：体の芯のあかりの強さ。spike：ふちのとげ [何節おき, 長さ（体の太さの何倍）, うしろへの傾き(rad), ゆらぎ（0 なし・1 炎のようにゆれる・2 稲妻のようにはねる）]
const CR_ELEM = {
  fire:    { rim: [16, 100, 68], fill: [-6, 100, 50], hot: [28, 100, 76],  fillA: 0.24,  rimA: 0.85, under: 1,   rate: 44, core: 1.7, spike: [2, 1.2, 1.0, 1] },
  ice:     { rim: [-4, 85, 86],  fill: [14, 85, 62],  hot: [-6, 100, 93],  fillA: 0.16,  rimA: 0.85, under: 1,   rate: 26, core: 0.6, spike: [3, 1.6, 0.45, 0] },
  thunder: { rim: [0, 100, 70],  fill: [-6, 100, 55], hot: [4, 100, 88],   fillA: 0.15,  rimA: 0.85, under: 1,   rate: 30, core: 1, spike: [3, 1.1, 0.3, 2] },
  wind:    { rim: [0, 65, 74],   fill: [4, 55, 58],   hot: [-6, 80, 86],   fillA: 0.06,  rimA: 0.5,  under: 0.55, rate: 44, core: 0.5, spike: null },
  water:   { rim: [-6, 95, 72],  fill: [4, 90, 56],   hot: [-22, 100, 86], fillA: 0.22,  rimA: 0.75, under: 1,   rate: 24, core: 1, spike: null },
  earth:   { rim: [-2, 46, 60],  fill: [-6, 42, 42],  hot: [6, 55, 74],    fillA: 0.22,  rimA: 0.7,  under: 1.5, rate: 20, core: 0.5, spike: [3, 0.75, 0.35, 0] },
  light:   { rim: [2, 90, 84],   fill: [0, 85, 64],   hot: [4, 100, 93],   fillA: 0.14,  rimA: 0.8,  under: 0.7, rate: 16, core: 1.4, spike: null },
  dark:    { rim: [0, 95, 68],   fill: [-6, 80, 42],  hot: [26, 100, 80],  fillA: 0.10,  rimA: 0.85, under: 1.9, rate: 24, core: 0.3, spike: [2, 1.2, 1.1, 0] },
};

// ---- 小さな道具 ----
const crHsl = (h, s, l) => `hsl(${((h % 360) + 360) % 360 | 0},${s}%,${l}%)`;
const crSm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);                           // なめらかに 0→1
const crH = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };   // 決まった乱れ（0〜1）
function crRng(seed){            // 種から決まる乱数。同じ種なら、同じ並び
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
// 光の絵（先に作っておき、貼って使う）。まん中を白くしない
const CR_SPR = {};
function crSpr(kind, h, s, l){
  h = ((Math.round(h) % 360) + 360) % 360; const key = kind + '_' + h + '_' + s + '_' + l; if (CR_SPR[key]) return CR_SPR[key];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32), col = a => `hsla(${h},${s}%,${l}%,${a})`;
  if (kind === 'soft'){ gr.addColorStop(0, `hsla(${h},${s}%,${Math.min(95, l + 10)}%,0.9)`); gr.addColorStop(0.3, col(0.5)); gr.addColorStop(0.65, col(0.14)); gr.addColorStop(1, col(0)); }
  else if (kind === 'ring'){ gr.addColorStop(0, col(0.05)); gr.addColorStop(0.55, col(0.1)); gr.addColorStop(0.78, col(0.95)); gr.addColorStop(0.88, col(0.55)); gr.addColorStop(1, col(0)); }
  else { gr.addColorStop(0, 'rgba(6,2,14,0.9)'); gr.addColorStop(0.5, 'rgba(6,2,14,0.5)'); gr.addColorStop(1, 'rgba(6,2,14,0)'); }      // dark：暗いにじみ（ふつうの重ね方で使う）
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return CR_SPR[key] = c;
}
function crDot(img, x, y, r, a){ if (a <= 0.004 || r <= 0.2) return; g.globalAlpha = a > 1 ? 1 : a; g.drawImage(img, x - r, y - r, r * 2, r * 2); }
function crDot2(img, x, y, rx, ry, a){ if (a <= 0.004) return; g.globalAlpha = a > 1 ? 1 : a; g.drawImage(img, x - rx, y - ry, rx * 2, ry * 2); }

// ---- 状態 ----
let crt = null;
const crX = new Float32Array(CR_NMAX), crY = new Float32Array(CR_NMAX), crQ = new Float32Array(CR_NMAX), crW = new Float32Array(CR_NMAX),
      crT = new Float32Array(CR_NMAX), crNx = new Float32Array(CR_NMAX), crNy = new Float32Array(CR_NMAX);      // 節：位置・大きさ・太さ・通った時刻・体に直角な向き
let crI0 = 0, crI1 = 0;          // 見えている節の範囲（crI0 以上、crI1 未満）
const crO = { k: 0, x: 0, y: 0, sx: 0, sy: 0, q: 1 };
const crP = []; let crPN = 0;    // 粒（使い回す）
for (let i = 0; i < CR_PMAX; i++) crP.push({ kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, rot: 0, vr: 0, grav: 0, drag: 0, al: 1, sd: 0, img: null });

// 時刻 tau（0〜1。1 を超えると、着いたあと）に頭がいた場所 → o.sx・o.sy（画面）、o.q（大きさ）
function crAt(c, tau, o){
  flAt(c, tau, o);
  if (tau <= 1) return;
  if (c.hit){ const d = (tau - 1) * c.vEnd; o.sx += c.ex * d; o.sy += c.ey * d; }       // 命中：そのままの速さで的へ流れこむ（届いた節は描かない）
  else { const w = (tau - 1) * c.dur, d = c.vEnd * (tau - 1) * (1 + 0.6 * w / CR_END_SEC);  // はずれ：止まらず、画面の上で同じ向きへ、少しずつ速く通りぬけ、小さく遠ざかる
    o.sx += c.ex * d; o.sy += c.ey * d; o.q /= 1 + 2.2 * w; }
}
// 姿ごとの、体の太さ（s：0＝頭 → 1＝尾の先）
function crWide(form, s){
  if (form === 'serpent') return s < 0.12 ? 0.78 + 0.22 * (s / 0.12) : 0.05 + 0.95 * Math.pow(1 - (s - 0.12) / 0.88, 0.7);
  if (form === 'orb') return Math.pow(1 - s, 1.25);
  if (CR_FORM[form].shot) return 1 - s;
  return Math.pow(1 - s, 0.85) * (s < 0.12 ? 0.45 + 4.6 * s : 1);       // ポリゴンの姿：体のうしろに流れる、光の尾の太さ
}
// 節を並べる：頭から順に、頭が通ったあとを一定の間隔でさかのぼる
function crBuild(c, t, tau){
  const f = c.f, N = c.N, o = crO, mul = c.U * c.sz, P = c.fl.P;
  // 着くときの頭の動きから、流れこむ向きと速さを決める
  crAt(c, 0.97, o); const ax = o.sx, ay = o.sy; crAt(c, 1, o); const dx = o.sx - ax, dy = o.sy - ay, l = Math.hypot(dx, dy);
  if (l > 0.3){ c.ex = dx / l; c.ey = dy / l; } else { c.ex = 0; c.ey = -1; }
  c.tx = o.sx; c.ty = o.sy; c.vEnd = Math.max(c.L0 * 0.6, l / 0.03);
  // 姿から光へ：光の尾は、ほどけるにつれて、玉の尾の形（先の細い帯）になり、加速に合わせて長く伸びる
  const mt = flMelt(c, t - c.t0), spN = Math.min(1, flVt(P, Math.min(c.dur, t - c.t0)) / P.vMax);
  const ee = c.end && !c.hit ? Math.min(1, (t - c.end) / CR_END_SEC) : 0;           // はずれ：細い光の筋になっていく
  const gapK = 1 + mt * (0.5 + 1.5 * spN) + 1.5 * ee;
  crAt(c, tau - 0.012, o); let px = o.sx, py = o.sy;
  crAt(c, tau, o);
  let sp = Math.hypot(o.sx - px, o.sy - py) / 0.012, tu = tau; const spMin = c.L0 * 0.3;
  crI0 = 0; crI1 = N;
  for (let i = 0; i < N; i++){
    if (i){
      const d = f.gap * mul * c.v.len * crQ[i - 1] * gapK; if (sp < spMin) sp = spMin;
      let dtau = d / sp; if (dtau > 0.06) dtau = 0.06;
      tu -= dtau; crAt(c, tu, o); sp = Math.hypot(o.sx - px, o.sy - py) / dtau;
    }
    crT[i] = tu; crX[i] = px = o.sx; crY[i] = py = o.sy; crQ[i] = o.q;
    if (tu > 1 && c.hit) crI0 = i;              // 的に届いた節は、吸いこまれて消える
    if (tu <= 0){ crI1 = i + 1; break; }        // まだ陣から出ていない節
  }
  const n1 = crI1, sw = f.swim * mul;
  for (let pass = 0; pass < 2; pass++){         // 1 回目：くねりを足す。2 回目：体に直角な向きを求め直す
    for (let i = 0; i < n1; i++){
      const a = i ? i - 1 : 0, b = i < n1 - 1 ? i + 1 : n1 - 1; let tx = crX[a] - crX[b], ty = crY[a] - crY[b]; const l = Math.hypot(tx, ty);
      if (l > 0.01){ crNx[i] = -ty / l; crNy[i] = tx / l; } else if (i){ crNx[i] = crNx[i - 1]; crNy[i] = crNy[i - 1]; } else { crNx[i] = 1; crNy[i] = 0; }
    }
    if (pass) break;
    for (let i = 1; i < n1; i++){ const s = i / (N - 1), d = sw * crQ[i] * Math.pow(s, 1.1) * Math.sin(t * c.v.sw - i * f.swimK + c.v.ph); crX[i] += crNx[i] * d; crY[i] += crNy[i] * d; }
  }
  const wob = c.el === 'water' ? 0.2 : 0;
  for (let i = 0; i < n1; i++){
    const s = i / (N - 1), em = crT[i] * c.emT < 0.07 ? Math.max(0, crT[i] * c.emT / 0.07) : 1;
    crW[i] = crWide(c.form, s) * f.wide * mul * c.slim * crQ[i] * (0.3 + 0.7 * em) * (1 + wob * Math.sin(i * 0.85 - t * 10));
    if (mt > 0){ const wo = Math.pow(1 - s, 1.5) * CR_ORB_W * mul * c.slim * crQ[i] * (0.8 + 0.3 * spN); crW[i] = (crW[i] + (wo - crW[i]) * mt) * (1 - 0.7 * ee); }
  }
}

// ---- 粒 ----
// kind：1 火の粉、2 氷のかけら、3 もや、4 稲妻の枝、5 火花、6 風の筋、7 しずく、8 岩のかけら、9 またたく光、10 闇のもや
function crEmit(kind, x, y, vx, vy, life, size, img){
  if (crPN >= CR_PMAX) return null;
  const p = crP[crPN++]; p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.img = img;
  p.rot = Math.random() * TAU; p.vr = 0; p.grav = 0; p.drag = 1.5; p.al = 1; p.sd = Math.random() * 100; return p;
}
function crStepParts(dt){
  for (let i = crPN - 1; i >= 0; i--){
    const p = crP[i]; p.life -= dt;
    if (p.life <= 0){ crP[i] = crP[--crPN]; crP[crPN] = p; continue; }
    p.vy += p.grav * dt; const d = Math.exp(-dt * p.drag); p.vx *= d; p.vy *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.kind === 6){ const cs = Math.cos(p.vr * dt), sn = Math.sin(p.vr * dt), vx = p.vx; p.vx = vx * cs - p.vy * sn; p.vy = vx * sn + p.vy * cs; }      // 風の筋は、曲がりながら進む
  }
}
function crDrawParts(c, t, pass){              // pass 0：暗いもの（ふつうの重ね方）。pass 1：光るもの
  const col = c.col;
  for (let i = 0; i < crPN; i++){
    const p = crP[i], a = p.life / p.max, K = p.kind;
    if ((K === 10) !== (pass === 0)) continue;
    switch (K){
      case 1: crDot(p.img, p.x, p.y, p.size * (0.45 + 0.55 * a), p.al * Math.min(1, a * 2.2) * (0.7 + 0.3 * Math.sin(t * 31 + p.sd))); break;
      case 3: crDot(p.img, p.x, p.y, p.size * (1.7 - 0.7 * a), p.al * 4 * a * (1 - a)); break;
      case 5: crDot(p.img, p.x, p.y, p.size * (0.4 + 0.6 * a), p.al * a); break;
      case 10: crDot(p.img, p.x, p.y, p.size * (1.6 - 0.6 * a), p.al * Math.min(1, a * 1.6) * Math.min(1, (1 - a) * 6)); break;
      case 9: { const tw = 0.55 + 0.45 * Math.sin(t * 19 + p.sd), r = p.size * Math.sin(Math.min(1, a * 1.6) * Math.PI / 2) * tw, al = p.al * Math.min(1, a * 2);
        crDot(p.img, p.x, p.y, r * 0.7, al); crDot2(p.img, p.x, p.y, r * 1.9, r * 0.22, al * 0.8); crDot2(p.img, p.x, p.y, r * 0.22, r * 1.9, al * 0.8); break; }
      case 7: { const r = p.size * (0.7 + 0.3 * a), al = p.al * Math.min(1, a * 3);
        crDot(p.img, p.x, p.y, r, al); crDot(c.spr.hot, p.x - r * 0.3, p.y - r * 0.3, r * 0.4, al * 0.9); break; }
      case 2: case 8: {          // かけら：回りながら漂う。面が光る
        const al = p.al * Math.min(1, a * 2.5), cs = Math.cos(p.rot), sn = Math.sin(p.rot), L = p.size, Wd = K === 2 ? p.size * 0.34 : p.size * (0.6 + 0.3 * crH(p.sd, 1));
        const gl = 0.4 + 0.6 * Math.abs(Math.cos(p.rot * 1.7 + p.sd));
        g.beginPath(); g.moveTo(p.x + cs * L, p.y + sn * L);
        if (K === 2){ g.lineTo(p.x - sn * Wd, p.y + cs * Wd); g.lineTo(p.x - cs * L, p.y - sn * L); g.lineTo(p.x + sn * Wd, p.y - cs * Wd); }
        else { const j = 0.5 + 0.5 * crH(p.sd, 2); g.lineTo(p.x - sn * Wd * j + cs * L * 0.2, p.y + cs * Wd * j + sn * L * 0.2); g.lineTo(p.x - cs * L * 0.8 - sn * Wd * 0.5, p.y - sn * L * 0.8 + cs * Wd * 0.5); g.lineTo(p.x - cs * L * 0.5 + sn * Wd, p.y - sn * L * 0.5 - cs * Wd); g.lineTo(p.x + cs * L * 0.4 + sn * Wd * 0.8, p.y + sn * L * 0.4 - cs * Wd * 0.8); }
        g.closePath(); g.globalAlpha = al * (K === 2 ? 0.12 + 0.3 * gl : 0.3 + 0.2 * gl); g.fillStyle = K === 2 ? col.rim : col.fill; g.fill();
        g.globalAlpha = al * (0.45 + 0.5 * gl); g.strokeStyle = K === 2 ? col.hot : col.rim; g.lineWidth = K === 2 ? 1 : 1.3; g.stroke(); break; }
      case 4: {                  // 稲妻の枝：折れ線。太く淡い線と、細く明るい線を重ねる
        const cs = Math.cos(p.rot), sn = Math.sin(p.rot), L = p.size, al = p.al * Math.min(1, a * 3), fl = Math.floor(t * 30);
        g.beginPath(); g.moveTo(p.x, p.y);
        for (let j = 1; j <= 5; j++){ const d = j / 5 * L, w = (crH(p.sd + j, fl * 0.37) - 0.5) * L * (j < 5 ? 0.42 : 0.2); g.lineTo(p.x + cs * d - sn * w, p.y + sn * d + cs * w); }
        g.strokeStyle = col.rim; g.globalAlpha = al * 0.22; g.lineWidth = 5; g.stroke();
        g.strokeStyle = col.hot; g.globalAlpha = al * 0.9; g.lineWidth = 1.4; g.stroke(); break; }
      case 6: {                  // 風の筋：先の細い、曲がった帯
        const v = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / v, uy = p.vy / v, L = p.size * (0.4 + 0.6 * Math.sin(Math.PI * a)), bend = L * 0.3 * (p.vr > 0 ? 1 : -1), th = Math.max(0.8, p.size * 0.07);
        const x0 = p.x - ux * L, y0 = p.y - uy * L, mx = p.x - ux * L * 0.5 - uy * bend, my = p.y - uy * L * 0.5 + ux * bend;
        g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx - uy * th, my + ux * th, p.x, p.y); g.quadraticCurveTo(mx + uy * th, my - ux * th, x0, y0);
        g.globalAlpha = p.al * Math.sin(Math.PI * a) * 0.55; g.fillStyle = col.rim; g.fill(); break; }
    }
  }
}
// 体のどこかから、属性の粒を出す
function crAura(c, t, dt){
  const n = crI1 - crI0; if (n < 1) return;
  c.em += c.E.rate * c.aura * dt * (1 + 1.6 * Math.sin(Math.PI * flMelt(c, t - c.t0)));      // 姿から光へ：ほどける間は、多めに散る
  while (c.em >= 1){
    c.em -= 1;
    const r = Math.random(), i = crI0 + Math.min(n - 1, r * r * n | 0), sd = Math.random() < 0.5 ? -1 : 1, q = crQ[i], w = crW[i] + 2 * q;
    const x = crX[i] + crNx[i] * w * sd * Math.random(), y = crY[i] + crNy[i] * w * sd * Math.random();
    crEmitElem(c, x, y, crNx[i] * sd, crNy[i] * sd, w, q, crNy[i], -crNx[i], sd);
  }
}
// 属性の粒を 1 つ出す：(x, y) から、外向き (ox, oy) に。w：体の太さ（px）、q：大きさ。tx・ty：体に沿う向き（風の筋用）
function crEmitElem(c, x, y, ox, oy, w, q, tx, ty, sd){
  const S = c.spr, m = c.U * c.sz * 1.3, rv = Math.random(); let p;
  if (tx == null){ tx = oy; ty = -ox; } if (sd == null) sd = Math.random() < 0.5 ? -1 : 1;
  switch (c.el){
    case 'fire': p = crEmit(1, x, y, ox * 22 + (Math.random() - 0.5) * 26, oy * 22 - 34 - Math.random() * 70, 0.35 + Math.random() * 0.5, (3 + Math.random() * 4.5) * q * m, rv < 0.3 ? S.hot : S.soft);
      if (p){ p.grav = -60; p.al = 0.75; } break;
    case 'ice': if (rv < 0.55){ p = crEmit(2, x + ox * w, y + oy * w, ox * 26 + (Math.random() - 0.5) * 24, oy * 26 + (Math.random() - 0.5) * 24, 0.45 + Math.random() * 0.45, (3.5 + Math.random() * 5) * q * m, null); if (p){ p.vr = (Math.random() - 0.5) * 6; p.grav = 50; p.al = 0.9; } }
      else { p = crEmit(3, x, y, (Math.random() - 0.5) * 16, 6 + Math.random() * 14, 0.6 + Math.random() * 0.4, (12 + Math.random() * 10) * q * m, S.soft); if (p) p.al = 0.1; } break;
    case 'thunder': if (rv < 0.5){ p = crEmit(4, x, y, 0, 0, 0.06 + Math.random() * 0.07, (16 + Math.random() * 26) * q * m, null); if (p){ p.rot = Math.atan2(oy, ox) + (Math.random() - 0.5) * 1.6; p.drag = 0; } }
      else { p = crEmit(5, x, y, ox * (60 + Math.random() * 120) + (Math.random() - 0.5) * 80, oy * (60 + Math.random() * 120) + (Math.random() - 0.5) * 80, 0.12 + Math.random() * 0.16, (2.5 + Math.random() * 3) * q * m, S.hot); if (p){ p.drag = 5; p.al = 0.9; } } break;
    case 'wind': { const vv = 70 + Math.random() * 90;
      p = crEmit(6, x + ox * w * 1.4, y + oy * w * 1.4, (-tx * 0.6 + ox * 0.5) * vv, (-ty * 0.6 + oy * 0.5) * vv, 0.3 + Math.random() * 0.3, (16 + Math.random() * 20) * q * m, null);
      if (p){ p.vr = -sd * (4 + Math.random() * 5); p.drag = 1; p.al = 0.9; } break; }
    case 'water': p = crEmit(7, x + ox * w, y + oy * w, ox * (20 + Math.random() * 70), oy * (20 + Math.random() * 70) - 20, 0.35 + Math.random() * 0.35, (2 + Math.random() * 3) * q * m, S.ring);
      if (p){ p.grav = 260; p.drag = 0.8; p.al = 0.9; } break;
    case 'earth': if (rv < 0.6){ p = crEmit(8, x + ox * w, y + oy * w, ox * 24 + (Math.random() - 0.5) * 20, oy * 14 - Math.random() * 16, 0.45 + Math.random() * 0.4, (3 + Math.random() * 4.5) * q * m, null); if (p){ p.vr = (Math.random() - 0.5) * 4; p.grav = 330; p.drag = 0.6; p.al = 0.9; } }
      else { p = crEmit(3, x, y, (Math.random() - 0.5) * 14, 8 + Math.random() * 20, 0.6 + Math.random() * 0.4, (10 + Math.random() * 9) * q * m, S.soft); if (p){ p.grav = 40; p.al = 0.13; } } break;
    case 'light': p = crEmit(9, x + ox * w * 1.5, y + oy * w * 1.5, (Math.random() - 0.5) * 20, -10 - Math.random() * 28, 0.45 + Math.random() * 0.45, (5 + Math.random() * 6) * q * m, S.hot);
      if (p) p.al = 0.8; break;
    default: if (rv < 0.7){ p = crEmit(10, x, y, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20 + 10, 0.5 + Math.random() * 0.35, (9 + Math.random() * 9) * q * m, S.dark); if (p) p.al = 0.5; }
      else { p = crEmit(5, x + ox * w * 2, y + oy * w * 2, -ox * 30, -oy * 30, 0.3 + Math.random() * 0.3, (2.5 + Math.random() * 2.5) * q * m, S.hot); if (p){ p.drag = 0.5; p.al = 0.8; } }
  }
  if (c.rare >= 2 && Math.random() < 0.12){ p = crEmit(9, x, y, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, 0.4 + Math.random() * 0.4, (4 + Math.random() * 4) * q * m, S.gold); if (p) p.al = 0.8; }     // SR 以上：金のまたたき
  return p;
}
// 命中：属性の粒になって、的の場所で散る
function crBurst(c, x, y){
  const S = c.spr, m = c.U * c.sz * 1.3, n = Math.round(34 * c.aura), q = CR_BURST_Q;
  for (let j = 0; j < n; j++){
    const a = Math.random() * TAU, cs = Math.cos(a), sn = Math.sin(a), v = 60 + Math.random() * 240, life = 0.22 + Math.random() * 0.26, rv = Math.random(); let p;
    switch (c.el){
      case 'fire': p = crEmit(1, x, y, cs * v, sn * v - 40, life, (4 + Math.random() * 6) * q * m, rv < 0.4 ? S.hot : S.soft); if (p){ p.grav = -160; p.drag = 3.5; p.al = 0.8; } break;
      case 'ice': p = crEmit(2, x + cs * 4, y + sn * 4, cs * v * 1.1, sn * v * 1.1, life, (4 + Math.random() * 7) * q * m, null); if (p){ p.rot = a; p.vr = (Math.random() - 0.5) * 5; p.drag = 3; p.grav = 80; } break;
      case 'thunder': if (rv < 0.4){ p = crEmit(4, x, y, 0, 0, 0.07 + Math.random() * 0.16, (22 + Math.random() * 44) * q * m, null); if (p){ p.rot = a; p.drag = 0; } }
        else { p = crEmit(5, x, y, cs * v * 1.4, sn * v * 1.4, life * 0.7, (3 + Math.random() * 3) * q * m, S.hot); if (p) p.drag = 5; } break;
      case 'wind': p = crEmit(6, x + cs * 5, y + sn * 5, (cs * 0.5 - sn) * v, (sn * 0.5 + cs) * v, life, (18 + Math.random() * 22) * q * m, null); if (p){ p.vr = 7; p.drag = 2; } break;
      case 'water': p = crEmit(7, x, y, cs * v * 0.8, sn * v * 0.8 - 90, life, (2.5 + Math.random() * 3.5) * q * m, S.ring); if (p){ p.grav = 620; p.drag = 1.2; } break;
      case 'earth': if (rv < 0.75){ p = crEmit(8, x, y, cs * v * 0.8, sn * v * 0.8 - 70, life, (3.5 + Math.random() * 5.5) * q * m, null); if (p){ p.vr = (Math.random() - 0.5) * 9; p.grav = 760; p.drag = 1; } }
        else { p = crEmit(3, x, y, cs * v * 0.25, sn * v * 0.25, life * 1.5, (14 + Math.random() * 12) * q * m, S.soft); if (p) p.al = 0.14; } break;
      case 'light': p = crEmit(9, x, y, cs * v * 0.9, sn * v * 0.9, life, (5 + Math.random() * 7) * q * m, S.hot); if (p) p.drag = 4; break;
      default: if (rv < 0.6){ p = crEmit(10, x, y, cs * v * 0.4, sn * v * 0.4, life * 1.4, (12 + Math.random() * 12) * q * m, S.dark); if (p){ p.drag = 4; p.al = 0.6; } }
        else { p = crEmit(5, x, y, cs * v, sn * v, life, (3 + Math.random() * 3) * q * m, S.hot); if (p) p.drag = 4; }
    }
  }
  if (c.rare >= 2) for (let j = 0; j < 4 + c.rare * 2; j++){ const a = Math.random() * TAU, v = 50 + Math.random() * 160, p = crEmit(9, x, y, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.2, (5 + Math.random() * 5) * q * m, S.gold); if (p) p.drag = 4; }
}

// ---- 入口 ----
function spawnCreature(spec, n, rarity, t){
  const R = crRng(spec.seed), form = CR_FORM[spec.form] ? spec.form : 'orb', f = CR_FORM[form], el = CR_ELEM[spec.element] ? spec.element : 'light', E = CR_ELEM[el];
  const motion = FL_MO[spec.motion] ? spec.motion : 'homing', dur = flDur(form, motion, spec.speed);
  rarity = Math.max(0, Math.min(3, rarity | 0)); n = Math.max(1, Math.min(3, n | 0));
  // 種で決まる、小さな違い（同じ詠唱なら、いつも同じ）
  const v = { side: R() < 0.5 ? -1 : 1, ph: R() * TAU, fq: 0.9 + R() * 0.2, len: 0.88 + R() * 0.24,
              sw: 9 + R() * 4, every: R() < 0.5 ? 2 : 3 };
  const hue = (ELEMENT_HUE[el] != null ? ELEMENT_HUE[el] : 48) + (R() * 2 - 1) * 5, U = F / 358.8 * CR_SCALE;
  const a = proj(BEAM_Z0), b = proj(Z1), hc = E.hot, gold = rarity >= 2;
  const mesh = f.len ? crMesh(form) : null;
  crt = { spec, n, rare: rarity, t0: t, last: t, dt: 0, dur, mesh, z: BEAM_Z0, arrived: false, end: 0, hit: false, dir: anchorDir,
    form, f, el, E, motion, v, hue, U, sz: CR_SIZE_RARE[rarity] * CR_SIZE_N[n - 1], slim: n === 1 ? 0.8 : 1, aura: CR_AURA_RARE[rarity] * CR_AURA_N[n - 1] * (f.aura || 1),
    N: mesh ? f.nodes : Math.min(CR_NMAX, Math.round(f.nodes * (n === 1 ? 0.85 : 1)) + rarity * 2), L0: Math.max(60, Math.hypot(b[0] - a[0], b[1] - a[1])),
    ex: 0, ey: -1, tx: 0, ty: 0, vEnd: 200, em: 0, emT: 1, eatT: 0.97,
    col: { rim: crHsl(hue + E.rim[0], E.rim[1], E.rim[2]), fill: crHsl(hue + E.fill[0], E.fill[1], E.fill[2]), hot: crHsl(hue + hc[0], hc[1], hc[2]),
           acc: gold ? crHsl(CR_GOLD, 100, 70) : crHsl(hue + hc[0], hc[1], hc[2]), gold: crHsl(CR_GOLD, 100, 70), under: el === 'dark' ? 'rgb(5,1,12)' : el === 'earth' ? 'rgb(22,14,6)' : 'rgb(3,5,12)' },
    spr: { soft: crSpr('soft', hue + E.fill[0], E.fill[1], Math.min(70, E.fill[2] + 8)), hot: crSpr('soft', hue + hc[0], hc[1], hc[2]), ring: crSpr('ring', hue + E.rim[0], E.rim[1], E.rim[2]),
           gold: crSpr('soft', CR_GOLD, 100, 72), goldRing: crSpr('ring', CR_GOLD, 100, 70), dark: crSpr('dark', 0, 0, 0) },
    cam0: { X: cam.X.slice(), Y: cam.Y.slice(), Z: cam.Z.slice() } };      // 撃った瞬間の端末の向き（道すじは、これを基準に空間に置く）
  crPN = 0;
  flSetup(crt);
  return dur;
}
function stepCreature(t, dt){
  const c = crt; if (!c || c.arrived) return false;
  if ((t - c.t0) / c.dur >= 1){ c.arrived = true; c.z = Z1; return true; }
  c.z = zAt(BEAM_Z0, Z1, flK(c, t));
  return false;
}
function creatureZ(){ return crt ? crt.z : Z1; }
function creatureEnd(hit, t){
  const c = crt; if (!c || c.end) return;
  c.end = t; c.hit = !!hit; c.arrived = true;
  for (let i = 0; i < crPN; i++){ const p = crP[i]; if (p.life > CR_END_SEC * 0.8){ p.max *= CR_END_SEC * 0.8 / p.life; p.life = CR_END_SEC * 0.8; } }     // 残っている粒も、いっしょに消えていく
  if (hit){ const p = proj(Z1, c.dir); crBurst(c, p[0], p[1]); }
}
function clearCreature(){ crt = null; crPN = 0; }

// ---- 描く ----
function drawCreature(t){
  const c = crt; if (!c) return;
  const dt = Math.min(0.05, Math.max(0, t - c.last)); c.last = t; c.dt = dt;
  let a = 1, el = 0;
  if (c.end){ el = t - c.end; a = 1 - el / CR_END_SEC; if (a <= 0 && (crPN === 0 || el > CR_END_SEC + 0.15)){ clearCreature(); return; } if (a < 0) a = 0; }
  const tau = (t - c.t0) / c.dur, ak = c.hit ? a * a : a;
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineJoin = g.lineCap = 'round';
  if (dt > 0) crStepParts(dt);
  if (a > 0){ crBuild(c, t, tau); if (dt > 0 && !c.end) crAura(c, t, dt); }
  if (c.el === 'dark'){ g.globalCompositeOperation = 'source-over'; crDrawParts(c, t, 0); g.globalCompositeOperation = 'lighter'; }
  if (a > 0){ crLaunchFx(c, t, ak); crDrawBody(c, t, ak, el); }
  crDrawParts(c, t, 1);
  g.restore();
}
// 出る瞬間の放射光（短く 1 回）と、うしろへ流れる光の筋
function crLaunchFx(c, t, a){
  const S = c.fl, tl = t - c.t0, col = c.col, hue = c.hue + c.E.rim[0], o = crO, L1 = S.Lpx;
  const env = tl < 0.04 ? tl / 0.04 : Math.max(0, 1 - (tl - 0.04) / 0.22);
  if (env > 0.01 && c.el !== 'dark'){
    flAt(c, 0, o); const x = o.sx, y = o.sy, Lr = L1 * (0.5 + 0.9 * Math.min(1, tl / 0.26));
    const gr = g.createRadialGradient(x, y, L1 * 0.04, x, y, Lr);
    gr.addColorStop(0, `hsla(${hue},100%,72%,${0.22 * env * a})`); gr.addColorStop(0.4, `hsla(${hue},100%,62%,${0.1 * env * a})`); gr.addColorStop(1, `hsla(${hue},100%,55%,0)`);
    g.fillStyle = gr; g.globalAlpha = 1; g.beginPath();
    const nR = 16, rot = c.v.ph;
    for (let k = 0; k < nR; k++){ const h = crH(k, 11), an = (k + 0.5 * h) / nR * TAU + rot, l = Lr * (0.55 + 0.45 * crH(k, 12)), wd = 0.03 + 0.04 * h;
      g.moveTo(x, y); g.lineTo(x + Math.cos(an - wd) * l, y + Math.sin(an - wd) * l * 0.8); g.lineTo(x + Math.cos(an + wd) * l, y + Math.sin(an + wd) * l * 0.8); }
    g.fill();
    const u = tl / 0.3; if (u < 1){ const R = L1 * (0.15 + 0.75 * (1 - Math.pow(1 - u, 3))); crDot2(c.spr.ring, x, y, R, R * 0.6, 0.55 * Math.pow(1 - u, 1.4) * a); }
  }
  if (tl > 0 && tl < c.dur && !c.end){
    const sp = flVt(S.P, tl) / S.P.vMax;
    flAt(c, tl / c.dur, o); const x = o.sx, y = o.sy, q = o.q; flAt(c, (tl - 0.025) / c.dur, o); let vx = x - o.sx, vy = y - o.sy; const vl = Math.hypot(vx, vy); if (vl < 0.5) return; vx /= vl; vy /= vl;
    const mt = flMelt(c, tl), span = L1 * Math.min(1.6, q) * (1 - 0.4 * mt), nS = 12; g.lineCap = 'round';      // 光の玉：加速に合わせて、筋を長く・細い帯に
    for (let k = 0; k < nS; k++){
      const h = crH(k, 21), h2 = crH(k, 22), life = ((tl * (2.2 + h) + h2) % 1), off = (h - 0.5) * span * 0.9, back = span * (0.15 + 0.6 * life), len = span * (0.25 + 0.55 * sp) * (0.6 + 0.4 * h2) * (1 + 1.8 * mt * sp);
      const sx = x - vx * back - vy * off, sy = y - vy * back + vx * off, al = Math.sin(Math.PI * life) * 0.3 * sp * a * (1 + 0.5 * mt);
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx - vx * len, sy - vy * len);
      g.strokeStyle = k % 3 ? col.rim : col.hot; g.globalAlpha = al * 0.35; g.lineWidth = 4 * Math.sqrt(Math.min(1.6, q)); g.stroke();
      g.globalAlpha = al; g.lineWidth = 1.2; g.stroke();
    }
  }
}
// 体の帯の輪郭を、経路にする
function crRibbon(c, t, i0, i1){
  const jit = c.el === 'thunder' ? 0.55 : 0, fl = Math.floor(t * 24);
  g.beginPath();
  for (let i = i0; i < i1; i++){ const w = crW[i] * (1 + jit * (crH(i, fl) - 0.5)), x = crX[i] + crNx[i] * w, y = crY[i] + crNy[i] * w; if (i === i0) g.moveTo(x, y); else g.lineTo(x, y); }
  for (let i = i1 - 1; i >= i0; i--){ const w = crW[i] * (1 + jit * (crH(i + 60, fl) - 0.5)); g.lineTo(crX[i] - crNx[i] * w, crY[i] - crNy[i] * w); }
  g.closePath();
}
// いまの経路を塗る：下に敷く暗い色（うしろの線をかくして、形を読ませる）→ 淡い中身 → にじむふち（細い 1 本線にはしない）
// px：1px にあたる長さ（拡大した中で呼ぶとき用）。fillK・underK：中身と、下の暗さの倍率。lw：ふちの太さ（px）
function crPaint(c, a, px, fillK, underK, lw){
  const E = c.E, col = c.col, ua = CR_UNDER * E.under * underK * a, ra = E.rimA * CR_RIM * a;
  if (ua > 0.004){ g.globalCompositeOperation = 'source-over'; g.fillStyle = col.under; g.globalAlpha = ua > 0.92 ? 0.92 : ua; g.fill(); g.globalCompositeOperation = 'lighter'; }
  g.fillStyle = col.fill; g.globalAlpha = Math.min(1, E.fillA * CR_FILL * fillK * a); g.fill();
  g.strokeStyle = col.rim; g.globalAlpha = ra * 0.07; g.lineWidth = lw * 4.4 * px; g.stroke();
  g.globalAlpha = ra * 0.2; g.lineWidth = lw * 2.1 * px; g.stroke();
  g.globalAlpha = Math.min(1, ra * 0.6); g.lineWidth = lw * px; g.stroke();
}
function crDrawBody(c, t, a, el){
  const i0 = crI0, i1 = crI1, n = i1 - i0, E = c.E, S = c.spr, f = c.f, m = c.U * c.sz;
  if (n < 1) return;
  if (f.shot){ shDraw(c, t, a, el); return; }               // 生き物でない姿（shot.js）
  const ha = c.hit && c.end ? a * Math.max(0, 1 - el / 0.1) : a;      // 命中のあと、頭はすぐ消える（体は的へ流れこむ）
  // 頭の向き
  const j = Math.min(i1 - 1, i0 + 2); let hx = crX[i0] - crX[j], hy = crY[i0] - crY[j]; const hl = Math.hypot(hx, hy);
  if (hl > 0.3){ hx /= hl; hy /= hl; } else { hx = c.ex; hy = c.ey; }
  const ang = Math.atan2(hy, hx), q0 = crQ[i0], HS = f.head * m * q0 * (0.35 + 0.65 * crSm(crT[0] * c.emT / 0.1)), lw = (1.5 + 1.5 * q0) * Math.sqrt(m);
  const mt = c.mesh ? flMelt(c, t - c.t0) : 0, km = 1 - mt;          // 姿から光へ（0＝姿、1＝光の玉）
  // まわりを少し暗くする：うしろの魔法陣の線や、明るい景色から、形を浮かせる（やわらかい影。体より広い）
  if (CR_SHADE > 0){ g.globalCompositeOperation = 'source-over'; const sa = CR_SHADE * E.under * a;
    if (c.mesh) crDot(S.dark, crX[0], crY[0], f.len * m * q0 * 0.62, sa * 1.3 * crSm(crT[0] * c.emT / 0.16) * km);
    else { for (let i = i0; i < i1; i += 2) crDot(S.dark, crX[i], crY[i], crW[i] * 2.6 + 9 * m * crQ[i], sa); crDot(S.dark, crX[i0], crY[i0], HS * 0.95, sa * 1.3); }
    g.globalCompositeOperation = 'lighter'; }
  if (c.mesh){                                                // ポリゴンの姿
    if (c.el === 'light' && km > 0.01){ g.save(); g.translate(crX[i0], crY[i0]); g.rotate(ang); g.scale(HS, HS); crHalo(c, t, ha * km); g.restore(); }
    if (c.el !== 'dark' && !(c.hit && c.end)) crDot(S.soft, crX[0], crY[0], f.len * m * q0 * 0.3, 0.2 * E.core * a * crSm(crT[0] * c.emT / 0.16) * km);      // 中のあかり
    if (n > 2){
      if (mt < 1){ crRibbon(c, t, i0, i1); crPaint(c, a * 0.35 * km, 1, 1.1, 0.3, lw * 0.8); }      // 姿の間、光の尾はひかえめ
      if (mt > 0){ crOrbTail(c, t, a * mt * (c.end && c.hit ? Math.max(0, 1 - el / 0.2) : 1), lw, i0, i1);      // 光の玉の尾：先の細い帯。うしろほど淡く
        if (c.el !== 'dark') for (let i = i0 + 1; i < i1; i += 2) crDot(S.soft, crX[i], crY[i], crW[i] * 1.9 + 1, 0.16 * E.core * a * mt * Math.pow(1 - (i - i0) / (i1 - i0), 1.2)); }     // 尾の芯のあかり
      if (E.spike) crSpikes(c, t, a * 0.7, i0, i1, lw); if (c.rare >= 2) crStreamers(c, t, a, i0, i1); }
    crDrawMesh(c, t, a, lw);
    if (mt > 0) crMeltOrb(c, t, a, el, mt, ang, i0);
    return;
  }
  if (n > 1){
    crRibbon(c, t, i0, i1); crPaint(c, a, 1, 1, 1, lw);
    // 中のあかり：体の芯が、属性の色でぼんやり光る（白くはしない）。闇は光らせず、暗い芯のままにする
    if (c.el !== 'dark') for (let i = i0; i < i1; i += 2) crDot(S.soft, crX[i], crY[i], crW[i] * 1.7 + 1, 0.14 * E.core * a);
    if (E.spike) crSpikes(c, t, a, i0, i1, lw);
    // 背すじの光の点
    if (c.form !== 'orb') for (let i = i0 + 3; i < i1 - 1; i += c.v.every){ if (i / (c.N - 1) > 0.88) break; crDot(c.rare >= 2 ? S.gold : S.hot, crX[i], crY[i], crW[i] * 0.5 + 1, 0.5 * a); }
    if (c.rare >= 2) crStreamers(c, t, a, i0, i1);
  }
  if (ha > 0.01){                                             // 頭
    g.save(); g.translate(crX[i0], crY[i0]); g.rotate(ang); g.scale(HS, HS);
    if (c.el === 'light') crHalo(c, t, ha);
    if (c.form === 'serpent') crHeadSerpent(c, t, ha, HS, lw); else crHeadOrb(c, t, ha, HS);
    g.restore();
  }
}
// 属性のとげ：体のふちから、うしろへ流れる小さな三角（炎のゆらぎ・氷の結晶・岩・いばら）。左右たがいちがいに並べる
function crSpikes(c, t, a, i0, i1, lw){
  const sp = c.E.spike, ev = sp[0], fl = Math.floor(t * 24), cs = Math.cos(sp[2]), sn = Math.sin(sp[2]);
  g.beginPath();
  for (let i = i0 + 2; i < i1 - 2; i += ev){
    if (i / (c.N - 1) > 0.86) break;
    const sd = ((i / ev) | 0) % 2 ? 1 : -1, nx = crNx[i] * sd, ny = crNy[i] * sd, tx = crNy[i], ty = -crNx[i], w = crW[i];
    let L = w * sp[1]; if (sp[3] === 1) L *= 0.55 + 1.0 * (0.5 + 0.5 * Math.sin(t * 17 + i * 2.4)) * (0.5 + 0.5 * Math.sin(t * 11.3 + i * 1.7)); else if (sp[3] === 2) L *= 0.4 + 1.2 * crH(i, fl);
    const bx = crX[i] + nx * w, by = crY[i] + ny * w, cx = crX[i + 1] + crNx[i + 1] * sd * crW[i + 1], cy = crY[i + 1] + crNy[i + 1] * sd * crW[i + 1];
    g.moveTo(bx, by); g.lineTo((bx + cx) / 2 + (nx * cs - tx * sn) * L, (by + cy) / 2 + (ny * cs - ty * sn) * L); g.lineTo(cx, cy); g.closePath();
  }
  g.fillStyle = c.col.rim; g.globalAlpha = 0.34 * c.E.rimA * a; g.fill();
  g.strokeStyle = c.col.rim; g.globalAlpha = 0.12 * c.E.rimA * a; g.lineWidth = lw * 2; g.stroke();
}
// SR 以上：頭のうしろから流れる、2 本の金の帯
function crStreamers(c, t, a, i0, i1){
  const m = c.U * c.sz, e = Math.min(i1, i0 + 2 + Math.round(c.N * 0.55));
  g.beginPath();
  for (let sd = -1; sd <= 1; sd += 2) for (let i = i0 + 1; i < e; i++){
    const s = (i - i0) / (e - i0), off = (crW[i] + (3 + 15 * s) * m * crQ[i]) * sd + Math.sin(t * 7 - i * 0.55 + sd) * 6 * s * m * crQ[i], x = crX[i] + crNx[i] * off, y = crY[i] + crNy[i] * off;
    if (i === i0 + 1) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.strokeStyle = c.col.gold; g.globalAlpha = 0.08 * a; g.lineWidth = 8 * Math.sqrt(m); g.stroke(); g.globalAlpha = 0.42 * a; g.lineWidth = 2.6 * Math.sqrt(m); g.stroke();
}
// 光の属性：頭のうしろの光の輪と、ゆっくり回る光の筋（頭の中で呼ぶ。長さ 1＝頭の長さ）
function crHalo(c, t, a){
  crDot(c.spr.ring, -0.05, 0, 0.72, 0.5 * a);
  g.beginPath();
  for (let k = 0; k < 7; k++){ const an = k / 7 * TAU + t * 0.9 + c.v.ph, L = 1.25 + 0.5 * crH(k, 3), w = 0.07; g.moveTo(-0.05, 0); g.lineTo(-0.05 + Math.cos(an - w) * L, Math.sin(an - w) * L); g.lineTo(-0.05 + Math.cos(an + w) * L, Math.sin(an + w) * L); }
  g.fillStyle = c.col.hot; g.globalAlpha = 0.1 * a; g.fill();
}
// 半分の輪郭（x, y の並び）を、左右対称の形にして経路に足す
function crSym(P){
  g.beginPath(); g.moveTo(P[0], 0);
  for (let k = 2; k < P.length; k += 2) g.lineTo(P[k], P[k + 1]);
  for (let k = P.length - 2; k >= 2; k -= 2) g.lineTo(P[k], -P[k + 1]);
  g.closePath();
}
// 蛇の頭（上から見た形）。向きは +x、長さが 1
const CR_HEAD_SERPENT = [0.6, 0, 0.5, 0.13, 0.3, 0.25, 0.05, 0.33, -0.2, 0.31, -0.42, 0.2];
function crHeadSerpent(c, t, a, HS, lw){
  const col = c.col, px = 1 / HS;
  // 舌：ときどき、ちろりと出る
  const fk = Math.sin(t * 9 + c.v.ph); if (fk > 0.2){ const L = 0.34 * (fk - 0.2) / 0.8;
    g.beginPath(); g.moveTo(0.58, 0); g.lineTo(0.6 + L, 0); g.lineTo(0.6 + L * 1.6, 0.09); g.moveTo(0.6 + L, 0); g.lineTo(0.6 + L * 1.6, -0.09);
    g.strokeStyle = col.acc; g.globalAlpha = 0.7 * a; g.lineWidth = lw * 0.8 * px; g.stroke(); }
  crSym(CR_HEAD_SERPENT); crPaint(c, a, px, 1.6, 1.2, lw);
  crDot(c.spr.soft, 0.05, 0, 0.4, 0.2 * c.E.core * a);
  crDot(c.spr.hot, 0.24, 0.17, 0.1, a); crDot(c.spr.hot, 0.24, -0.17, 0.1, a);
}
// 玉：中の透けた球と、まわりを回る小さな光
function crHeadOrb(c, t, a, HS){
  const S = c.spr, ua = CR_UNDER * c.E.under * 1.3 * a;
  if (ua > 0.004){ g.globalCompositeOperation = 'source-over'; crDot(S.dark, 0, 0, 1.05, Math.min(0.9, ua)); g.globalCompositeOperation = 'lighter'; }
  crDot(S.soft, 0, 0, 1.6, 0.18 * a); crDot(S.ring, 0, 0, 1.0, 0.85 * a); crDot(S.soft, 0, 0, 0.5, 0.3 * a);
  for (let k = 0; k < 2 + c.rare; k++){ const ph = t * (7 + k * 1.3) + k * 2.4 + c.v.ph, tl = k * 1.1 + c.v.ph, ox = Math.cos(ph) * 1.5, oy = Math.sin(ph) * 0.55, cs = Math.cos(tl), sn = Math.sin(tl);
    crDot(k === 0 && c.rare >= 2 ? S.gold : S.hot, ox * cs - oy * sn, ox * sn + oy * cs, 0.3, 0.8 * a); }
}

// ---- 姿から光へ：頭の位置の「玉」（光の輪・にじみ・まわりを回る小さな光）と、その尾 ----
// ほどけるにつれて濃くなる。ほどける途中で、ひと息のきらめき（輪がひとつ広がる）。
// 命中：的の位置で、ひと息ふくらんで弾けて消える。はずれ：そのまま通りぬけ、小さくなって奥へ消える
function crMeltOrb(c, t, a, el, mt, ang, i0){
  const S = c.fl, m = c.U * c.sz, spN = Math.min(1, flVt(S.P, Math.min(c.dur, t - c.t0)) / S.P.vMax), sp = c.spr;
  let x = crX[i0], y = crY[i0], HB = Math.max(CR_ORB_MIN, CR_ORB_HEAD * m * crQ[i0] * (1 + 0.25 * spN)), oa = a * flSm(mt / 0.7);
  if (c.end && c.hit){ const u = Math.min(1, el / 0.12); x = c.tx; y = c.ty; HB *= 1 + 1.4 * u; oa = (1 - u) * (1 - u); }       // 命中：的の位置で弾ける
  else if (c.end){ const e = Math.min(1, el / CR_END_SEC); HB *= 1 - 0.65 * e; }                                                  // はずれ：小さくなりながら、奥へ
  if (oa > 0.004){ g.save(); g.translate(x, y); g.rotate(ang); g.scale(HB, HB); crHeadOrb(c, t, oa, HB); g.restore();
    if (c.el !== 'dark'){ crDot(sp.soft, x, y, HB * 2.3, CR_ORB_GLOW[0] * oa); crDot(sp.hot, x, y, HB * 0.5, CR_ORB_GLOW[1] * oa); } }
  if (!S.sparkT && mt >= 0.5 && c.dt > 0) S.sparkT = t;
  if (S.sparkT && !c.end){ const u = (t - S.sparkT) / 0.32; if (u < 1){ const R = HB * (1.2 + 3.4 * (1 - Math.pow(1 - u, 3))), k = Math.pow(1 - u, 1.5);
    crDot2(sp.ring, x, y, R, R, 0.6 * k * a); crDot2(sp.hot, x, y, HB * 3.2 * (1 - 0.5 * u), HB * 0.14, 0.55 * k * a); crDot2(sp.hot, x, y, HB * 0.14, HB * 2.2 * (1 - 0.5 * u), 0.45 * k * a); } }
}
// 光の玉の尾：節の帯を、いくつかの区切りに分けて塗る（うしろほど淡く）。ふちの線は、両側だけを引く（区切りの線は出さない）
function crOrbTail(c, t, a, lw, i0, i1){
  const E = c.E, col = c.col, n = i1 - i0; if (n < 3 || a <= 0.004) return;
  const K = 5, step = Math.max(2, Math.ceil((n - 1) / K)), ra = E.rimA * CR_RIM, side = (i, sd) => [crX[i] + crNx[i] * crW[i] * sd, crY[i] + crNy[i] * crW[i] * sd];
  for (let j0 = i0; j0 < i1 - 1; j0 += step){
    const j1 = Math.min(i1 - 1, j0 + step), s = ((j0 + j1) / 2 - i0) / (n - 1), k = a * Math.pow(1 - s, 1.3);
    if (k < 0.004) continue;
    g.beginPath(); for (let i = j0; i <= j1; i++){ const p = side(i, 1); i === j0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); } for (let i = j1; i >= j0; i--){ const p = side(i, -1); g.lineTo(p[0], p[1]); } g.closePath();
    const ua = CR_UNDER * E.under * 0.35 * k; if (ua > 0.004){ g.globalCompositeOperation = 'source-over'; g.fillStyle = col.under; g.globalAlpha = Math.min(0.9, ua); g.fill(); g.globalCompositeOperation = 'lighter'; }
    g.fillStyle = col.fill; g.globalAlpha = Math.min(1, E.fillA * 1.1 * k); g.fill();
    g.beginPath(); for (const sd of [1, -1]) for (let i = j0; i <= j1; i++){ const p = side(i, sd); i === j0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); }
    g.strokeStyle = col.rim; g.globalAlpha = ra * 0.07 * k; g.lineWidth = lw * 3.5; g.stroke(); g.globalAlpha = ra * 0.2 * k; g.lineWidth = lw * 1.7; g.stroke(); g.globalAlpha = Math.min(1, ra * 0.6 * k); g.lineWidth = lw * 0.8; g.stroke();
  }
}
