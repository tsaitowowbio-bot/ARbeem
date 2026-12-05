'use strict';
// ---- 生き物でない姿：矢・弾・刃・群れ ----
// どれも、はじめから光で描く（ポリゴンのモデルは使わない）。玉と同じ描き方：暗く透ける中身・にじむふち・明るい芯・まわりを回る小さな光。
// 位置と向き：flight.js の立体の道すじの、頭の点の位置・前・上・右。形を空間に置いて、いまの端末の向きで画面に落とす（向き＝進む向き）。
// 体の節（creature.js の crBuild）は、うしろへ流れる細い光の筋に使う。属性の粒も、節から出る（creature.js）。
// 着いたあと：命中は、的の位置で弾けて消える。はずれは、同じ速さのまま通りぬけて、遠ざかって消える。
// creature.js の crDrawBody から、shDraw(c, t, a, el) が呼ばれる（a：濃さ、el：着いてからの秒数）。

// ---- 調整用の値（長さは、体長（creature.js の len を、出口での px にしたもの）の何倍か）----
// 矢：head・headW・barb＝矢じりの長さ・幅・かえしの幅、vane＝矢羽 [始まり, 終わり, 高さ]、spin＝軸まわりの回転（1 秒に何回）、glint＝矢羽のきらめきの鋭さ
const SH_ARROW = { head: 0.26, headW: 0.085, barb: 0.062, vane: [0.7, 0.98, 0.1], spin: 2.2, glint: 8 };
// 弾：core＝芯の大きさ、ring＝まわりの輪の大きさ、spin＝輪の回転、every＝衝撃の輪を残す間隔（秒）、life＝衝撃の輪が消えるまで（秒）、grow＝衝撃の輪の広がり、keep＝衝撃の輪の数
const SH_BULLET = { core: 0.17, ring: 0.4, spin: 3.5, every: 0.06, life: 0.3, grow: 1.4, keep: 3 };
// 刃：R＝大きさ、arc＝三日月の開き（rad）、thick＝まん中の太さ、tilt＝面を前へ倒す角度、spin＝回転、ghosts＝回ったあとの残像の数
const SH_BLADE = { R: 0.5, arc: 3.4, thick: 0.32, tilt: 0.45, spin: 2.4, ghosts: 3 };
// 群れ：n＝数（レア度の分だけ増える）、spread＝広がり、delay＝1 つずつずれて出る秒数、size＝1 つの大きさ、twist＝広がりながら回る量
const SH_SWARM = { n: 9, spread: 0.8, delay: 0.022, size: 0.11, twist: 1.6 };
const SH_HIT_SEC = 0.14;                       // 命中：的の場所で弾けて消えるまでの秒数

const shV = { vx: 0, vy: 0, vz: 0 }, shF = new Float32Array(12), shG = new Float32Array(12), shQ = [0, 0, 0];
const shA = [0, 0, 0], shB = [0, 0, 0], shC = [0, 0, 0];
// 空間の点 → 画面 [x, y, 奥行き]
function shPt(p, o){ flView(p, shV); const z = Math.max(0.02, shV.vz); o[0] = W / 2 + shV.vx / z * FC; o[1] = H / 2 - shV.vy / z * FC; o[2] = z; return o; }
// 体の座標（前 x・上 y・右 z。体長を 1）→ 画面。F は flFrameAt の結果
function shAt(F, Lb, x, y, z, o){ for (let k = 0; k < 3; k++) shQ[k] = F[k] + (F[3 + k] * x + F[6 + k] * y + F[9 + k] * z) * Lb; return shPt(shQ, o); }
// 発射からの時刻 tl（演出の時計）の、道のり。着いたあと：命中は的で止まり、はずれは同じ向きへ通りぬける
function shS(c, tl){ const P = c.fl.P; if (tl <= c.dur) return flSAt(P, tl); return c.hit ? P.L : P.L + P.vEnd * (tl - c.dur) * 1.3; }
// 画面の点の並びを、閉じた経路にする
function shPath(pts){ g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); }
// 光の線（にじむ太い線・ふち・明るい芯を重ねる）
function shLine(c, a, lw, core){
  g.strokeStyle = c.col.rim; g.globalAlpha = 0.1 * a; g.lineWidth = lw * 4; g.stroke(); g.globalAlpha = 0.3 * a; g.lineWidth = lw * 1.8; g.stroke();
  g.strokeStyle = c.col.hot; g.globalAlpha = Math.min(1, core * a); g.lineWidth = lw * 0.6; g.stroke();
}

