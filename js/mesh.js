'use strict';
// ---- ポリゴンの生き物を描く ----
// 形は models.js のデータ（3D モデルから作った、動きつきのポリゴン）。ただし、これは「生き物の形をした魔法」なので、
// 実物のようには描かない。前のほう（頭・肩・つばさ）が形を保ち、うしろは破片にほどけて、光の尾になって流れる。
// 置き方：体の各所（前後の位置 x。頭 +0.5 〜 尾 −0.5）を、flight.js の立体の道すじの、頭より「(0.5−x)·体長」手前の点に置く。
//         体の前は、その点で進む向きそのもの。上・右は、道すじのバンクと横転を含む（だから、体は道すじに沿ってしなう）。
//         それを、いまの端末の向きで、ふつうの遠近に落とす。
// 描き方：裏を向いた面を淡く（中が透けて見える）、表の面を光の当たり具合で 4 段に（加算）。頭から尾へ、光の帯が流れる。
//         輪郭を明るい線で描き、少し前の輪郭を残像として残す。属性ごとに、形がゆらぐ（炎・水）・はねる（雷）。
// 姿から光へ：うしろから、面と線が薄れて消えていく（ほどけていく前線から、属性の粒が散る）。
const CR_MV = 400, CR_MT = 800, CR_ME = 1300;   // 頂点・面・稜線の数の上限
const CR_LIGHT = [-0.42, -0.62, 0.66];          // 光の向き（画面の左上・手前から）
const CR_FACE = [0.4, 0.9, 1.5, 2.2];           // 面の濃さ（暗い段 → 明るい段。属性ごとの fillA にかかる）
const CR_INSIDE = 0.3;                          // 裏を向いた面の濃さ（中が透けて見える分）
const CR_CREASE = 0.86;                         // 折れ目の線を引く角度（となりの面との向きの近さ。1 に近いほど、線が増える）
const CR_FLOW = [16, 13];                       // 頭から尾へ流れる光の帯 [細かさ, 速さ]
const CR_SHED = 1.7;                            // うしろの面が、破片になって流れていく速さ（1 秒あたりの回数）
const CR_GHOSTS = 4, CR_GHOST_SEC = 0.03;       // 残像の数と、間隔（秒）
const CR_STRETCH = 0.2;                         // 速いほど、進む向きへ伸びる（いちばん速いとき 1＋この値 倍）
const CR_FADE_NL = 10;                          // 姿から光へ：面と線の濃さを、何段に分けて塗るか（細かいので、段差には見えない）
const CR_WARP = { fire: [1, 0.012], water: [1, 0.016], wind: [1, 0.012], dark: [1, 0.008], thunder: [2, 0.02] };      // 属性ごとの形のゆらぎ [1 ゆれる・2 はねる, 大きさ（体の長さの何倍）]
const CR_MESH = {};
const crMX = new Float32Array(CR_MV), crMY = new Float32Array(CR_MV), crMD = new Float32Array(CR_MV), crME = new Float32Array(CR_MV), crMK = new Uint8Array(CR_MV), crMA = new Float32Array(CR_MV);   // 頂点：画面の位置・奥行き・出てきた度合い・かくす印・見えている度合い
const crFB = new Int8Array(CR_MT), crFX = new Float32Array(CR_MT), crFY = new Float32Array(CR_MT), crFD = new Float32Array(CR_MT), crFU = new Float32Array(CR_MT), crFL = new Uint8Array(CR_MT);     // 面：種類（-1 かくす、0〜3 明るさの段、4 線だけ、5 裏、6 破片）、向き、ほどけ具合、濃さの段
const crSil = new Uint8Array(CR_ME), crEL = new Uint8Array(CR_ME);                          // 輪郭の印と、その濃さの段
const crMO = { x: 0, y: 0, d: 0, z: 1 };                                                      // 体の 1 点を、画面に置いた結果

