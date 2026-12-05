'use strict';
// ---- 詠唱の魔法の飛び方：立体の道すじ ----
// ひとつの立体の道すじから、位置・大きさ・姿勢を全部決める。姿勢を後から縛らない。見ばえは、道すじの選び方で確保する。
// 舞台：撃った瞬間の端末の向きを基準にした、空間に固定の座標（右 eX・上 eY・奥 eD。仮のカメラは原点）。
//       出口 P0 は、魔法陣の芯のあたりの画面の位置で、奥行き FL_D0。的 P1 は、的の向きで、奥行き FL_D0 / FL_QE。
//       体長 Lb は、出口で、姿の大きさ（px）になるように決める（Lb＝Lpx·D0/FC）。
//       画面に出すときは、そのときの端末の向き（cam）で、ふつうの遠近に落とす（撃ったあとに振り向けても、道すじは空間に残る）。
// 道すじ：出口 → 的の、3 次のベジェ曲線 1 本（曲がりは 1 回）。出だしの向きは、奥＋横＋上（視線からずらす）、
//         終わりは、横・上から的へ合流する向き。動きの型（FL_MO）ごとの好みに沿って候補を並べ、
//         曲がりの半径が体長の FL_RMIN 倍を切らず、視線から外れて見え、画面に収まるものを選ぶ。
// 速さ：出だしはゆっくり大きく、終わりへ向けて、ぐんと伸びる（FL_WT。止まる・戻るはなし）。
// 姿勢：前＝道すじの接線（速度の向き）そのもの。上＝世界の上（狼は坂の面の法線）を、前に直交させたもの。
//       そこへ、横向きの加速度に比例したバンク（上限つき）を、前の軸まわりに足す。
// 体：体の各所（前後の位置 x）は、頭より「道のり (0.5−x)·体長」手前の道すじの点の位置と向きを使う（mesh.js）。
// 姿から光へ：ポリゴンの姿は、飛行の中ほどで、うしろから光にほどけ、終わりは光の玉と尾だけになって、的へ（FL_MELT）。
// 緩急：飛び出した直後だけ、演出の時計を一瞬ゆっくりにする（FL_SLOW。main.js が、毎コマ dt にかける）。
// 遊び：鳥は、前の軸まわりに横転を 1 回。竜は、道すじの途中に、ねじの形の輪を 1 つ差しこむ。
// creature.js から呼ばれる入口：flDur（秒数）、flSetup（撃った瞬間に道すじを作る）、flAt（時刻 → 画面の位置と大きさ）、
//   flK（陣を通る判定用の進み具合）、flMelt（姿から光への進み具合）、flTempo（緩急。main.js から）。

// ---- 調整用の値 ----
const FL_DT = 1 / 240;                 // 時間の表の刻み（秒）
const FL_D0 = 1, FL_QE = 0.38;         // 出口の奥行き・着くときの大きさ（的の奥行き＝FL_D0 / FL_QE）
const FL_K0 = 0.05;                    // 出口の画面の位置（ビームの道すじの進み具合）
const FL_BACK = 0.35;                  // 道すじを選ぶとき、背中の側から見える時間を、どれだけ重く見るか
const FL_LEAD = 4;                     // 道すじを選ぶとき、光の玉になる時刻に、的から画面の上で離れている（最後に、長い距離を一気に飛べる）ことを、どれだけ重く見るか
const FL_REV = 0.22;                   // 頭から尾まで形になる秒数
const FL_RMIN = 1.5;                   // 曲がりの半径の下限（体長の何倍）
const FL_DUR_K = 1.12, FL_DUR_LIM = [1.24, 1.6];      // 道すじの秒数の倍率と、下限・上限（演出の時計で）
const FL_DUR_DRAGON = 0.64;            // 竜は、輪の間、時計をゆっくりにするので、その分だけ短く
// 動きの型：k0・k1＝出だし・終わりの向きを、まっすぐの向きからずらす量の好み（実際の量は、候補から選ぶ）、
//           psi0・psi1＝ずらす向き（0＝横、π/2＝上）、dur＝秒数（速さがふつうのとき）
const FL_MO = {
  homing:     { k0: 0.6, k1: 0.35, psi0: 0.45, psi1: 0.3, dur: 1.15 },
  serpentine: { k0: 0.8, k1: 0.45, psi0: 0.2,  psi1: 0.1, dur: 1.30 },
  orbit:      { k0: 1.0, k1: 0.5,  psi0: 0.5,  psi1: 0.4, dur: 1.35 },
  spiral:     { k0: 0.8, k1: 0.4,  psi0: 0.9,  psi1: 0.8, dur: 1.30 },
  zigzag:     { k0: 0.9, k1: 0.55, psi0: 0.1,  psi1: 0.0, dur: 1.20 },
  charge:     { k0: 0.4, k1: 0.2,  psi0: 0.4,  psi1: 0.2, dur: 1.10 },
};
// 姿ごと：dpsi＝ずらす向きに足す分（上寄りにする）、qw＝型の向きから離れることへの罰の重さ、
//         flex＝体を道すじに沿わせる強さ（0 まっすぐ〜1 しっかり）、bank＝バンクの上限（rad）、
//         plane＝坂の面の上を駆ける（狼）、flap＝動きのコマの進め方
const FL_FORM = {
  bird:    { dpsi: 0.2, flex: 0.35, bank: 0.75, flap: 'bird' },
  dragon:  { dpsi: 0.0, flex: 1.0,  bank: 0.5,  flap: 'dragon' },
  wolf:    { dpsi: 0.0, flex: 0.4,  bank: 0.05, plane: true, flap: 'run' },
  fish:    { dpsi: 0.7, qw: 0.6, flex: 0.5, bank: 0.25, flap: 'swim' },
  serpent: { dpsi: 0.1, flex: 1.0,  bank: 0,    flap: 'none' },
  orb:     { dpsi: 0.2, flex: 1.0,  bank: 0,    flap: 'none' },
  // 生き物でない姿（shot.js）：bend＝ふくらみの強さの倍率（小さいほど、まっすぐ）、lead＝FL_LEAD の代わり、
  //   dur＝秒数（速さがふつうのとき。動きの型によらない）、wt＝速さの配り方（FL_WT の代わり）、slow＝緩急（FL_SLOW の代わり）、
//   from＝出口を、陣の芯から横・上へずらす量（まっすぐ飛ぶ姿が、視線に重なって縮んで見えないように。横は、種で決まる左右）
  arrow:   { from: [0.32, -0.3], dpsi: 1.0, bend: 0.2, lead: 0, flex: 1, bank: 0, flap: 'none', dur: 0.8,  wt: [[0, 2.4], [0.25, 1.6], [1, 1.0]] },        // 矢：放たれた瞬間がいちばん速い。ごく浅い弧
  bullet:  { from: [0.22, -0.25], dpsi: 0.6, bend: 0.05, lead: 0, flex: 1, bank: 0, flap: 'none', dur: 0.46, wt: [[0, 1], [1, 1]], slow: [[0.015, 0.2, 0.14]] },      // 弾：いちばん速く、まっすぐ。出た直後だけ、ぐっとゆっくり
  blade:   { from: [0.1, -0.1], dpsi: 0.3, bend: 0.45, lead: 0, flex: 1, bank: 0, flap: 'none', dur: 1.0,  wt: [[0, 1.3], [0.4, 1.0], [1, 1.6]] },        // 刃：回りながら、浅い弧
  swarm:   { dpsi: 0.3, bend: 0.6,  lead: 0, flex: 1, bank: 0, flap: 'none', dur: 1.2,  wt: [[0, 1.5], [0.35, 0.8], [1, 2.6]] },        // 群れ：広がってから、的へ集まる
};
// 速さの配り方：飛行時間の割合 → 速さ（相対）。姿の間は、ゆっくり大きく → 光の玉で、ぐんと
const FL_WT = [[0, 0.6], [0.3, 0.58], [0.52, 0.9], [0.7, 2.0], [0.86, 3.4], [1, 4.0]];
// 姿から光へ：ほどけはじめ・ほどけ終わり（飛行時間の割合。演出の時計で）。竜は、輪を描き終えた所から（null＝輪の終わり＋0.02。2 つめは、ほどける長さ）
const FL_MELT = { bird: [0.36, 0.69], wolf: [0.34, 0.67], fish: [0.36, 0.69], dragon: [null, 0.2] };
const FL_MELT_W = 0.45;                // ほどけていく前線のぼかし（体長の割合）
// 緩急：[始まり, 長さ, いちばん遅いときの倍率]（発射からの時刻。演出の時計で）。いちばん大きく見える間だけ、ゆっくりにして、すっと戻す
const FL_SLOW = [[0.035, 0.085, 0.4]];
// 遊び：鳥の横転（飛行時間の割合 t0〜t1 で 1 回転）。竜の輪の時刻（飛行時間の割合）と、その間の時計の進み方
const FL_ROLL = [0.02, 0.48];
const FL_LOOP_T = [0.1, 0.6], FL_LOOP_SLOW = 0.42;