function shDraw(c, t, a, el){
  const S = c.fl, Lb = S.Lb, tl = t - c.t0, F = flFrameAt(S.P, shS(c, tl), shF), hc = shPt(F, [0, 0, 0]), q = FL_D0 / hc[2], px = Lb * FC / hc[2];
  const ha = c.hit && c.end ? Math.max(0, 1 - el / SH_HIT_SEC) : a;          // 命中：的で弾けて、すぐ消える
  const lw = (1.2 + 1.3 * Math.min(1.4, q)) * Math.sqrt(c.U * c.sz);
  if (c.form !== 'swarm') shTrail(c, a, lw, c.form === 'arrow' ? px * 0.95 : c.form === 'bullet' ? px * SH_BULLET.core : 0);
  if (c.form === 'bullet') shShock(c, t, a, lw);
  if (ha > 0.004){
    if (c.form === 'arrow') shArrow(c, t, ha, F, Lb, tl, lw, px);
    else if (c.form === 'bullet') shBullet(c, t, ha, F, Lb, tl, lw, px);
    else if (c.form === 'blade') shBlade(c, t, ha, F, Lb, tl, lw, px);
  }
  if (c.form === 'swarm') shSwarm(c, t, a, Lb, tl, lw);
  if (c.hit && c.end){ const u = el / 0.2; if (u < 1){ const R = px * (0.12 + 0.55 * (1 - (1 - u) * (1 - u))), k = (1 - u) * (1 - u);      // 命中：的の位置で、光の輪がひとつ広がる
    crDot2(c.spr.ring, hc[0], hc[1], R, R, 0.8 * k); crDot(c.spr.hot, hc[0], hc[1], R * 0.45, 0.6 * k); } }
}
// うしろへ流れる細い光の筋：頭が通ったあと（節）を、頭から start px 離れた所から引く。うしろほど淡く
function shTrail(c, a, lw, start){
  const i0 = crI0, i1 = crI1; if (i1 - i0 < 3) return;
  let d = 0, j = i0 + 1; for (; j < i1 && d < start; j++) d += Math.hypot(crX[j] - crX[j - 1], crY[j] - crY[j - 1]);
  const n = i1 - j; if (n < 2) return;
  g.lineCap = 'round';
  for (let i = j; i < i1; i++){
    const s = (i - j) / n, k = a * Math.pow(1 - s, 1.4); if (k < 0.01) break;
    g.beginPath(); g.moveTo(crX[i - 1], crY[i - 1]); g.lineTo(crX[i], crY[i]);
    g.strokeStyle = c.col.rim; g.globalAlpha = 0.12 * k; g.lineWidth = lw * 3.2; g.stroke();
    g.strokeStyle = c.col.hot; g.globalAlpha = 0.5 * k; g.lineWidth = lw * 0.55 * (1 - 0.5 * s); g.stroke();
  }
}

