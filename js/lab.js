'use strict';
// ---- 見本モード（アドレスの末尾に ?lab を付けて開く）----
// 詠唱もガチャも通さずに、属性・姿・動き・レア度・枚数を選んで撃つ。いまの見た目を、実機で確かめるためのもの。
// 「くり返す」で撃ち続け、「速さ」「止める」で、飛んでいる途中の形をゆっくり見られる（音は、ゆっくりにならない）。
const LAB = /[?&]lab\b/.test(location.search);
const LAB_SPEED = [1, 0.5, 0.25], LAB_SPEED_JA = ['ふつう', '1/2', '1/4'];
let labRepeat = false, labPause = false, labSpeed = 0, labIdle = 0;
if (LAB) document.body.classList.add('lab');
function labShoot(){
  if (phase !== 'load') return;
  const v = id => document.getElementById(id).value, n = +v('labN');
  if (circles.length > n) circles.length = n;
  while (circles.length < n){ charge = 1; load(); }
  castSpell({ ok: true, element: v('labEl'), form: v('labForm'), motion: v('labMotion') || null, speed: 0, seed: (Math.random() * 1e9) | 0, ordered: true }, +v('labRar'));
}
function initLab(){
  const box = document.getElementById('lab');
  const sel = (id, list, pick) => { const s = document.createElement('select'); s.id = id;
    for (const [val, ja] of list){ const o = document.createElement('option'); o.value = val; o.textContent = ja; s.appendChild(o); }
    s.value = localStorage.getItem('arbeem-' + id) || pick; if (s.selectedIndex < 0) s.value = pick;
    s.addEventListener('change', () => localStorage.setItem('arbeem-' + id, s.value)); box.appendChild(s); };
  const btn = (id, text, fn) => { const b = document.createElement('button'); b.id = id; b.type = 'button'; b.textContent = text;
    b.addEventListener('click', () => fn(b)); box.appendChild(b); return b; };
  sel('labEl', Object.entries(ELEMENT_JA), 'fire');
  sel('labForm', CREATURE_FORMS.map(f => [f, FORM_JA[f]]), 'orb');
  sel('labMotion', [['', '動き：おまかせ']].concat(Object.entries(MOTION_JA)), '');
  sel('labRar', RARITY_JA.map((r, i) => [i, r]), '0');
  sel('labN', [1, 2, 3].map(n => [n, n + ' 枚']), '3');
  btn('labGo', '撃つ', labShoot);
  btn('labRep', 'くり返す：切', b => { labRepeat = !labRepeat; labIdle = 0; b.textContent = 'くり返す：' + (labRepeat ? '入' : '切'); b.classList.toggle('live', labRepeat); });
  const time = () => { timeScale = labPause ? 0 : LAB_SPEED[labSpeed]; };
  btn('labSpd', '速さ：ふつう', b => { labSpeed = (labSpeed + 1) % LAB_SPEED.length; b.textContent = '速さ：' + LAB_SPEED_JA[labSpeed]; time(); });
  btn('labStop', '止める', b => { labPause = !labPause; b.textContent = labPause ? '動かす' : '止める'; b.classList.toggle('live', labPause); time(); });
  // くり返し：撃ち終わって、装填にもどってから少し待って、また撃つ
  setInterval(() => { if (labRepeat && !labPause && phase === 'load'){ labIdle += 0.25; if (labIdle > 0.7){ labIdle = 0; labShoot(); } } else labIdle = 0; }, 250);
}
if (LAB){ const a = document.getElementById('labLink'); a.textContent = 'ふつうのモードにもどる'; a.setAttribute('href', './'); }