// ---- 小さな道具 ----
const flV = {
  add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
const flSm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const flPlat = w => w <= 0 || w >= 1 ? 0 : flSm(w / 0.3) * (1 - flSm((w - 0.55) / 0.45));       // 0 → 1 → 0 の、平らな山（すっと落として、すっと戻す）

// 着くまでの秒数（演出の時計で）
function flDur(form, motion, speed){
  const fm = FL_FORM[form]; if (fm && fm.dur) return fm.dur * (speed > 0 ? 0.85 : speed < 0 ? 1.2 : 1);
  const m = FL_MO[motion] || FL_MO.homing, d = m.dur * (speed > 0 ? 0.88 : speed < 0 ? 1.12 : 1) * FL_DUR_K;
  return Math.max(FL_DUR_LIM[0], Math.min(FL_DUR_LIM[1], d)) * (form === 'dragon' ? FL_DUR_DRAGON : 1);
}
// 遊びの中身：鳥は横転（道すじは変えず、前の軸まわりに回るだけ）。竜は輪（場所と大きさは flLoopPlan で決める）
function flPlaySpec(form, motion, side){
  if (form === 'bird') return { kind: 'roll', t0: FL_ROLL[0], t1: FL_ROLL[1], side: motion === 'spiral' ? -side : side };
  if (form === 'dragon') return { kind: 'coil' };
  return null;
}
// 横転の角度（道のりの割合 u で）
function flRollAt(pl, u){
  if (u <= pl.u0 || u >= pl.u1) return 0;
  return pl.side * TAU * flEase((u - pl.u0) / (pl.u1 - pl.u0));
}
// 0 → 1。はじめと終わりの 1/4 で、なめらかに加速・減速し、間は一定の速さ（いちばん速い所が、なるべく遅くなる形）
function flEase(w){ const e = 0.25, k = 1 / (1 - e); return w < e ? k * w * w / (2 * e) : w > 1 - e ? 1 - k * (1 - w) * (1 - w) / (2 * e) : k * (w - e / 2); }

// ---- 速さと時計 ----
// 速さ（相対）を、飛行時間の割合 τ で
function flWBase(tau, P){
  if (tau <= 0) return P[0][1];
  for (let i = 1; i < P.length; i++) if (tau <= P[i][0]){ const w = (tau - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * flSm(w); }
  return P[P.length - 1][1];
}
// 竜（輪あり）は、見かけの速さ r を決めて、時計の遅れで割る
function flW(tau, lp, wt = FL_WT){
  if (lp && lp.r){ const [A, B, C] = flLoopShape(lp, tau); return (lp.r[0] * A + lp.r[1] * B + lp.r[2] * C) / flLoopClock(lp, tau); }
  return flWBase(tau, wt);
}
// 竜：輪の間の時計の進み方（輪に入ると FL_LOOP_SLOW へ落とし、輪の終わりで、すっと戻す）
function flLoopClock(lp, tau){ return 1 - (1 - FL_LOOP_SLOW) * flSm((tau - lp.ta) / 0.06) * (1 - flSm((tau - lp.tb + 0.02) / 0.08)); }
// 竜：見かけの速さの形。A＝出てくる所、B＝輪、C＝輪のあと（光の玉。終わりへ向けて伸びる）。A + B + C ＝ 1
function flLoopShape(lp, tau){ const A = 1 - flSm((tau - lp.ta + 0.03) / 0.06), C = tau <= lp.tb ? 0 : Math.pow((tau - lp.tb) / (1 - lp.tb), 0.8); return [A, Math.max(0, 1 - A - C), C]; }
// 緩急：演出の時計の進み方（発射からの時刻 tl。演出の時計で）
function flTempoAt(c, tl){
  let k = 1;
  for (const [a, d, m] of c.fl.fm.slow || FL_SLOW){ const w = (tl - a) / d; if (w > 0 && w < 1) k = Math.min(k, 1 - (1 - m) * flPlat(w)); }
  const lp = c.fl.P.lp; if (lp && lp.r) k *= flLoopClock(lp, tl / c.dur);      // 竜：輪の間も、ゆっくり
  return k;
}
function flTempo(t){ const c = crt; return c && c.fl && !c.end && phase === 'fire' ? flTempoAt(c, t - c.t0) : 1; }
// 姿から光への進み具合（0＝姿、1＝光の玉だけ）
function flMelt(c, tl){ const S = c.fl; if (!S || S.ms == null) return 0; if (c.end) return 1; return flSm((tl / c.dur - S.ms) / (S.me - S.ms)); }
// 体の前後の位置 x（頭 +0.5 〜 尾 −0.5）の、見えている度合い（うしろからほどける）
function flShown(mt, x){ if (mt <= 0) return 1; if (mt >= 1) return 0; const d = 0.5 - x, W = FL_MELT_W; return 1 - flSm((mt * (1 + W) - (1 - d)) / W); }

// ---- 道すじ ----
// o：{ eX, eY, eD（舞台の向き。空間の単位ベクトル）, up（世界の上）, P0, P1（空間の点）, side, mo, fm, Lb, T, lim（画面の端）, play, loop }
// 返す物：道のりの表（位置・前・上・右・曲がり・バンク）と、時間の表（道のり・速さ）
function flBuildPath(o){
  const V = flV, { eX, eY, P0, P1, side, mo, fm, Lb, T } = o, wt = fm.wt || FL_WT, kb = fm.bend || 1, lead = fm.lead != null ? fm.lead : FL_LEAD;
  const L01 = V.len(V.add(P1, P0, -1)), ch = V.norm(V.add(P1, P0, -1));        // ch：出口から的へ、まっすぐの向き（ふくらみは、これを基準に）
  let N = null;                                                         // 狼：坂の面の法線（出口と的を通り、横 eX を含む面）
  if (fm.plane){ N = V.norm(V.cross(V.add(P1, P0, -1), eX)); if (V.dot(N, eY) < 0) N = V.mul(N, -1); }
  const inPlane = v => N ? V.norm(V.add(v, N, -V.dot(v, N))) : V.norm(v);
  // 候補を並べて、いちばん良いものを選ぶ：ふくらみの強さ k（出だし・終わり）× ずらす向き q × 出だし・終わりの向きを保つ長さ a・b。
  //   条件：曲がりの半径 ≥ 体長の FL_RMIN 倍。点数：視線と進む向きが 30° 以上の時間の割合 ＋ 背中の側から見える時間 − 画面の外に頭が出ている時間
  //         − 型の形からの離れ ＋ 光の玉になる時刻に、的から離れていること（竜は、輪を描ける所で、進む向きが視線から外れていること）
  const NU = 48, SF = [0];
  for (let i = 1; i <= NU; i++){ let a = 0; for (let k = 0; k < 8; k++) a += flW((i - 1 + (k + 0.5) / 8) / NU, null, wt) / 8; SF.push(SF[i - 1] + a); }
  for (let i = 0; i <= NU; i++) SF[i] /= SF[NU];                                     // 時刻 i/NU に、道のりのどれだけ進んでいるか
  const Xp = V.norm(V.add(eX, ch, -V.dot(eX, ch))), Yp = V.cross(ch, Xp), Yq = V.dot(Yp, eY) < 0 ? V.mul(Yp, -1) : Yp;
  const dirAt = psi => V.add(V.mul(Xp, side * Math.cos(psi)), Yq, Math.sin(psi));
  let best = null; const top = [];
  const tryOne = (q0, q1, k0, k1, a, b) => {
    if (k0 < 0 || k1 < 0 || a < 0.15 || b < 0.15) return;
    const T0 = inPlane(V.add(ch, dirAt(mo.psi0 + fm.dpsi + q0), k0 * kb)), T1 = inPlane(V.add(ch, dirAt(mo.psi1 + fm.dpsi + q1), -k1 * kb));
    const B1 = V.add(P0, T0, a * L01), B2 = V.add(P1, T1, -b * L01);
    const r = flScore(P0, B1, B2, P1, SF, o); r.ok = r.rMin >= FL_RMIN * Lb;
    r.sc = r.frac + (fm.plane ? 0 : FL_BACK * r.back) - 1.5 * r.off - 0.06 * (Math.abs(k0 - mo.k0) + Math.abs(k1 - mo.k1)) - (fm.qw || 0.05) * (Math.abs(q0) + Math.abs(q1)) + (o.loop ? -3 * r.lat : lead * Math.min(r.lead, 0.5));
    if (o.loop && r.ok){ r.B = [B1, B2]; r.k = [k0, k1, q0, q1]; r.a = a; r.b = b; top.push(r); }
    if (!best || (r.ok && (!best.ok || r.sc > best.sc)) || (!r.ok && !best.ok && r.rMin > best.rMin)){ r.k = [k0, k1, q0, q1]; r.a = a; r.b = b; r.B = [B1, B2]; best = r; }
  };
  for (const q0 of [-0.6, -0.3, 0, 0.3, 0.6]) for (const q1 of [-0.3, 0, 0.3, 0.6, 0.9]) for (const k0 of [0.4, 0.9, 1.5]) for (const k1 of [0.4, 0.9, 1.5]) for (const a of [0.3, 0.5]) for (const b of [0.3, 0.5]) tryOne(q0, q1, k0, k1, a, b);
  for (let pass = 0; pass < 2; pass++){ const [K0, K1, Q0, Q1] = best.k, A = best.a, Bb = best.b, st = pass ? 0.05 : 0.1;
    for (const d0 of [-2, -1, 0, 1, 2]) for (const d1 of [-2, -1, 0, 1, 2]) for (const da of [-1, 0, 1]) for (const db of [-1, 0, 1]) tryOne(Q0, Q1, K0 + d0 * st * 2, K1 + d1 * st * 2, A + da * st, Bb + db * st); }
  // 遊び：竜の輪は、場所・大きさ・向き・その間の速さを、ここで決める（画面の中に収まり、カメラへ近づかないもの）。鳥の横転は、時刻から道のりの割合へ
  const pl = o.play; let lp = null;
  if (pl && pl.kind === 'coil' && top.length){
    // 竜：輪と、輪のあとの道すじまで作ってみて、いちばん良い元の道すじを選ぶ（輪を出た所から、的へ、画面の上で長く飛べるもの）
    top.sort((x, y) => y.sc - x.sc); const seen = new Set(); let bb = null;
    for (const r of top){ const key = r.k.map(v => v.toFixed(1)).join(); if (seen.has(key)) continue; seen.add(key); if (seen.size > 14) break;
      const l = flLoopPlan(P0, r.B[0], r.B[1], P1, Lb, o); if (!l) continue; const po = flPostPlan(l.pE, l.tA, P1, Lb, o); if (!po) continue;
      const sc = 0.3 * r.sc + l.sc + 3 * Math.min(po.arc, 0.6) + Math.min(po.L, 1.6) * 0.3; if (!bb || sc > bb.sc) bb = { sc, r }; }
    if (bb) best = bb.r;
  }
  if (pl && pl.kind === 'coil'){ lp = flLoopPlan(P0, best.B[0], best.B[1], P1, Lb, o); pl.plan = lp; if (!lp){ o.play = null; o.loop = false; }
    else { const po = flPostPlan(lp.pE, lp.tA, P1, Lb, o); if (po){ pl.post = po; flLoopSpeed(lp, lp.sA, lp.Ll, po.L); } else { pl.plan = lp = null; o.play = null; o.loop = false; } } }
  else if (pl && pl.kind === 'roll'){ const F = flCumW(); pl.u0 = flFAt(F, pl.t0); pl.u1 = flFAt(F, pl.t1); }
  const path = flSample(P0, best.B[0], best.B[1], P1, Lb, N, o.up, o.eD, o.play);
  // 時間の表：速さ w(τ)（竜の輪では、見かけの速さを時計の遅れで割ったもの）を、道のりにならして、全体で T 秒
  const nT = Math.ceil(T / FL_DT) + 2, SU = new Float32Array(nT), VU = new Float32Array(nT), iT = Math.min(nT - 1, Math.round(T / FL_DT));
  let acc = 0;
  for (let i = 0; i < nT; i++){ const u = Math.min(1, i * FL_DT / T), w0 = flW(u, lp, wt), w1 = flW(Math.min(1, (i + 1) * FL_DT / T), lp, wt); SU[i] = acc; VU[i] = w0; acc += 0.5 * (w0 + w1) * FL_DT / T; }
  const tot = SU[iT] || acc;
  for (let i = 0; i < nT; i++){ SU[i] = Math.min(1, SU[i] / tot) * path.L; VU[i] = VU[i] / tot * path.L / T; }
  let vMax = 0; for (let i = 0; i < nT; i++) vMax = Math.max(vMax, VU[i]);
  path.nT = nT; path.SU = SU; path.VU = VU; path.vMax = vMax; path.T = T; path.vEnd = VU[iT]; path.lp = lp;
  // バンク：横向きの加速度（v²·曲がりの右向きの成分）に比例、上限つき（tanh）。aRef は、速さの平均と体長から
  const vMean = path.L / T, aRef = vMean * vMean / (1.6 * Lb);
  for (let j = 0; j < path.nS; j++){
    const s = path.s0 + j * path.ds, v = Math.min(flVAt(path, s), 1.6 * vMean);      // 光の玉の加速では、傾けすぎない
    path.BK[j] = fm.bank * Math.tanh(v * v * path.KS[j] / aRef);
  }
  flFrames(path);
  return path;
}
// 速さ w の積分の表（飛行時間の割合 → 道のりの割合）
function flCumW(){ const n = 400, F = new Float64Array(n + 1); for (let i = 1; i <= n; i++) F[i] = F[i - 1] + 0.5 * (flW((i - 1) / n) + flW(i / n)) / n; for (let i = 0; i <= n; i++) F[i] /= F[n]; return F; }
function flFAt(F, tau){ const n = F.length - 1, x = Math.max(0, Math.min(n - 1e-6, tau * n)), i = x | 0; return F[i] + (F[i + 1] - F[i]) * (x - i); }
// 竜：輪のあとの道すじを、作り直す。輪を出た点 pA（向き tA）から的 P1 へ、画面の上で長い距離を、一気に飛べる弧にする。
//   この間は、体はほどけて光の玉になるので、曲がりの半径の下限は、ゆるめる（体長の 0.5 倍）。画面の中・カメラへ近づかない
const flPX = new Float64Array(61), flPY = new Float64Array(61), flPZ = new Float64Array(61);
const flHyp = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function flPostPlan(pA, tA, P1, Lb, o){
  const V = flV, ex = o.eX, ey = o.eY, ed = o.eD, lim = o.lim, ch = V.add(P1, pA, -1), chn = V.norm(ch), dA = V.dot(pA, ed);
  const sx = V.norm(V.add(ex, chn, -V.dot(ex, chn))), sy = V.cross(chn, sx);
  let best = null; const NB = 60, X = flPX, Y = flPY, Z = flPZ, e0 = ed[0], e1 = ed[1], e2 = ed[2];
  for (const a of [0.3, 0.6, 1.0, 1.5]) for (const b of [0.3, 0.6, 1.0, 1.4]) for (let j = 0; j < 12; j++) for (const kk of [0, 0.6, 1.2, 2]){
    const ps = TAU * j / 12, T1 = V.norm(V.add(chn, V.add(V.mul(sx, Math.cos(ps)), sy, Math.sin(ps)), -kk));     // 的へは、横から切りこむ
    const B1 = V.add(pA, tA, a * Lb), B2 = V.add(P1, T1, -b * Lb);
    for (let i = 0; i <= NB; i++){ const u = i / NB, w = 1 - u, c0 = w * w * w, c1 = 3 * w * w * u, c2 = 3 * w * u * u, c3 = u * u * u;
      X[i] = c0 * pA[0] + c1 * B1[0] + c2 * B2[0] + c3 * P1[0]; Y[i] = c0 * pA[1] + c1 * B1[1] + c2 * B2[1] + c3 * P1[1]; Z[i] = c0 * pA[2] + c1 * B1[2] + c2 * B2[2] + c3 * P1[2]; }
    let arc = 0, off = 0, grow = 0, L = 0, rMin = 1e9;
    let d = X[0] * e0 + Y[0] * e1 + Z[0] * e2, px = (X[0] * ex[0] + Y[0] * ex[1] + Z[0] * ex[2]) / d, py = (X[0] * ey[0] + Y[0] * ey[1] + Z[0] * ey[2]) / d;
    for (let i = 1; i <= NB; i++){
      d = X[i] * e0 + Y[i] * e1 + Z[i] * e2; const qx = (X[i] * ex[0] + Y[i] * ex[1] + Z[i] * ex[2]) / d, qy = (X[i] * ey[0] + Y[i] * ey[1] + Z[i] * ey[2]) / d;
      arc += flHyp(qx - px, qy - py, 0); px = qx; py = qy; L += flHyp(X[i] - X[i - 1], Y[i] - Y[i - 1], Z[i] - Z[i - 1]);
      off += Math.max(0, Math.abs(qx) - lim[0] * 0.88) + Math.max(0, Math.abs(qy) - lim[1] * 0.85); grow = Math.max(grow, dA / d - 1);
      if (i < NB){      // 3 点を通る円の半径（曲がりの半径）
        const abx = X[i] - X[i - 1], aby = Y[i] - Y[i - 1], abz = Z[i] - Z[i - 1], acx = X[i + 1] - X[i - 1], acy = Y[i + 1] - Y[i - 1], acz = Z[i + 1] - Z[i - 1];
        const ab = flHyp(abx, aby, abz), bc = flHyp(X[i + 1] - X[i], Y[i + 1] - Y[i], Z[i + 1] - Z[i]), ca = flHyp(acx, acy, acz);
        const ar = flHyp(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx); if (ar > 1e-12) rMin = Math.min(rMin, ab * bc * ca / (2 * ar)); } }
    if (rMin < 0.5 * Lb) continue;
    const sc = Math.min(arc, 1.0) + 0.3 * Math.min(L, 2.4) - 6 * off / NB - 6 * Math.max(0, grow - 0.02) - 0.05 * kk + 0.6 * (1 - Math.abs(V.dot(T1, V.norm(P1))));      // 的へは、なるべく横から（見かけの速さが落ちない）
    if (!best || sc > best.sc) best = { sc, B1, B2, arc, L };
  }
  return best;
}
// 竜：見かけの速さ（出てくる所 r0・輪 r1・終わり r2）を、輪がちょうど ta〜tb に、輪のあとが tb〜1 に収まるように解く（3 元 1 次）
function flLoopSpeed(lp, sA, Ll, Lpost){
  const n = 1200, M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++){ const u = (i + 0.5) / n, sh = flLoopShape(lp, u), c = flLoopClock(lp, u), seg = u < lp.ta ? 0 : u < lp.tb ? 1 : 2; for (let k = 0; k < 3; k++) M[seg][k] += sh[k] / c / n; }
  const Lt = sA + Ll + Lpost, rhs = [sA / Lt, Ll / Lt, Lpost / Lt];       // 道のりの割合で解く（全体の倍率は、時間の表で合わせる）
  const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-12) return;
  lp.r = [0, 1, 2].map(k => det(M.map((row, i) => row.map((v, j) => j === k ? rhs[i] : v))) / D);
}
// 竜の輪の計画：輪は、ねじの形（らせん 1 巻き）。画面に向いた円を 1 周しながら、少しずつ奥へ進む（輪の間にカメラへ近づかず、大きさは増えない）。
//   入る向き tA は、元の道すじの向きのまま（体の向き＝進む向き）。らせんの軸 h は、tA と角 (90°−β) をなす向きのうち、いちばん視線に沿うもの。
//   場所（道のりの 6〜46%）・半径 R・ねじの傾き β・回る向きを並べて、画面の中に収まり、輪が正面に見え、奥へ進みすぎないものを選ぶ
const FL_HS = new Float64Array(33).map((_, m) => Math.sin(TAU * m / 32)), FL_HC = new Float64Array(33).map((_, m) => Math.cos(TAU * m / 32));      // 輪の上の 32 点の sin・cos
function flLoopPlan(P0, B1, B2, P1, Lb, o){
  const V = flV, NB = 600, pts = [], cum = [0];
  const bz = u => { const a = 1 - u; return [0, 1, 2].map(i => a * a * a * P0[i] + 3 * a * a * u * B1[i] + 3 * a * u * u * B2[i] + u * u * u * P1[i]); };
  for (let i = 0; i <= NB; i++){ pts.push(bz(i / NB)); if (i) cum.push(cum[i - 1] + V.len(V.add(pts[i], pts[i - 1], -1))); }
  const Lbase = cum[NB], ex = o.eX, ey = o.eY, ed = o.eD, lim = o.lim;
  const at = s => { let i = 1; while (i < NB && cum[i] < s) i++; const w = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return { p: V.add(pts[i - 1], V.add(pts[i], pts[i - 1], -1), w), t: V.norm(V.add(pts[i], pts[i - 1], -1)) }; };
  const scr = q => { const d = V.dot(q, ed); return [V.dot(q, ex) / d, V.dot(q, ey) / d, d]; };
  let best = null;
  const ta = FL_LOOP_T[0], tb = FL_LOOP_T[1], D1 = V.dot(P1, ed), atC = new Map();
  for (let f = 0.06; f <= 0.47; f += 0.05) for (const Rk of [0.3, 0.36, 0.42, 0.5]) for (const tb0 of [0.05, 0.1, 0.16, 0.24, 0.34, 0.46, 0.6, 0.8]) for (const sg of [-1, 1]){
    const R = Rk * Lb, sA = f * Lbase, A = atC.get(f) || atC.set(f, at(sA)).get(f), tA = A.t, pA = A.p, sa = scr(pA), cb = 1 / Math.sqrt(1 + tb0 * tb0), sb = tb0 * cb;
    let w = V.add(ed, tA, -V.dot(ed, tA)); if (V.len(w) < 1e-3) continue; w = V.norm(w);
    const h = V.norm(V.add(V.mul(tA, sb), w, cb)), tS = V.norm(V.add(tA, h, -V.dot(tA, h))), nS = V.mul(V.cross(h, tS), sg), Ll = TAU * R / cb;
    const hel = th => V.add(V.add(V.add(pA, tS, R * Math.sin(th)), nS, R * (1 - Math.cos(th))), h, R * th * tb0);
    let off = 0, grow = 0;
    for (let m = 1; m <= 32; m++){ const th = TAU * m / 32, ka = R * FL_HS[m], kb = R * (1 - FL_HC[m]), kc = R * th * tb0;      // hel(th) を、配列を作らずに
      const qx = ((pA[0] + tS[0] * ka) + nS[0] * kb) + h[0] * kc, qy = ((pA[1] + tS[1] * ka) + nS[1] * kb) + h[1] * kc, qz = ((pA[2] + tS[2] * ka) + nS[2] * kb) + h[2] * kc;
      const d = qx * ed[0] + qy * ed[1] + qz * ed[2], s0 = (qx * ex[0] + qy * ex[1] + qz * ex[2]) / d, s1 = (qx * ey[0] + qy * ey[1] + qz * ey[2]) / d;
      off += Math.max(0, Math.abs(s0) - lim[0] * 0.8) + Math.max(0, Math.abs(s1) - lim[1] * 0.8); grow = Math.max(grow, sa[2] / d - 1); }
    const pE = hel(TAU), dE = V.dot(pE, ed), face = Math.abs(V.dot(h, V.norm(V.add(pA, nS, R)))), csz = R / V.dot(V.add(pA, nS, R), ed);
    const sE = scr(pE), s1 = scr(P1), lead = Math.hypot(sE[0] - s1[0], sE[1] - s1[1]);
    const sc = -8 * off / 32 - 20 * Math.max(0, grow - 0.01) + 1.0 * face + 1.2 * Math.min(csz, 0.28) - 0.4 * Math.max(0, sa[0] * sa[0] + sa[1] * sa[1] - 0.04) - 0.4 * f
      - 4 * Math.max(0, dE - 0.92 * D1) - 1.5 * Math.abs(dE / D1 - 0.82) + 3 * Math.min(lead, 0.6);      // 輪を出たら、的と同じくらいの奥で、的から離れた所（そこから、横へ一気に飛ぶ）
    if (!best || sc > best.sc) best = { sc, ta, tb, R, sA, tb0, h, tS, nS, tA, pE, Ll };
  }
  return best;
}
// 候補の点数：曲がりの半径の最小、視線と進む向きの角度が 30° 以上の時間の割合、背中の側から見える時間の割合、頭が画面の外にある時間の割合、
//             光の玉になる時刻に的から離れている量、（竜）輪を描ける所で進む向きが視線から外れている量・輪のあとの画面の上の長さ
const FL_NB = 48, flSX = new Float64Array(FL_NB + 1), flSY = new Float64Array(FL_NB + 1), flSZ = new Float64Array(FL_NB + 1), flTX = new Float64Array(FL_NB + 1), flTY = new Float64Array(FL_NB + 1), flTZ = new Float64Array(FL_NB + 1), flCU = new Float64Array(FL_NB + 1);
function flScore(P0, B1, B2, P1, SF, o){
  const NB = FL_NB, X = flSX, Y = flSY, Z = flSZ, TX = flTX, TY = flTY, TZ = flTZ, cum = flCU; let rMin = 1e9;
  const ax = B1[0] - P0[0], ay = B1[1] - P0[1], az = B1[2] - P0[2], bx = B2[0] - B1[0], by = B2[1] - B1[1], bz = B2[2] - B1[2], cx = P1[0] - B2[0], cy = P1[1] - B2[1], cz = P1[2] - B2[2];
  for (let i = 0; i <= NB; i++){
    const u = i / NB, a = 1 - u, w0 = a * a * a, w1 = 3 * a * a * u, w2 = 3 * a * u * u, w3 = u * u * u;
    X[i] = w0 * P0[0] + w1 * B1[0] + w2 * B2[0] + w3 * P1[0]; Y[i] = w0 * P0[1] + w1 * B1[1] + w2 * B2[1] + w3 * P1[1]; Z[i] = w0 * P0[2] + w1 * B1[2] + w2 * B2[2] + w3 * P1[2];
    const k0 = 3 * a * a, k1 = 6 * a * u, k2 = 3 * u * u, dx = k0 * ax + k1 * bx + k2 * cx, dy = k0 * ay + k1 * by + k2 * cy, dz = k0 * az + k1 * bz + k2 * cz;
    const ex = 6 * a * (bx - ax) + 6 * u * (cx - bx), ey = 6 * a * (by - ay) + 6 * u * (cy - by), ez = 6 * a * (bz - az) + 6 * u * (cz - bz);
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, qx = dy * ez - dz * ey, qy = dz * ex - dx * ez, qz = dx * ey - dy * ex, kk = Math.sqrt(qx * qx + qy * qy + qz * qz) / (l * l * l);
    if (kk > 1e-9 && 1 / kk < rMin) rMin = 1 / kk;
    TX[i] = dx / l; TY[i] = dy / l; TZ[i] = dz / l;
    cum[i] = i ? cum[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1], Z[i] - Z[i - 1]) : 0;
  }
  const L = cum[NB], NU = SF.length - 1, c30 = Math.cos(Math.PI / 6), eX = o.eX, eY = o.eY, eD = o.eD, up = o.up; let good = 0, off = 0, back = 0, b = 0, lead = 0;
  for (let i = 0; i < NU; i++){
    const s = (SF[i] + SF[i + 1]) / 2 * L; while (b < NB - 1 && cum[b + 1] < s) b++;
    const px = X[b], py = Y[b], pz = Z[b], pl = Math.sqrt(px * px + py * py + pz * pz);
    if ((px * TX[b] + py * TY[b] + pz * TZ[b]) / pl < c30) good++;
    { const tu = up[0] * TX[b] + up[1] * TY[b] + up[2] * TZ[b], ux = up[0] - tu * TX[b], uy = up[1] - tu * TY[b], uz = up[2] - tu * TZ[b], ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
      if (-(px * ux + py * uy + pz * uz) / (ul * pl) > 0.17) back++; }                   // カメラが、体の上の側（背中の側）にある
    const D = px * eD[0] + py * eD[1] + pz * eD[2];
    if (Math.abs((px * eX[0] + py * eX[1] + pz * eX[2]) / D) > o.lim[0] || Math.abs((px * eY[0] + py * eY[1] + pz * eY[2]) / D) > o.lim[1]) off++;
    if (i === Math.round(NU * 0.7)){ const D1 = P1[0] * eD[0] + P1[1] * eD[1] + P1[2] * eD[2];        // 光の玉になる時刻に、的から画面の上でどれだけ離れているか
      lead = Math.hypot((px * eX[0] + py * eX[1] + pz * eX[2]) / D - (P1[0] * eX[0] + P1[1] * eX[1] + P1[2] * eX[2]) / D1, (px * eY[0] + py * eY[1] + pz * eY[2]) / D - (P1[0] * eY[0] + P1[1] * eY[1] + P1[2] * eY[2]) / D1); }
  }
  let lat = 1;                                                   // 竜：道のりの 6〜50% で、進む向きが視線からいちばん外れる所（輪が、カメラへ戻らずに描ける）
  if (o.loop) for (let i = 1; i < NB; i++){ if (cum[i] < 0.06 * cum[NB] || cum[i] > 0.5 * cum[NB]) continue; const pl = Math.hypot(X[i], Y[i], Z[i]); lat = Math.min(lat, Math.abs(X[i] * TX[i] + Y[i] * TY[i] + Z[i] * TZ[i]) / pl); }
  return { rMin, frac: good / NU, off: off / NU, back: back / NU, lead, lat };
}
// 道のり s の所の速さ（s は時間で単調に増える）
function flVAt(P, s){
  if (s <= 0) return P.VU[0]; if (s >= P.L) return P.VU[P.nT - 1];
  let lo = 0, hi = P.nT - 1; while (hi - lo > 1){ const m = (lo + hi) >> 1; if (P.SU[m] < s) lo = m; else hi = m; }
  return P.VU[lo];
}
// ベジェを道のりで並べ直す。前後に、延長をつける（体が出口より手前・的より先にあるとき用）
function flSample(P0, B1, B2, P1, Lb, N, up, eD, pl){
  const V = flV, pts = []; let NB = 1200, cum = [0];
  const bz = u => { const a = 1 - u; return [0, 1, 2].map(i => a * a * a * P0[i] + 3 * a * a * u * B1[i] + 3 * a * u * u * B2[i] + u * u * u * P1[i]); };
  for (let i = 0; i <= NB; i++){ pts.push(bz(i / NB)); if (i) cum.push(cum[i - 1] + V.len(V.add(pts[i], pts[i - 1], -1))); }
  let UBp = new Float32Array(NB + 1); for (let i = 0; i <= NB; i++) UBp[i] = cum[i] / cum[NB];      // もとの道のりの割合（遊びの場所を決める物差し）
  if (pl && pl.kind === 'coil'){
    // 竜：道すじの途中（道のり sA）に、輪を差しこむ。場所・大きさ・面の向きは flLoopPlan で決めてある。
    //   輪を回りおえたら、flPostPlan で作り直した道すじを通って、的へ
    const lp = pl.plan; let ia = 1; while (ia < NB - 1 && cum[ia] < lp.sA) ia++;
    const pA = pts[ia], R = lp.R, nC = Math.ceil(lp.Ll / (Lb / 25)), C = [];
    for (let k = 1; k <= nC; k++){ const th = TAU * k / nC; C.push(V.add(V.add(V.add(pA, lp.tS, R * Math.sin(th)), lp.nS, R * (1 - Math.cos(th))), lp.h, R * th * lp.tb0)); }
    const pE = C[C.length - 1];
    const u0 = cum[ia] / cum[NB]; pl.u0 = u0; pl.u1 = u0 + 1e-4;
    { const q = pl.post, m = 400, post = []; for (let i = 0; i <= m; i++){ const u = i / m, w = 1 - u; post.push([0, 1, 2].map(k => w * w * w * pE[k] + 3 * w * w * u * q.B1[k] + 3 * w * u * u * q.B2[k] + u * u * u * P1[k])); }
      const pc = [0]; for (let i = 1; i < post.length; i++) pc.push(pc[i - 1] + V.len(V.add(post[i], post[i - 1], -1)));
      cum.length = ia + 1; for (let i = 1; i < post.length; i++) cum.push(cum[ia] + pc[i]); pts.length = ia + 1; for (let i = 1; i < post.length; i++) pts.push(post[i]); NB = pts.length - 1; }
    const L0b = cum[NB];
    const np = pts.slice(0, ia + 1).concat(C.slice(0, -1), pts.slice(ia).map((q, i) => i ? q : pE)), nU = [];      // 輪の終わり pE から、作り直した道すじへ
    for (let i = 0; i <= ia; i++) nU.push(cum[i] / L0b);
    for (let k = 0; k < C.length; k++) nU.push(pl.u0 + (pl.u1 - pl.u0) * (k + 1) / (C.length + 1));
    for (let i = ia; i <= NB; i++) nU.push(pl.u1 + (1 - pl.u1) * (cum[i] - cum[ia]) / (L0b - cum[ia]));
    pts.length = 0; for (const q of np) pts.push(q); NB = pts.length - 1; UBp = Float32Array.from(nU); cum = [0];
    for (let i = 1; i <= NB; i++) cum.push(cum[i - 1] + V.len(V.add(pts[i], pts[i - 1], -1)));
  }
  const L = cum[NB], ext0 = 2.2 * Lb, ext1 = 12 * Lb, ds = Lb / 60, s0 = -ext0, nS = Math.ceil((L + ext0 + ext1) / ds) + 1;
  const PX = new Float32Array(nS * 3), FW = new Float32Array(nS * 3), UP = new Float32Array(nS * 3), RT = new Float32Array(nS * 3), KS = new Float32Array(nS), BK = new Float32Array(nS);
  const UB = new Float32Array(nS), XR = pl && pl.kind === 'roll' ? new Float32Array(nS) : null;
  const t0 = V.norm(V.add(pts[1], pts[0], -1)), t1 = V.norm(V.add(pts[NB], pts[NB - 1], -1));
  // 出口より手前の、仮の道すじ：出口の向き t0 から、奥の向き eD を抜いた向き（陣の面に沿う向き）へ、さかのぼって曲がる弧。
  // こうすると、陣を出る前の体（尾のほう）が、カメラへ近づきすぎない（大きく写りすぎない）
  const Rp = FL_RMIN * Lb, ed = eD, dn = V.dot(ed, t0), nP0 = V.add(ed, t0, -dn), nl = V.len(nP0), nP = nl > 1e-4 ? V.mul(nP0, 1 / nl) : [0, 0, 0], thM = nl > 1e-4 ? Math.asin(Math.max(0, Math.min(1, dn))) : 0;
  const nD0 = V.add(ed, t1, -V.dot(ed, t1)), nD = V.len(nD0) > 1e-3 ? V.norm(nD0) : [0, 0, 0];
  let b = 0;
  for (let j = 0; j < nS; j++){
    const s = s0 + j * ds; let p;
    if (s <= 0){ const th = Math.max(s / Rp, -thM); p = V.add(V.add(P0, t0, Rp * Math.sin(th)), nP, Rp * (1 - Math.cos(th)));      // 出口より手前：奥へ向かって曲がってきた弧
      if (s / Rp < -thM) p = V.add(p, V.add(V.mul(t0, Math.cos(thM)), nP, -Math.sin(thM)), s + thM * Rp); }
    else if (s >= L){ const e = s - L, Rb = 6 * Lb, th = Math.min(e / Rb, 0.25), rest = e - th * Rb;      // 的の先：はずれの弾が、そのまま通りぬけて、奥へ曲がっていく
      p = V.add(V.add(P1, t1, Rb * Math.sin(th)), nD, Rb * (1 - Math.cos(th))); if (rest > 0) p = V.add(p, V.add(V.mul(t1, Math.cos(th)), nD, Math.sin(th)), rest); }
    else { while (b < NB - 1 && cum[b + 1] < s) b++; const w = (s - cum[b]) / (cum[b + 1] - cum[b] || 1); p = V.add(pts[b], V.add(pts[b + 1], pts[b], -1), w); UB[j] = UBp[b] + (UBp[b + 1] - UBp[b]) * w; }
    if (s >= L) UB[j] = 1;
    PX[j * 3] = p[0]; PX[j * 3 + 1] = p[1]; PX[j * 3 + 2] = p[2];
  }
  // 前（接線）：となりの点の差。曲がり：接線の変化（なめらかにするため、少し広い間隔で）
  const h = 3;
  for (let j = 0; j < nS; j++){
    const a = Math.max(0, j - h), c = Math.min(nS - 1, j + h);
    const f = V.norm([PX[c * 3] - PX[a * 3], PX[c * 3 + 1] - PX[a * 3 + 1], PX[c * 3 + 2] - PX[a * 3 + 2]]);
    FW[j * 3] = f[0]; FW[j * 3 + 1] = f[1]; FW[j * 3 + 2] = f[2];
  }
  for (let j = 0; j < nS; j++){
    const a = Math.max(0, j - h), c = Math.min(nS - 1, j + h), dsj = (c - a) * ds;
    const kv = [(FW[c * 3] - FW[a * 3]) / dsj, (FW[c * 3 + 1] - FW[a * 3 + 1]) / dsj, (FW[c * 3 + 2] - FW[a * 3 + 2]) / dsj];
    const f = [FW[j * 3], FW[j * 3 + 1], FW[j * 3 + 2]], u0 = N || up;
    const u = V.norm(V.add(u0, f, -V.dot(u0, f))), r = V.cross(f, u);
    KS[j] = V.dot(kv, r);
    UP[j * 3] = u[0]; UP[j * 3 + 1] = u[1]; UP[j * 3 + 2] = u[2];
  }
  if (XR) for (let j = 0; j < nS; j++) XR[j] = flRollAt(pl, UB[j]);      // 鳥の横転：前の軸まわりの回転
  return { L, s0, ds, nS, PX, FW, UP, RT, KS, BK, UB, XR, play: pl };
}
// バンク（と横転）を入れた上・右（バンクは、まわりと少しならす）
function flFrames(P){
  const V = flV, n = P.nS, B = new Float32Array(n), h = 8;
  for (let j = 0; j < n; j++){ let s = 0, w = 0; for (let k = -h; k <= h; k++){ const q = Math.min(n - 1, Math.max(0, j + k)), ww = 1 - Math.abs(k) / (h + 1); s += P.BK[q] * ww; w += ww; } B[j] = s / w; }
  P.BK = B;
  for (let j = 0; j < n; j++){
    const bb = B[j] + (P.XR ? P.XR[j] : 0);
    const f = [P.FW[j * 3], P.FW[j * 3 + 1], P.FW[j * 3 + 2]], u = [P.UP[j * 3], P.UP[j * 3 + 1], P.UP[j * 3 + 2]], r = V.cross(f, u), cb = Math.cos(bb), sb = Math.sin(bb);
    const u2 = V.add(V.mul(u, cb), r, sb), r2 = V.add(V.mul(r, cb), u, -sb);
    P.UP[j * 3] = u2[0]; P.UP[j * 3 + 1] = u2[1]; P.UP[j * 3 + 2] = u2[2];
    P.RT[j * 3] = r2[0]; P.RT[j * 3 + 1] = r2[1]; P.RT[j * 3 + 2] = r2[2];
  }
}
// 道のり s の点：位置・前・上・右を out（12 個）へ
function flFrameAt(P, s, out){
  let fj = (s - P.s0) / P.ds; if (fj < 0) fj = 0; if (fj > P.nS - 1.001) fj = P.nS - 1.001; const j = fj | 0, w = fj - j, a = j * 3, b = a + 3;
  for (let k = 0; k < 3; k++){
    out[k] = P.PX[a + k] + (P.PX[b + k] - P.PX[a + k]) * w; out[3 + k] = P.FW[a + k] + (P.FW[b + k] - P.FW[a + k]) * w;
    out[6 + k] = P.UP[a + k] + (P.UP[b + k] - P.UP[a + k]) * w; out[9 + k] = P.RT[a + k] + (P.RT[b + k] - P.RT[a + k]) * w;
  }
  return out;
}
function flUB(P, s){ let fj = (s - P.s0) / P.ds; if (fj < 0) fj = 0; if (fj > P.nS - 1.001) fj = P.nS - 1.001; const j = fj | 0, w = fj - j; return P.UB[j] + (P.UB[j + 1] - P.UB[j]) * w; }
// 発射からの時刻 tl → 道のり・速さ
function flSAt(P, tl){ let fi = tl / FL_DT; if (fi < 0) return P.SU[0] + P.VU[0] * tl; if (fi > P.nT - 1.001) fi = P.nT - 1.001; const i = fi | 0, w = fi - i; return P.SU[i] + (P.SU[i + 1] - P.SU[i]) * w; }
function flVt(P, tl){ let fi = tl / FL_DT; if (fi < 0) fi = 0; if (fi > P.nT - 1.001) fi = P.nT - 1.001; const i = fi | 0, w = fi - i; return P.VU[i] + (P.VU[i + 1] - P.VU[i]) * w; }