// ---- 矢：するどい矢じり、光の軸、うしろに矢羽。軸まわりに回り、こちらを向いた矢羽がきらめく ----
function shArrow(c, t, a, F, Lb, tl, lw, px){
  const A = SH_ARROW, S = c.spr, ps = c.v.ph + TAU * A.spin * tl * c.v.side;
  // 軸
  shAt(F, Lb, -A.head * 0.8, 0, 0, shA); shAt(F, Lb, -1, 0, 0, shB);
  g.beginPath(); g.moveTo(shA[0], shA[1]); g.lineTo(shB[0], shB[1]); shLine(c, a, lw * 1.2, 0.9);
  if (c.el !== 'dark') for (let k = 1; k <= 4; k++){ const w = k / 5; crDot(S.soft, shA[0] + (shB[0] - shA[0]) * w, shA[1] + (shB[1] - shA[1]) * w, px * 0.09, 0.14 * c.E.core * a * (1 - 0.5 * w)); }
  // 矢羽：3 枚。面の向きが視線に近いほど、きらめく
  const [v0, v1, vh] = A.vane, vx = (F[0] + F[3] * -(v0 + v1) / 2 * Lb), vy = (F[1] + F[4] * -(v0 + v1) / 2 * Lb), vz = (F[2] + F[5] * -(v0 + v1) / 2 * Lb), vl = Math.hypot(vx, vy, vz) || 1;
  for (let k = 0; k < 3; k++){
    const an = ps + k * TAU / 3, cy = Math.cos(an), cz = Math.sin(an);
    const pts = [[-v0, 0], [-v1 + 0.03, vh], [-v1, vh * 0.8], [-v1 + 0.03, 0]].map(([x, h]) => shAt(F, Lb, x, cy * h, cz * h, [0, 0, 0]));      // うしろへ流れる、羽の形
    shPath(pts); crPaint(c, a * 0.7, 1, 0.9, 0.15, lw * 0.5);
    // 面の向き：前 × (上·cos + 右·sin)
    const dx = F[6] * cy + F[9] * cz, dy = F[7] * cy + F[10] * cz, dz = F[8] * cy + F[11] * cz;
    const nx = F[4] * dz - F[5] * dy, ny = F[5] * dx - F[3] * dz, nz = F[3] * dy - F[4] * dx, gl = Math.pow(Math.abs(nx * vx + ny * vy + nz * vz) / vl, A.glint);
    if (gl > 0.02){ const mx = (pts[1][0] + pts[2][0]) / 2, my = (pts[1][1] + pts[2][1]) / 2, r = Math.max(3, px * 0.07);
      crDot(S.hot, mx, my, r, 0.9 * gl * a); crDot2(S.hot, mx, my, r * 3, r * 0.25, 0.6 * gl * a); crDot2(S.hot, mx, my, r * 0.25, r * 3, 0.6 * gl * a); }
  }
  // 矢じり：直交する 2 枚の刃（回ると、幅が変わって見える）
  const hw = A.headW, hb = A.barb, hl = A.head;
  for (let k = 0; k < 2; k++){
    const an = ps + k * Math.PI / 2, cy = Math.cos(an), cz = Math.sin(an);
    const pts = [[0, 0], [-hl * 0.4, hw], [-hl, hb], [-hl * 0.78, 0], [-hl, -hb], [-hl * 0.4, -hw]].map(([x, h]) => shAt(F, Lb, x, cy * h, cz * h, [0, 0, 0]));
    shPath(pts); crPaint(c, a, 1, 1.6, 0.8, lw * 0.9);
  }
  // 芯の光：矢じりの付け根の、にじむ光と、先の小さな光。まわりを回る小さな光（玉と同じ）
  shAt(F, Lb, -hl * 0.5, 0, 0, shA); shAt(F, Lb, 0, 0, 0, shB);
  if (c.el !== 'dark') crDot(S.soft, shA[0], shA[1], px * 0.28, 0.35 * c.E.core * a);
  crDot(S.hot, shA[0], shA[1], px * 0.06, 0.5 * a); crDot(S.hot, shB[0], shB[1], Math.max(2, px * 0.035), 0.9 * a);
  for (let k = 0; k < 2 + c.rare; k++){ const an = t * (7 + k * 1.3) + k * 2.4 + c.v.ph; shAt(F, Lb, -hl * 0.6 - 0.05 * Math.sin(an * 0.7 + k), Math.cos(an) * 0.11, Math.sin(an) * 0.11, shC);
    crDot(k === 0 && c.rare >= 2 ? S.gold : S.hot, shC[0], shC[1], Math.max(1.5, px * 0.025), 0.8 * a); }
}