// データを、使える形にほどく（はじめて使うときに 1 回）。稜線（面と面のさかい）も、ここで作る
function crMesh(form){
  if (form in CR_MESH) return CR_MESH[form];
  const d = typeof CR_MODEL_DATA === 'object' ? CR_MODEL_DATA[form] : null;
  if (!d || d.n > CR_MV || d.t.length / 3 > CR_MT) return CR_MESH[form] = null;
  const bin = atob(d.v), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const V = new Int16Array(u8.buffer), T = Uint16Array.from(d.t), nt = T.length / 3, seen = new Map(), E = [];
  for (let k = 0; k < nt; k++) for (let j = 0; j < 3; j++){
    const a = T[k * 3 + j], b = T[k * 3 + (j + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a, e = seen.get(key);
    if (e === undefined){ seen.set(key, E.length); E.push(a, b, k, -1); } else if (E[e + 3] < 0) E[e + 3] = k;
  }
  const cx = new Float32Array(nt), hs = new Float32Array(nt);                           // 面の前後の位置（頭 +0.5 〜 尾 −0.5）と、面ごとの決まった乱れ
  for (let k = 0; k < nt; k++){ cx[k] = (V[T[k * 3] * 3] + V[T[k * 3 + 1] * 3] + V[T[k * 3 + 2] * 3]) / 48000; hs[k] = crH(k, 7); }
  return CR_MESH[form] = { f: d.f, n: d.n, nt, V, T, E: Int32Array.from(E).subarray(0, CR_ME * 4), eye: d.e || [], cx, hs };
}

// 体を描く。a：濃さ、lw：線の太さ（px）
function crDrawMesh(c, t, a, lw){
  const S = c.fl, P = S.P, M = c.mesh, f = c.f, fm = S.fm, E = c.E, col = c.col, n = M.n, V = M.V, T = M.T, nt = M.nt, X = crMX, Y = crMY, D = crMD;
  const tl = Math.max(0, Math.min(c.dur, t - c.t0)), tau = (t - c.t0) / c.dur, Lb = S.Lb;
  // 動きのコマ（となりのコマとの間を、なめらかにつなぐ）
  const ip = Math.min(P.nT - 1.001, tl / FL_DT), phc = S.PH[ip | 0] + (S.PH[(ip | 0) + 1] - S.PH[ip | 0]) * (ip % 1);
  const ph = ((phc % 1) + 1) % 1 * M.f, kf = Math.floor(ph), k0 = kf % M.f, k1 = (k0 + 1) % M.f, w1 = ph - kf, w0 = 1 - w1;
  const sp = flVt(P, tl) / P.vMax, st = 1 + CR_STRETCH * Math.pow(sp, 1.5), st2 = 1 / Math.sqrt(st);
  const sh = flSAt(P, tl), H0 = flFrameAt(P, sh, S.F).slice(), B = S.G, w = fm.flex;           // 頭の位置と向き
  const bobA = f.bob ? f.bob * 1.6 * Math.abs(Math.sin(ph / M.f * TAU)) : 0;                    // 足の運びに合わせて、体がはずむ
  const eat = c.hit && (c.end || tau > c.eatT), ex = c.ex, ey = c.ey, tx = c.tx, ty = c.ty, rv = tl / FL_REV * 1.25;      // 命中：的をこえた所から、吸いこまれて消える
  const wp = CR_WARP[c.el], wm = wp ? wp[0] : 0, wa = wp ? wp[1] * 16000 : 0, wf = Math.floor(t * 22);
  const pv = { vx: 0, vy: 0, vz: 0 }, dv = { vx: 0, vy: 0, vz: 0 }, q = [0, 0, 0];
  const zH = Math.max(0.02, flView(H0, { vx: 0, vy: 0, vz: 0 }).vz), mt = flMelt(c, t - c.t0);
  // 体の 1 点（モデルの x・y・z。体長＝1）→ 画面（crMO.x・y と、頭からの奥行き d）
  const xf = (x, y, z) => {
    const d = (0.5 - x) * st * Lb, sb = sh - d; flFrameAt(P, sb, B);
    for (let k = 0; k < 12; k++){ const r = k < 3 ? H0[k] - H0[3 + k] * d : H0[k]; B[k] = r + (B[k] - r) * w; }                  // まっすぐな体（頭の向き）と、道すじに沿う体を混ぜる
    const yy = (y + bobA) * st2 * Lb, zz = z * st2 * Lb;
    q[0] = yy * B[6] + zz * B[9]; q[1] = yy * B[7] + zz * B[10]; q[2] = yy * B[8] + zz * B[11];
    flView(B, pv); flView(q, dv); const zc = Math.max(0.02, pv.vz), k = FC / zc;
    crMO.x = W / 2 + pv.vx * k + dv.vx * k; crMO.y = H / 2 - pv.vy * k - dv.vy * k; crMO.d = -(dv.vz + pv.vz - zH) * k; crMO.z = zc;
  };
  for (let i = 0, o0 = k0 * n * 3, o1 = k1 * n * 3; i < n; i++, o0 += 3, o1 += 3){
    let x = V[o0] * w0 + V[o1] * w1, y = V[o0 + 1] * w0 + V[o1 + 1] * w1, z = V[o0 + 2] * w0 + V[o1 + 2] * w1;
    if (wm === 1){ y += wa * Math.sin(t * 13 + i * 2.1 + x * 0.0009); z += wa * Math.sin(t * 11 + i * 1.3); }                // ゆれる
    else if (wm === 2){ y += wa * (crH(i, wf) - 0.5) * 2; z += wa * (crH(i + 50, wf) - 0.5) * 2; }                          // はねる
    xf(x / 16000, y / 16000, z / 16000);
    X[i] = crMO.x; Y[i] = crMO.y; D[i] = crMO.d;
    crMA[i] = flShown(mt, x / 16000);                                                                // 姿から光へ：うしろからほどける
    const em = crME[i] = crSm((rv - (0.5 - x / 16000)) / 0.25);                                        // 頭から順に、すばやく形になる
    crMK[i] = em <= 0 || eat && (crMO.x - tx) * ex + (crMO.y - ty) * ey > 0 ? 1 : 0;
  }
  if (S.tips && !c.end) crWingTrail(c, t, X, Y, sp, rv, 1 - mt);
  // 体の軸（頭 +0.5 〜 尾 −0.5）の画面の長さと、体 1 つぶんの px（遠くて小さいときは、折れ目の線を薄く）
  let Lpx = 0, lx = 0, ly = 0, zm = 0;
  for (let j = 0; j <= 16; j++){ xf(0.5 - j / 16, 0, 0); if (j) Lpx += Math.hypot(crMO.x - lx, crMO.y - ly); lx = crMO.x; ly = crMO.y; if (j === 8) zm = crMO.z; }
  const span = Lb * FC / zm;
  // 面：向きと、光の当たり具合。うしろのほうの面は、くり返し破片になって流れていく。
  //     姿から光へ：面・線の濃さを、頂点の見えている度合いで、CR_FADE_NL 段に分けて塗る
  const L = CR_LIGHT, shed = t * CR_SHED, flow = t * CR_FLOW[1], NL = CR_FADE_NL, FL = crFL; let front = 0, loose = 0;
  for (let k = 0, p = 0; k < nt; k++, p += 3){
    const ia = T[p], ib = T[p + 1], ic = T[p + 2];
    if (crMK[ia] | crMK[ib] | crMK[ic]){ crFB[k] = -1; continue; }
    const lv = FL[k] = Math.round((crMA[ia] + crMA[ib] + crMA[ic]) / 3 * NL); if (lv <= 0){ crFB[k] = -1; continue; }
    const km = (f.melt - M.cx[k]) / (f.melt + 0.5);
    if (km > 0){ const u = ((M.hs[k] + shed) % 1) * (km * 1.3 < 1 ? km * 1.3 : 1); if (u > 0.1){ crFB[k] = 6; crFU[k] = u; loose++; continue; } }
    const x1 = X[ib] - X[ia], y1 = Y[ib] - Y[ia], d1 = D[ib] - D[ia], x2 = X[ic] - X[ia], y2 = Y[ic] - Y[ia], d2 = D[ic] - D[ia];
    const nd = x1 * y2 - y1 * x2;
    if (nd >= 0){ crFB[k] = 5; continue; }                                           // 裏を向いた面
    const nx = y1 * d2 - d1 * y2, ny = d1 * x2 - x1 * d2, l = -1 / (Math.sqrt(nx * nx + ny * ny + nd * nd) || 1);
    const fx = crFX[k] = nx * l, fy = crFY[k] = ny * l, fd = crFD[k] = nd * l;
    let shd = 0.5 + 0.5 * (fx * L[0] + fy * L[1] + fd * L[2]); if (Math.sin(M.cx[k] * CR_FLOW[0] + flow) > 0.72) shd += 0.24;      // 流れる光の帯
    crFB[k] = crME[ia] + crME[ib] + crME[ic] < 1.5 ? 4 : shd < 0.34 ? 0 : shd < 0.56 ? 1 : shd < 0.78 ? 2 : 3;      // 出てきたばかりの所は、まだ線だけ
    front++;
  }
  const ED = M.E, ne = ED.length / 4, ra = Math.max(0.72, E.rimA) * CR_RIM * a, fa0 = Math.max(0.1, E.fillA) * CR_FILL * a;
  // 残像：少し前の輪郭を、淡く残す（速さが見える。ほどけるにつれて消す）
  const gk = 1 - mt;
  for (let j = 0; j < S.gn && gk > 0.01; j++){
    const gi = (S.gi - 1 - j + CR_GHOSTS * 2) % CR_GHOSTS, gx = S.GX[gi], gy = S.GY[gi], gs = S.GS[gi];
    g.beginPath(); for (let e = 0; e < ne; e++) if (gs[e]){ g.moveTo(gx[ED[e * 4]], gy[ED[e * 4]]); g.lineTo(gx[ED[e * 4 + 1]], gy[ED[e * 4 + 1]]); }
    g.strokeStyle = col.rim; g.globalAlpha = ra * (0.2 - 0.04 * j) * (0.35 + 0.65 * sp) * gk; g.lineWidth = lw * (1.6 + j * 0.8); g.stroke();
  }
  if (front || loose){
    const tri = (k) => { const p = k * 3, ia = T[p], ib = T[p + 1], ic = T[p + 2]; g.moveTo(X[ia], Y[ia]); g.lineTo(X[ib], Y[ib]); g.lineTo(X[ic], Y[ic]); g.closePath(); };
    const full = mt <= 0, l0 = full ? NL : 1;                     // ほどけていないときは、1 段で
    // 下に敷く暗い色：うしろの魔法陣の線や明るい景色から、形を浮かせる
    const ua = CR_UNDER * E.under * a;
    if (ua > 0.004){
      g.globalCompositeOperation = 'source-over';
      for (let lv = l0; lv <= NL; lv++){ g.beginPath(); let any = false; for (let k = 0; k < nt; k++) if (crFB[k] >= 0 && crFB[k] < 4 && (full || FL[k] === lv)){ tri(k); any = true; }
        if (any){ const q = ua * lv / NL; g.fillStyle = col.under; g.globalAlpha = q > 0.92 ? 0.92 : q; g.fill(); } }
      g.globalCompositeOperation = 'lighter';
    }
    // 面：裏（中が透けて見える分）→ 暗い段 → 明るい段
    for (let b = -1; b < 4; b++){
      const want = b < 0 ? 5 : b;
      for (let lv = l0; lv <= NL; lv++){
        g.beginPath(); let any = false;
        for (let k = 0; k < nt; k++) if (crFB[k] === want && (full || FL[k] === lv)){ tri(k); any = true; }
        if (!any) continue;
        g.fillStyle = b === 3 ? col.rim : col.fill; g.globalAlpha = Math.min(1, fa0 * (b < 0 ? CR_INSIDE : CR_FACE[b])) * lv / NL; g.fill();
      }
    }
    // 破片：ちぢみながら、通ってきたほうへ流れる
    if (loose){
      xf(0.5, 0, 0); const hx = crMO.x, hy = crMO.y; xf(-0.3, 0, 0); let wx = crMO.x - hx, wy = crMO.y - hy; const wl = Math.hypot(wx, wy) || 1; wx /= wl; wy /= wl;
      for (let grp = 0; grp < 2; grp++){
        g.beginPath();
        for (let k = 0, p = 0; k < nt; k++, p += 3){
          if (crFB[k] !== 6) continue; const u = crFU[k]; if ((u >= 0.45) !== (grp === 1)) continue;
          const ia = T[p], ib = T[p + 1], ic = T[p + 2], gx = (X[ia] + X[ib] + X[ic]) / 3, gy = (Y[ia] + Y[ib] + Y[ic]) / 3, sc = 1 - 0.75 * u;
          const off = u * u * span * f.drift, side = (M.hs[k] * 7.3 % 1 - 0.5) * u * span * 0.28, ox = gx + wx * off - wy * side, oy = gy + wy * off + wx * side;
          g.moveTo(ox + (X[ia] - gx) * sc, oy + (Y[ia] - gy) * sc); g.lineTo(ox + (X[ib] - gx) * sc, oy + (Y[ib] - gy) * sc); g.lineTo(ox + (X[ic] - gx) * sc, oy + (Y[ic] - gy) * sc); g.closePath();
        }
        g.fillStyle = col.fill; g.globalAlpha = Math.min(1, fa0 * (grp ? 0.7 : 1.5)) * gk; g.fill();
        g.strokeStyle = col.rim; g.globalAlpha = ra * (grp ? 0.14 : 0.34) * gk; g.lineWidth = lw * 0.55; g.stroke();
      }
    }
    // 折れ目の線：遠くて小さいときは薄く
    const ck = crSm((Lpx - 38) / 34);
    if (ck > 0.02){
      for (let lv = l0; lv <= NL; lv++){
        g.beginPath(); let creases = false;
        for (let e = 0; e < ED.length; e += 4){
          const f1 = ED[e + 3]; if (f1 < 0) continue; const ka = ED[e + 2], fa = crFB[ka], fb = crFB[f1];
          if (fa < 0 || fa > 4 || fb < 0 || fb > 4) continue;
          if (!full && Math.min(FL[ka], FL[f1]) !== lv) continue;
          if (fa === 4 || fb === 4 || crFX[ka] * crFX[f1] + crFY[ka] * crFY[f1] + crFD[ka] * crFD[f1] < CR_CREASE){ g.moveTo(X[ED[e]], Y[ED[e]]); g.lineTo(X[ED[e + 1]], Y[ED[e + 1]]); creases = true; }
        }
        if (creases){ g.strokeStyle = c.rare >= 2 ? col.acc : col.rim; g.globalAlpha = Math.min(1, ra * 0.3 * ck) * lv / NL; g.lineWidth = lw * 0.55; g.stroke(); }
      }
    }
    // 輪郭（表と、そうでない所のさかい）：見えている側の面の段で
    for (let e = 0, qq = 0; e < ED.length; e += 4, qq++){
      const fa = crFB[ED[e + 2]], f1 = ED[e + 3], fb = f1 < 0 ? -1 : crFB[f1], sa = fa >= 0 && fa <= 4, sb = fb >= 0 && fb <= 4;
      crSil[qq] = sa === sb ? 0 : 1; crEL[qq] = sa === sb ? 0 : full ? NL : sa ? FL[ED[e + 2]] : FL[f1];
    }
    const lw2 = lw * (0.85 + 0.15 * ck);
    for (let lv = l0; lv <= NL; lv++){
      g.beginPath(); let any = false;
      for (let e = 0, qq = 0; e < ED.length; e += 4, qq++) if (crSil[qq] && crEL[qq] === lv){ g.moveTo(X[ED[e]], Y[ED[e]]); g.lineTo(X[ED[e + 1]], Y[ED[e + 1]]); any = true; }
      if (!any) continue; const q = lv / NL;
      g.strokeStyle = col.rim; g.globalAlpha = ra * 0.1 * q; g.lineWidth = lw2 * 3.6; g.stroke();
      g.globalAlpha = ra * 0.24 * q; g.lineWidth = lw2 * 2; g.stroke();
      g.globalAlpha = Math.min(1, ra * 0.7) * q; g.lineWidth = lw2; g.stroke();
    }
    // 目
    for (let k = 0; k < M.eye.length; k++){ const i = M.eye[k]; if (!crMK[i]) crDot(c.spr.hot, X[i], Y[i], span * f.eye * (D[i] > 0 ? 1 : 0.6), (D[i] > -1 ? 1 : 0.4) * a * crME[i] * crMA[i]); }
    // 残像のために、いまの輪郭を覚えておく
    if (c.dt > 0 && sp > 0.05 && t - S.gt >= CR_GHOST_SEC){ const gi = S.gi; S.GX[gi].set(X.subarray(0, n)); S.GY[gi].set(Y.subarray(0, n)); S.GS[gi].set(crSil.subarray(0, ne)); S.gi = (gi + 1) % CR_GHOSTS; S.gt = t; if (S.gn < CR_GHOSTS) S.gn++; }
  }
  // ほどけていく前線から、属性の粒を散らす（うしろへ流れる）
  if (mt > 0.01 && mt < 0.99 && c.dt > 0 && !c.end){
    xf(0.5, 0, 0); const hx = crMO.x, hy = crMO.y; xf(-0.3, 0, 0); let wx = crMO.x - hx, wy = crMO.y - hy; const wl = Math.hypot(wx, wy) || 1; wx /= wl; wy /= wl;
    S.mem += c.E.rate * c.aura * c.dt * 2.2 * Math.sin(Math.PI * mt);
    for (let tries = 0; S.mem >= 1 && tries < 60; tries++){ const i = Math.random() * n | 0; if (crMK[i] || crMA[i] < 0.12 || crMA[i] > 0.85) continue; S.mem -= 1;
      const q = Math.min(1.4, span / 160); crEmitElem(c, X[i], Y[i], wx + (Math.random() - 0.5) * 0.8, wy + (Math.random() - 0.5) * 0.8, 6 * q, q); }
  }
}
// 鳥：つばさの先の頂点の画面の位置を、少し前の分まで覚えておき、細い光の筋にして引く（速いほど濃く。ほどけるにつれて消す）
function crWingTrail(c, t, X, Y, sp, rv, vis){
  const S = c.fl, H = S.tipH, [a, b] = S.tips;
  if (c.dt > 0){ H.push([t, X[a], Y[a], X[b], Y[b]]); while (H.length && t - H[0][0] > 0.2) H.shift(); }
  if (H.length < 3 || rv < 1) return;
  g.lineCap = 'round';
  for (let side = 0; side < 2; side++){
    const ix = 1 + side * 2;
    for (let k = 1; k < H.length; k++){
      const age = (t - H[k][0]) / 0.2, al = (1 - age) * (1 - age) * (0.25 + 0.75 * sp) * vis;
      if (al < 0.02) continue;
      g.beginPath(); g.moveTo(H[k - 1][ix], H[k - 1][ix + 1]); g.lineTo(H[k][ix], H[k][ix + 1]);
      g.strokeStyle = c.col.rim; g.globalAlpha = 0.12 * al; g.lineWidth = 7; g.stroke();
      g.strokeStyle = c.col.hot; g.globalAlpha = 0.55 * al; g.lineWidth = 1.6; g.stroke();
    }
  }
}