// ---- 撃った瞬間に、道すじを作る ----
function flSetup(c){
  const mo = FL_MO[c.motion] || FL_MO.homing, fm = FL_FORM[c.form] || FL_FORM.orb, C = c.cam0, V = flV, T = c.dur;
  const eX = C.X.slice(), eY = C.Y.slice(), eD = [-C.Z[0], -C.Z[1], -C.Z[2]];
  const e = proj(zAt(BEAM_Z0, Z1, FL_K0)), fo = fm.from || [0, 0], x0 = (e[0] - W / 2) / FC + fo[0] * c.v.side, y0 = -(e[1] - H / 2) / FC + fo[1];
  const P0 = V.add(V.add(V.mul(eD, FL_D0), eX, x0 * FL_D0), eY, y0 * FL_D0);
  const td = V.norm(c.dir || fwd()), dd = Math.max(0.2, V.dot(td, eD)), P1 = V.mul(td, FL_D0 / FL_QE / dd);
  const Lpx = (c.f.len || c.f.nodes * c.f.gap) * c.U * c.sz * c.v.len, Lb = Lpx * FL_D0 / FC;
  const play = flPlaySpec(c.form, c.motion, c.v.side);
  const P = flBuildPath({ eX, eY, eD, up: [0, 0, 1], P0, P1, side: c.v.side, mo, fm, Lb, T, lim: [W / 2 / FC * 0.95, H / 2 / FC * 0.85], play, loop: !!(play && play.kind === 'coil') });
  // 姿から光へ：ほどけはじめ・終わり（竜は、輪を描き終えてから）
  let ms = null, me = null; const MT = c.mesh ? FL_MELT[c.form] : null;
  if (MT){ if (MT[0] == null){ ms = P.lp ? P.lp.tb + 0.02 : 0.36; me = Math.min(0.88, ms + MT[1]); } else { ms = MT[0]; me = MT[1]; } }
  const mAt = tau => ms == null ? 0 : flSm((tau - ms) / (me - ms));
  // 動きのコマ（くり返しの何回目か）。時間の表と同じ刻み
  const PH = new Float32Array(P.nT); let ph = c.form === 'bird' ? 0.05 : c.form === 'dragon' ? 0.75 : c.v.ph / TAU;
  for (let i = 0; i < P.nT; i++){
    const v = P.VU[i] / P.vMax, ac = i ? (P.VU[i] - P.VU[i - 1]) / FL_DT / (P.vMax / T) : 0;     // 速さ（最大を 1）・速さの伸び
    const pl = P.play;
    if (fm.flap === 'bird' && pl){ const pw = (flUB(P, P.SU[i]) - pl.u0) / (pl.u1 - pl.u0), k = pw > 0 && pw < 1 ? 0.3 : pw > -0.35 && pw <= 0 ? 1.7 : 1;
      ph += (0.9 + 2.6 * Math.max(0, Math.min(1.4, ac))) * k * FL_DT; }                         // 横転の前に強くはばたき、その間は滑る
    else if (fm.flap === 'bird') ph += (0.9 + 2.6 * Math.min(1.4, ac)) * FL_DT;                     // 伸びる所で強くはばたき、あとは滑る
    else if (fm.flap === 'dragon') ph += (0.8 + 1.1 * Math.min(1.4, ac)) * FL_DT;              // ゆっくり大きく
    else if (fm.flap === 'run') ph += P.VU[i] * FL_DT / (1.25 * Lb);                            // 進んだ道のりに合わせて足を運ぶ
    else if (fm.flap === 'swim') ph += (1.3 + 2.6 * v) * FL_DT;                                 // 速いほど、尾を速く振る
    else ph += 2.5 * FL_DT;
    if (ms != null && i){ const k = 1 - mAt(i * FL_DT / T); ph = PH[i - 1] + (ph - PH[i - 1]) * k; }      // 足の運び・はばたきは、姿の間だけ（ほどけるにつれて止まる）
    PH[i] = ph;
  }
  // 鳥：つばさの先の頂点（光の筋を引く）
  let tips = null; if (c.form === 'bird' && c.mesh){ const M = c.mesh; let a = 0, b = 0; for (let i = 0; i < M.n; i++){ if (M.V[i * 3 + 2] > M.V[a * 3 + 2]) a = i; if (M.V[i * 3 + 2] < M.V[b * 3 + 2]) b = i; } tips = [a, b]; }
  c.fl = { P, PH, Lb, Lpx, fm, ms, me, sparkT: 0, mem: 0, tips, tipH: [], gn: 0, gi: 0, gt: -1, F: new Float32Array(12), G: new Float32Array(12),
    GX: [], GY: [], GS: [] };
  for (let k = 0; k < CR_GHOSTS; k++){ c.fl.GX.push(new Float32Array(CR_MV)); c.fl.GY.push(new Float32Array(CR_MV)); c.fl.GS.push(new Uint8Array(CR_ME)); }
  c.emT = c.dur / 1.2;
  return c;
}
// 空間の点 → いまの画面の座標系（右 vx・上 vy・奥 vz）
const FL_PO = { vx: 0, vy: 0, vz: 0 };
function flView(p, o){ o.vx = p[0] * cam.X[0] + p[1] * cam.X[1] + p[2] * cam.X[2]; o.vy = p[0] * cam.Y[0] + p[1] * cam.Y[1] + p[2] * cam.Y[2]; o.vz = -(p[0] * cam.Z[0] + p[1] * cam.Z[1] + p[2] * cam.Z[2]); return o; }
// 時刻 tau（飛行時間の割合）に頭がいる所 → o.sx・o.sy（画面）、o.q（大きさ。出口で 1）
function flAt(c, tau, o){
  const S = c.fl, u = tau < 0 ? 0 : tau > 1 ? 1 : tau;
  const F = flFrameAt(S.P, flSAt(S.P, u * c.dur), S.F), v = flView(F, FL_PO), z = Math.max(0.02, v.vz), L = 4000;
  o.sx = Math.max(-L, Math.min(L, W / 2 + v.vx / z * FC)); o.sy = Math.max(-L, Math.min(L, H / 2 - v.vy / z * FC)); o.q = FL_D0 / z;
}
// 陣を通る判定用の奥行きの進み具合（陣を、飛行の前半で通る）
const flKu = u => 1 - Math.pow(1 - Math.max(0, Math.min(1, u)), 2.6);
function flK(c, t){ return flKu((t - c.t0) / c.dur); }