// ---- 弾：小さくかたい光の芯と、まわりの輪。うしろに、広がりながら消える衝撃の輪 ----
function shBullet(c, t, a, F, Lb, tl, lw, px){
  const B = SH_BULLET, S = c.spr, ps = c.v.ph + TAU * B.spin * tl * c.v.side, R = B.ring, pts = [];
  // まわりの輪（進む向きに直角な面の円。こちらから見ると、だ円）と、輪の上を回る 3 つの光
  for (let i = 0; i < 28; i++){ const an = TAU * i / 28; pts.push(shAt(F, Lb, -0.05, Math.cos(an) * R, Math.sin(an) * R, [0, 0, 0])); }
  shPath(pts); g.strokeStyle = c.col.rim; g.globalAlpha = 0.12 * a; g.lineWidth = lw * 3.5; g.stroke(); g.globalAlpha = 0.6 * a; g.lineWidth = lw * 0.9; g.stroke();
  for (let k = 0; k < 3; k++){ const an = ps + k * TAU / 3; shAt(F, Lb, -0.05, Math.cos(an) * R, Math.sin(an) * R, shC);
    crDot(S.hot, shC[0], shC[1], Math.max(2, px * 0.045), 0.9 * a); crDot(S.soft, shC[0], shC[1], Math.max(4, px * 0.1), 0.25 * a); }
  // 芯：玉の描き方（暗く透ける中身・光の輪・にじみ・まわりを回る小さな光）を、小さく、かたく
  const hs = Math.max(4, px * B.core); shPt(F, shA);
  if (c.el !== 'dark') crDot(S.soft, shA[0], shA[1], hs * 3, 0.22 * c.E.core * a);
  g.save(); g.translate(shA[0], shA[1]); g.rotate(ps); g.scale(hs, hs); crHeadOrb(c, t, a, hs); g.restore();
  crDot(S.hot, shA[0], shA[1], hs * 0.6, a); crDot(S.hot, shA[0], shA[1], hs * 0.3, a);                 // かたい芯
  const fl = 0.7 + 0.3 * Math.sin(ps * 2);                                                                // 芯から出る、短い光の十字（回りながら、またたく）
  crDot2(S.hot, shA[0], shA[1], hs * 3.2 * fl, hs * 0.16, 0.7 * a); crDot2(S.hot, shA[0], shA[1], hs * 0.16, hs * 3.2 * (1.7 - fl), 0.7 * a);
}
// 衝撃の輪：通った所（空間に固定）に残り、広がりながら消える
function shShock(c, t, a, lw){
  const B = SH_BULLET, S = c.fl, tl = t - c.t0, R = S.rings || (S.rings = []);
  if (c.dt > 0 && !c.end && tl > 0.02 && (!R.length || tl - R[R.length - 1].tl >= B.every)){ R.push({ s: shS(c, tl), tl }); if (R.length > B.keep + 2) R.shift(); }
  const pts = [];
  for (const r of R){
    const u = (tl - r.tl) / B.life; if (u < 0 || u >= 1) continue;
    const F = flFrameAt(S.P, r.s, shG), rad = B.ring + B.grow * (1 - (1 - u) * (1 - u)), k = (1 - u) * (1 - u) * a; pts.length = 0;
    for (let i = 0; i < 24; i++){ const an = TAU * i / 24; pts.push(shAt(F, S.Lb, 0, Math.cos(an) * rad, Math.sin(an) * rad, [0, 0, 0])); }
    shPath(pts); g.strokeStyle = c.col.rim; g.globalAlpha = 0.14 * k; g.lineWidth = lw * 4.5; g.stroke(); g.globalAlpha = 0.6 * k; g.lineWidth = lw * (1.4 - 0.6 * u); g.stroke();
    g.strokeStyle = c.col.hot; g.globalAlpha = 0.5 * k * (1 - u); g.lineWidth = lw * 0.5; g.stroke();
  }
}

// ---- 刃：回りながら飛ぶ、三日月の形の光の刃 ----
// 面は、進む向きに直角（少し前へ倒す）。こちらから見ると、三日月の形が回って見える
function shBlade(c, t, a, F, Lb, tl, lw, px){
  const B = SH_BLADE, S = c.spr, ps = c.v.ph + TAU * B.spin * tl * c.v.side, ct = Math.cos(B.tilt), st = Math.sin(B.tilt);
  const P2 = (X, Y, o) => shAt(F, Lb, Y * st, Y * ct, X, o);                       // 面の上の点（X＝右、Y＝上を前へ倒した向き）
  const shape = an => { const pts = [], N = 16;
    for (let i = 0; i <= N; i++){ const th = an - B.arc / 2 + B.arc * i / N; pts.push(P2(Math.cos(th) * B.R, Math.sin(th) * B.R, [0, 0, 0])); }
    for (let i = N - 1; i >= 1; i--){ const th = an - B.arc / 2 + B.arc * i / N, r = B.R * (1 - B.thick * Math.cos(Math.PI / 2 * (th - an) / (B.arc / 2))); pts.push(P2(Math.cos(th) * r, Math.sin(th) * r, [0, 0, 0])); }
    return pts; };
  // 回ったあとの残像（外のふちだけ）
  for (let j = B.ghosts; j >= 1; j--){ const pts = shape(ps - j * 0.32 * c.v.side); g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i <= 16; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.strokeStyle = c.col.rim; g.globalAlpha = 0.22 / j * a; g.lineWidth = lw * (1 + j * 0.6); g.stroke(); }
  const pts = shape(ps); shPath(pts); crPaint(c, a, 1, 1.5, 1, lw);
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i <= 16; i++) g.lineTo(pts[i][0], pts[i][1]);       // 外のふち：するどく明るい刃
  g.strokeStyle = c.col.hot; g.globalAlpha = 0.85 * a; g.lineWidth = lw * 0.8; g.stroke();
  if (c.el !== 'dark'){ for (let i = 4; i <= 12; i += 2) crDot(S.soft, (pts[i][0] + pts[33 - i][0]) / 2, (pts[i][1] + pts[33 - i][1]) / 2, px * 0.09, 0.2 * c.E.core * a); }
  crDot(S.hot, pts[0][0], pts[0][1], Math.max(2, px * 0.035), 0.8 * a); crDot(S.hot, pts[16][0], pts[16][1], Math.max(2, px * 0.035), 0.8 * a);
  shPt(F, shA); crDot(S.ring, shA[0], shA[1], px * 0.07, 0.5 * a);
  if (c.rare >= 2){ g.beginPath(); g.moveTo(pts[2][0], pts[2][1]); for (let i = 3; i <= 14; i++) g.lineTo(pts[i][0], pts[i][1]); g.strokeStyle = c.col.gold; g.globalAlpha = 0.5 * a; g.lineWidth = lw * 0.5; g.stroke(); }
}

// ---- 群れ：小さな光の弾が、少しずつずれて出て、ゆるく広がってから、的へ集まる ----
function shSwarm(c, t, a, Lb, tl, lw){
  const Sw = SH_SWARM, S = c.spr, P = c.fl.P, n = Sw.n + c.rare;
  const at = (k, tk, o) => { const tau = Math.min(1, Math.max(0, tk / c.dur)), h = crH(k, 31), rho = Sw.spread * (0.45 + 0.55 * h) * Math.sin(Math.PI * Math.pow(tau, 0.7)),
    phi = c.v.ph + k * 2.39996 + Sw.twist * tau * c.v.side; flFrameAt(P, shS(c, tk), shG); shAt(shG, Lb, 0, Math.cos(phi) * rho, Math.sin(phi) * rho, o); return o; };
  for (let k = 0; k < n; k++){
    const tk = tl - k * Sw.delay; if (tk <= 0) continue;
    let ka = a; if (c.hit && tk > c.dur) ka = a * Math.max(0, 1 - (tk - c.dur) / SH_HIT_SEC);      // 命中：的に着いたものから、弾けて消える
    if (ka <= 0.004) continue;
    at(k, tk, shA); at(k, Math.max(0, tk - 0.06), shB);
    const px = Lb * FC / shA[2], hs = Math.max(3, px * Sw.size);
    g.beginPath(); g.moveTo(shB[0], shB[1]); g.lineTo(shA[0], shA[1]); shLine(c, ka * 0.8, lw * 0.7, 0.7);
    g.save(); g.translate(shA[0], shA[1]); g.scale(hs, hs); crHeadOrb(c, t + k * 0.37, ka, hs); g.restore();
  }
}
