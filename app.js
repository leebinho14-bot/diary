'use strict';

const VERSION = 8;
const BIG = 1280, SMALL = 96; // 큰 사진의 긴 변, 모자이크용 정사각형의 한 변 (픽셀)
const COLS = 16; // 한 해 모자이크의 가로 칸 수

/* ---------- 도우미 ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => key(new Date());
const move = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return key(d); };
const WEEK = '일월화수목금토';
const label = (s) => { const d = at(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`; };
const full = (s) => `${at(s).getFullYear()}년 ${label(s)}`;
const FIRST = '2000-01-01';
const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const PREV = icon('M15 5l-7 7 7 7'), NEXT = icon('M9 5l7 7-7 7');

/* ---------- 상태 ---------- */
let tab = 'day';
let day = today();
let month = day.slice(0, 7);
let year = +day.slice(0, 4);
let shownDay = day; // 화면이 '오늘'로 알고 있는 날
let busy = false; // 사진 처리·백업 중

/* ---------- 알림 ---------- */
let toastTimer;
function toast(text, act, run) {
  const el = $('#toast'), b = $('button', el);
  $('span', el).textContent = text;
  b.hidden = !act;
  b.textContent = act || '';
  b.onclick = () => { el.hidden = true; run(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, act ? 7000 : 3000);
}
const failSave = (e) => toast(e && e.name === 'QuotaExceededError' ? '폰에 남은 공간이 부족해서 저장하지 못했어요' : '저장하지 못했어요. 다시 해 주세요');

/* ---------- 저장: 차례대로 하나씩 ---------- */
let queue = Promise.resolve();
/** change는 차례가 왔을 때의 최신 내용을 받아 바꿀 부분만 돌려준다 */
function save(date, change, photo) {
  const job = queue.then(() => {
    const now = store.get(date) || { date, text: '', thumb: '' };
    return store.put({ ...now, ...change(now), updated: Date.now() }, photo);
  });
  queue = job.catch(() => {});
  return job;
}

/* 한 줄은 쓰는 동안 저절로 저장된다 */
let typed = null, typeTimer;
function flush() {
  clearTimeout(typeTimer);
  if (!typed) return queue;
  const { date, text } = typed;
  typed = null;
  return save(date, () => ({ text: text.trim() })).then(() => { if (tab === 'day' && day === date) status(); }, (e) => {
    if (!typed) typed = { date, text }; // 다음 기회에 다시 저장한다
    failSave(e);
  });
}

/* ---------- 화면 ---------- */
const leap = (y) => new Date(y, 1, 29).getMonth() === 1;
const daysIn = (y) => (leap(y) ? 366 : 365);
const filled = (y) => store.all().filter((x) => x.date.startsWith(`${y}-`)).length;
/** 오늘을 아직 안 썼으면 어제까지 이어진 날 수 */
function streak() {
  let d = today(), n = 0;
  if (!store.has(d)) d = move(d, -1);
  while (store.has(d)) { n++; d = move(d, -1); }
  return n;
}
function cell(date, extra = '') {
  const x = store.get(date), now = today();
  const cls = [x ? 'on' : '', date === now ? 'now' : '', at(date).getMonth() % 2 ? 'odd' : '', extra].filter(Boolean).join(' ');
  const pic = x && x.thumb ? `<img src="${x.thumb}" alt="">` : '';
  return { x, cls, pic, off: date > now ? ' disabled' : '', name: `${label(date)}${x ? `, ${x.text || '사진'}` : ', 비어 있음'}` };
}

function dayView() {
  const x = store.get(day), now = day === today();
  const past = [];
  for (let y = +day.slice(0, 4) - 1; y >= 2000; y--) {
    const p = store.get(`${y}${day.slice(4)}`);
    if (p) past.push(p);
  }
  return `<header class="bar">
      <button type="button" class="round" data-act="prev" aria-label="전날"${day <= FIRST ? ' disabled' : ''}>${PREV}</button>
      <div class="when"><h1>${label(day)}</h1><p>${day.slice(0, 4)}년${now ? ' · 오늘' : ''}</p>
        <input type="date" id="jump" aria-label="다른 날짜로 가기" value="${day}" min="${FIRST}" max="${today()}"></div>
      <button type="button" class="round" data-act="next" aria-label="다음 날"${now ? ' disabled' : ''}>${NEXT}</button>
    </header>
    <section class="card print">
      <button type="button" id="frame" data-act="pick" class="${x && x.thumb ? 'has' : ''}" aria-label="${x && x.thumb ? '사진 바꾸기' : '사진 고르기'}">
        ${x && x.thumb ? `<img id="big" src="${x.thumb}" alt="${esc(x.text || '이날의 사진')}">`
    : `${icon('M12 5v14M5 12h14')}<span>${now ? '오늘의 한 장' : '이날의 한 장'}</span>`}
      </button>
      <input id="line" type="text" maxlength="${store.TEXT_MAX}" autocomplete="off" enterkeyhint="done" aria-label="한 줄 일기" placeholder="한 줄로 남겨 보세요" value="${esc(x ? x.text : '')}">
    </section>
    <p class="hint" id="state"></p>
    ${now ? '' : '<button type="button" class="link" data-act="today">오늘로 돌아가기</button>'}
    ${past.length ? `<h2 class="sec">지난 해 같은 날</h2><ul class="past">${past.map((p) => `<li><button type="button" data-day="${p.date}">
      ${p.thumb ? `<img src="${p.thumb}" alt="">` : '<i></i>'}<span><b>${p.date.slice(0, 4)}년</b>${esc(p.text || '사진')}</span></button></li>`).join('')}</ul>` : ''}`;
}
/** 글을 쓰는 중에도 바뀌는 부분. 입력칸은 건드리지 않는다 */
function status() {
  const el = $('#state');
  if (!el) return;
  const n = streak(), x = store.get(day);
  const html = (x ? '저장됨' : '사진이나 글 중 하나만 있어도 돼요')
    + (n > 1 ? ` · ${n}일째 이어 쓰는 중` : '')
    + (x ? `<span>${x.thumb ? '<button type="button" class="mini" data-act="unphoto">사진 빼기</button>' : ''}${x.text ? '<button type="button" class="mini" data-act="untext">글 지우기</button>' : ''}</span>` : '');
  if (el.shown === html) return; // 누르는 도중에 버튼이 새것으로 바뀌면 눌리지 않는다
  el.innerHTML = el.shown = html;
}

function monthView() {
  const [y, m] = month.split('-').map(Number), n = new Date(y, m, 0).getDate();
  let cells = '<i></i>'.repeat(new Date(y, m - 1, 1).getDay());
  for (let d = 1; d <= n; d++) {
    const date = `${month}-${pad(d)}`, c = cell(date);
    cells += `<button type="button" class="${c.cls}" data-day="${date}" aria-label="${esc(c.name)}"${c.off}>${c.pic}<b>${d}</b></button>`;
  }
  return `<header class="bar"><button type="button" class="round" data-act="prev" aria-label="지난달"${month <= FIRST.slice(0, 7) ? ' disabled' : ''}>${PREV}</button>
      <div class="when"><h1>${y}년 ${m}월</h1><p>${store.all().filter((x) => x.date.startsWith(month)).length}일 기록</p></div>
      <button type="button" class="round" data-act="next" aria-label="다음 달"${month >= today().slice(0, 7) ? ' disabled' : ''}>${NEXT}</button></header>
    <section class="card"><div class="cal week" aria-hidden="true">${[...WEEK].map((w) => `<span>${w}</span>`).join('')}</div><div class="cal">${cells}</div></section>`;
}

function yearView() {
  const n = daysIn(year), count = filled(year);
  let cells = '';
  for (let i = 0; i < n; i++) {
    const date = key(new Date(year, 0, 1 + i)), c = cell(date);
    cells += `<button type="button" class="${c.cls}" data-day="${date}" aria-label="${esc(c.name)}"${c.off}>${c.pic}</button>`;
  }
  return `<header class="bar"><button type="button" class="round" data-act="prev" aria-label="지난해"${year <= 2000 ? ' disabled' : ''}>${PREV}</button>
      <div class="when"><h1>${year}년</h1><p>${count} / ${n}칸${count === n ? ' · 완성!' : ''}</p></div>
      <button type="button" class="round" data-act="next" aria-label="다음 해"${year >= +today().slice(0, 4) ? ' disabled' : ''}>${NEXT}</button></header>
    <section class="card" id="album"><div class="mosaic" style="--cols:${COLS};--rows:${Math.ceil(n / COLS)}">${cells}</div>
      <div class="two"><button type="button" class="save" data-act="play">재생</button><button type="button" data-act="poster">그림으로 저장</button></div></section>`;
}

function render() {
  stopPlayer();
  if (effect) effect.end();
  $('#app').innerHTML = { day: dayView, month: monthView, year: yearView }[tab]();
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (tab !== 'day') return;
  status();
  const x = store.get(day), date = day;
  if (x && x.thumb) { // 작은 사진을 먼저 보여주고 큰 사진으로 바꾼다
    store.photo(date).then((src) => { const img = $('#big'); if (src && img && day === date && store.get(date) === x) img.src = src; }).catch(() => {});
  }
}
async function go(next) {
  await flush();
  if (typed) return; // 쓰던 글을 저장하지 못했으면 화면에 남겨 둔다
  next();
  render();
}
const openDay = (d) => go(() => { day = d > today() ? today() : d; tab = 'day'; scrollTo(0, 0); });

/* ---------- 사진 ---------- */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    const draw = (cw, ch, sx, sy, sw, sh, q) => {
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
      const out = c.toDataURL('image/jpeg', q);
      c.width = c.height = 0; // 아이폰에서 메모리를 바로 돌려준다
      if (!out.startsWith('data:image/jpeg')) throw new Error('canvas');
      return out;
    };
    const k = Math.min(1, BIG / Math.max(w, h)), s = Math.min(w, h);
    return {
      photo: draw(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), 0, 0, w, h, 0.82),
      thumb: draw(SMALL, SMALL, (w - s) / 2, (h - s) / 2, s, s, 0.75),
    };
  } finally { URL.revokeObjectURL(url); }
}
/** 한 줄을 한 번에 지운다. 되돌리기 전에 새로 쓴 글이 있으면 그 글을 남긴다 */
async function clearText(date) {
  await flush();
  if (typed) return;
  const old = store.get(date);
  if (!old || !old.text) return;
  await save(date, () => ({ text: '' }));
  if (tab === 'day' && day === date) { $('#line').value = ''; status(); }
  toast('글을 지웠어요', '되돌리기', async () => {
    try { await flush(); await save(date, (now) => ({ text: now.text || old.text })); } catch (e) { failSave(e); return; }
    go(() => {});
  });
}

/* ---------- 처음 사진을 올렸을 때: 사진이 현상된 뒤 작아지며 모자이크의 그날 칸으로 들어간다. 누르면 건너뛴다 ---------- */
let effect = null;
const STREAKS = [7, 30, 50, 100, 200, 300, 365];
/** added: 비어 있던 칸을 채웠는지 (글이 먼저 있었으면 칸은 이미 차 있다) */
function cheer(date, added) {
  if (!added) return '칸에 사진을 담았어요';
  const y = +date.slice(0, 4), m = +date.slice(5, 7), count = filled(y), n = streak();
  if (count === daysIn(y)) return `${y}년을 모두 채웠어요!`;
  if (store.all().filter((x) => x.date.startsWith(date.slice(0, 7))).length === new Date(y, m, 0).getDate()) return `${m}월을 모두 채웠어요!`;
  if (date === today() && STREAKS.includes(n)) return `${n}일 연속으로 채웠어요!`;
  return `${count}번째 칸을 채웠어요${count % 100 ? '' : '!'}`;
}
async function celebrate(date, photo, added) {
  const text = cheer(date, added);
  if (document.hidden || !document.body.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { toast(text); return; }
  scrollTo(0, 0);
  const y = +date.slice(0, 4), n = daysIn(y), rows = Math.ceil(n / COLS);
  const from = $('.print').getBoundingClientRect(), floor = $('.tabs').getBoundingClientRect().top;
  const wide = Math.min(from.width - 24, (floor - from.top - 64) * COLS / rows);
  const box = document.createElement('div');
  box.id = 'fx';
  box.innerHTML = `<div class="back" style="top:${from.top - 10}px;height:${floor - from.top + 10}px"></div>
    <div class="mosaic" style="--cols:${COLS};top:${from.top}px;width:${wide}px">${Array.from({ length: n }, (_, i) => {
    const d = key(new Date(y, 0, 1 + i)), c = cell(d);
    return `<i class="${d === date ? `goal${added ? '' : ' on'}` : c.cls.replace('now', '')}">${c.pic}</i>`;
  }).join('')}</div>
    <p class="say" role="status" style="top:${from.top + wide * rows / COLS + 14}px"></p>
    <div class="card print drop" style="top:${from.top}px;left:${from.left}px;width:${from.width}px"><div class="shot develop"></div><p></p></div>`;
  const card = $('.print', box), img = picture(photo), goal = $('.goal', box);
  $('.shot', box).append(img);
  $('p', card).textContent = store.get(date).text;
  const me = effect = { end(skipped) { if (effect !== me) return; effect = null; box.remove(); removeEventListener('keydown', skip); if (skipped) toast(text); } };
  const live = () => effect === me, skip = () => me.end(true);
  try { await img.decode(); } catch (e) { /* 준비가 덜 돼도 보여준다 */ }
  if (!live()) return;
  document.body.append(box);
  box.addEventListener('click', (e) => { e.stopPropagation(); skip(); });
  addEventListener('keydown', skip);
  await sleep(1950);
  if (!live()) return;
  $('.mosaic', box).classList.add('show');
  const a = card.getBoundingClientRect(), b = goal.getBoundingClientRect();
  const to = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${b.width / a.width})`;
  card.classList.remove('drop');
  await card.animate([{ transform: 'none' }, { transform: 'scale(.55) rotate(-4deg)', offset: 0.45 }, { transform: to }], { duration: 900, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {});
  if (!live()) return;
  card.hidden = true;
  goal.classList.add('on', 'lit');
  $('.say', box).textContent = text;
  await sleep(1800);
  if (!live()) return;
  await box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished.catch(() => {});
  me.end();
}
let pickDay = day;
/** 사진을 바꾸거나 뺀다. 이전 사진은 되돌릴 수 있게 잠시 들고 있는다 */
async function setPhoto(date, next, text) {
  await flush();
  const old = store.get(date), oldThumb = old ? old.thumb : '', oldPhoto = oldThumb ? await store.photo(date) : '';
  await save(date, () => ({ thumb: next.thumb }), next.photo);
  render();
  const here = next.photo && tab === 'day' && day === date;
  if (!oldThumb) { if (here) celebrate(date, next.photo, !old); else toast(text); return; }
  if (here) $('#frame').classList.add('develop');
  toast(text, '되돌리기', () => save(date, () => ({ thumb: oldThumb }), oldPhoto).then(() => go(() => {}), failSave));
}
$('#pick').addEventListener('change', async (e) => {
  const file = e.target.files[0], date = pickDay;
  e.target.value = '';
  if (!file || busy) return;
  busy = true;
  $('#app').classList.add('busy');
  try {
    let pic;
    try { pic = await shrink(file); } catch (err) { toast('이 사진은 열 수 없어요'); return; }
    try { await setPhoto(date, pic, '사진을 남겼어요'); } catch (err) { failSave(err); }
  } finally { busy = false; $('#app').classList.remove('busy'); }
});

/* ---------- 파일로 내보내기: 만드는 데 시간이 걸리므로, 다 되면 한 번 더 눌러 저장한다 ---------- */
function offer(file, title, text, after) {
  const box = $('#ready');
  $('h2', box).textContent = title;
  $('p', box).textContent = text;
  $('.cancel', box).onclick = () => box.close();
  $('.save', box).onclick = async () => {
    let shared = false;
    if (/iPhone|iPad|iPod|Android/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); shared = true; } catch (e) { if (e.name === 'AbortError') return; }
    }
    if (!shared) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    box.close();
    if (after) after();
  };
  box.showModal();
}
async function work(button, job) {
  if (busy) return;
  busy = true;
  const was = button.textContent;
  try { await flush(); await job((n, all) => { button.textContent = `${n} / ${all}`; }); } finally { busy = false; button.textContent = was; }
}
const size = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))}KB` : `${(n / 1e6).toFixed(1)}MB`);

/* 백업 창은 평소에 보이지 않는다. 아래 '한해' 버튼을 빠르게 세 번 누르면 열린다 */
const TAPS = 3, TAP_GAP = 600;
let taps = 0, tapAt = 0;
function tapped(name) {
  const now = Date.now();
  taps = name === 'year' ? (now - tapAt < TAP_GAP ? taps + 1 : 1) : 0;
  tapAt = now;
  if (taps < TAPS) return false;
  taps = 0;
  return true;
}
function openBackup() {
  let last = '';
  try { last = localStorage.getItem('diary.backup') || ''; } catch (e) { /* 표시만 못 한다 */ }
  $('#backup-last').textContent = last ? `마지막 백업: ${full(last)}` : '아직 백업한 적이 없어요';
  $('#backup-version').textContent = `버전 ${VERSION}`;
  if (!$('#backup').open) $('#backup').showModal();
}

const makeBackup = (b) => work(b, async (progress) => {
  const n = store.all().length;
  if (!n) { $('#backup').close(); toast('아직 백업할 일기가 없어요'); return; }
  try {
    const blob = await store.backup(progress);
    $('#backup').close();
    offer(new File([blob], `1초일기-백업-${today()}.txt`, { type: 'text/plain' }), '백업 파일이 준비됐어요', `${n}일치 · ${size(blob.size)}. 폰이 아닌 곳에도 하나 두면 더 안전해요.`, () => {
      try { localStorage.setItem('diary.backup', today()); } catch (e) { /* 날짜 표시만 못 한다 */ }
    });
  } catch (e) { $('#backup').close(); toast('백업 파일을 만들지 못했어요'); }
});
$('#restore').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  const b = $('[data-act="restore"]');
  if (!file || !b) return;
  work(b, async (progress) => {
    try {
      const r = await store.restore(file, progress);
      $('#backup').close(); // 알림이 창 뒤에 가리지 않게 먼저 닫는다
      toast(r.missing ? `${r.added}일을 불러왔지만 ${r.missing}일은 파일이 손상돼 읽지 못했어요` : r.added ? `${r.added}일을 불러왔어요` : '이미 모두 들어 있어요');
    } catch (err) { $('#backup').close(); if (err.message === 'format') toast('이 앱의 백업 파일이 아니에요'); else failSave(err); }
    render();
  });
});

const makePoster = (b) => work(b, async () => {
  if (!filled(year)) { toast('아직 채운 칸이 없어요'); return; }
  try {
    const S = 72, G = 4, M = 60, TOP = 150, n = daysIn(year), rows = Math.ceil(n / COLS);
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = M * 2 + COLS * S - G; c.height = TOP + rows * S - G + M;
    g.fillStyle = '#fbf9f5'; g.fillRect(0, 0, c.width, c.height);
    const font = getComputedStyle(document.body).fontFamily;
    g.textBaseline = 'middle';
    g.fillStyle = '#37312c'; g.font = `700 56px ${font}`; g.fillText(String(year), M, 80);
    g.fillStyle = '#736a61'; g.font = `400 28px ${font}`; g.textAlign = 'right'; g.fillText(`${filled(year)} / ${n}`, c.width - M, 84);
    await Promise.all(Array.from({ length: n }, async (_, i) => {
      const x = store.get(key(new Date(year, 0, 1 + i))), px = M + (i % COLS) * S, py = TOP + Math.floor(i / COLS) * S;
      g.fillStyle = x ? '#e9c98c' : '#efeae0';
      g.fillRect(px, py, S - G, S - G);
      if (!x || !x.thumb) return;
      const img = new Image();
      img.src = x.thumb;
      await img.decode();
      g.drawImage(img, px, py, S - G, S - G);
    }));
    const blob = await new Promise((ok, no) => { c.toBlob((r) => (r ? ok(r) : no(new Error('canvas'))), 'image/jpeg', 0.92); });
    offer(new File([blob], `1초일기-${year}.jpg`, { type: 'image/jpeg' }), `${year}년 모자이크`, `${filled(year)}칸을 한 장에 담았어요.`);
  } catch (e) { toast('그림을 만들지 못했어요'); }
});

/* ---------- 재생: 모자이크 자리에서 그해의 기록이 날짜순으로 넘어간다. 글이 있든 없든 한 장에 같은 시간 ---------- */
const SPEEDS = [['느리게', 2000], ['보통', 1000], ['빠르게', 500]];
let speed = 2000; // 한 장을 보여주는 시간 (밀리초)
let player = null; // days: 그해의 기록, pos: 지금 몇 번째, on: 재생 중, hold: 막대를 끄는 중, seq: 바뀌면 앞서 돌던 재생이 멈춘다, cache: 미리 읽은 사진
let lock = null;
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** 재생하는 동안 폰 화면이 꺼지지 않게 한다. 안 되는 폰에서는 그냥 넘어간다 */
async function awake(on) {
  try {
    if (!on) { const l = lock; lock = null; if (l) await l.release(); return; }
    if (lock || !navigator.wakeLock) return;
    const l = await navigator.wakeLock.request('screen');
    if (lock || !player || !player.on) l.release(); else { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); }
  } catch (e) { /* 재생에는 문제없다 */ }
}
function stopPlayer() {
  if (!player) return;
  player.on = false;
  player = null;
  awake(false);
}
function picture(src) { const img = new Image(); img.alt = ''; img.src = src; return img; }
/** 큰 사진을 미리 읽는다. 못 읽으면 작은 사진으로 대신한다. 글만 있는 날은 null */
function load(p, i) {
  if (!p.cache.has(i)) {
    const x = p.days[i];
    p.cache.set(i, !x.thumb ? Promise.resolve(null) : (async () => {
      try { const img = picture((await store.photo(x.date)) || x.thumb); await img.decode(); return img; } catch (e) { return picture(x.thumb); }
    })());
  }
  return p.cache.get(i);
}
/** 새 장면을 올린다. fade가 있으면 앞 장면 위로 겹치며 나타나고, 사진은 보이는 동안 아주 천천히 커지거나 작아진다 */
function scene(node, fade = 0) {
  const view = $('#view'), layer = document.createElement('div');
  for (const old of node.getAnimations()) old.cancel(); // 미리 읽어 둔 사진을 다시 쓸 때 앞서 커진 크기가 남지 않게
  layer.append(node);
  if (!fade) { view.replaceChildren(layer); return; }
  view.append(layer);
  const clear = () => { while (layer.parentNode === view && view.firstChild !== layer) view.firstChild.remove(); };
  layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing: 'ease-in-out' }).finished.then(clear, clear);
  if (node.tagName !== 'IMG' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const zoom = [{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }];
  node.animate(player.pos % 2 ? zoom : zoom.reverse(), { duration: speed + fade, easing: 'linear', fill: 'forwards' });
}
/** 앞 장면과 겹치는 시간. 느리게 볼 때도 너무 늘어지지 않게 한다 */
const fadeTime = () => Math.min(600, speed * 0.4);
function paint(p, img, fade = 0) {
  const x = p.days[p.pos], bar = $('#seek');
  if (img) scene(img, fade); else { const t = document.createElement('p'); t.textContent = x.text; scene(t, fade); }
  $('#playday').textContent = label(x.date);
  $('#playcount').textContent = `${p.pos + 1} / ${p.days.length}`;
  $('#playtext').textContent = img ? x.text : '';
  if (fade) $('#playtext').animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade });
  bar.value = p.pos;
  bar.setAttribute('aria-valuetext', label(x.date));
  for (const k of p.cache.keys()) if (k < p.pos - 1 || k > p.pos + 4) p.cache.delete(k);
}
async function run(p) {
  const seq = ++p.seq, live = () => player === p && p.on && !p.hold && p.seq === seq;
  while (live()) {
    if (p.pos + 1 >= p.days.length) { // 마지막 장은 조금 더 보여주고 모자이크로 돌아간다
      await sleep(Math.max(speed, 1500));
      if (live()) {
        render();
        $('.mosaic').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
        toast(`${p.days.length}일의 기록, 수고했어요`);
      }
      return;
    }
    for (let i = p.pos + 2; i <= p.pos + 4 && i < p.days.length; i++) load(p, i);
    const [img] = await Promise.all([load(p, p.pos + 1), sleep(speed)]);
    if (!live()) return;
    p.pos++;
    paint(p, img, fadeTime());
  }
}
function setPlaying(on) {
  const p = player;
  if (!p) return;
  p.on = on;
  $('[data-act="pause"]').textContent = on ? '잠깐 멈춤' : '이어서 재생';
  awake(on);
  if (on) run(p); else p.seq++;
}
/** 막대를 끄는 동안은 작은 사진으로 바로 보여주고, 잠깐 머무르면 큰 사진으로 바꾼다 */
async function seek(i) {
  const p = player, x = p.days[i], seq = ++p.seq;
  p.pos = i;
  p.hold = true;
  paint(p, x.thumb ? picture(x.thumb) : null);
  await sleep(120);
  if (player !== p || p.seq !== seq || !x.thumb) return;
  const img = await load(p, i);
  if (player === p && p.pos === i) scene(img);
}
function play() {
  if (busy) return;
  const days = store.all().filter((x) => x.date.startsWith(`${year}-`)).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!days.length) { toast('아직 채운 칸이 없어요'); return; }
  $('#album').innerHTML = `<div class="playhead"><b id="playday"></b><span id="playcount"></span></div>
    <div id="view"></div><p id="playtext"></p>
    <input type="range" id="seek" min="0" max="${days.length - 1}" step="1" value="0" aria-label="원하는 날로 가기"${days.length < 2 ? ' disabled' : ''}>
    <div class="speeds" role="group" aria-label="재생 속도">${SPEEDS.map(([name, ms]) => `<button type="button" data-act="speed" data-ms="${ms}" aria-pressed="${ms === speed}">${name}</button>`).join('')}</div>
    <div class="two"><button type="button" class="save" data-act="pause"></button><button type="button" data-act="mosaic">모자이크로</button></div>`;
  const p = player = { days, pos: 0, on: true, hold: false, seq: 0, cache: new Map() };
  const bar = $('#seek'), letGo = () => { if (player === p && p.hold) { p.hold = false; if (p.on) run(p); } };
  bar.addEventListener('input', () => seek(+bar.value));
  for (const e of ['change', 'pointerup', 'touchend', 'blur']) bar.addEventListener(e, letGo); // 제자리로 돌아오면 change가 오지 않는다
  paint(p, days[0].thumb ? picture(days[0].thumb) : null);
  load(p, 0).then((img) => { if (img && player === p && p.pos === 0) scene(img); });
  scrollTo(0, 0);
  $('[data-act="pause"]').focus({ preventScroll: true });
  setPlaying(true);
}
function setSpeed(b) {
  speed = +b.dataset.ms;
  for (const x of document.querySelectorAll('.speeds button')) x.setAttribute('aria-pressed', x === b);
  if (player && player.on && !player.hold) run(player);
}

/* ---------- 누르기 ---------- */
function step(n) {
  go(() => {
    if (tab === 'day') { const d = move(day, n); if (d >= FIRST && d <= today()) day = d; }
    if (tab === 'month') { const [y, m] = month.split('-').map(Number); month = key(new Date(y, m - 1 + n, 1)).slice(0, 7); }
    if (tab === 'year') year += n;
  });
}
const ACTS = {
  prev: () => step(-1), next: () => step(1), today: () => openDay(today()),
  pick: () => { if (!busy) { pickDay = day; $('#pick').click(); } },
  unphoto: () => { if (!busy) setPhoto(day, { thumb: '', photo: '' }, '사진을 뺐어요').catch(failSave); },
  untext: () => { if (!busy) clearText(day).catch(failSave); },
  play, pause: () => setPlaying(!player.on), speed: setSpeed, mosaic: () => { render(); $('[data-act="play"]').focus({ preventScroll: true }); },
  poster: makePoster, backup: makeBackup, restore: () => { if (!busy) $('#restore').click(); },
  shut: () => $('#backup').close(),
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act) ACTS[b.dataset.act](b);
  else if (b.dataset.day) openDay(b.dataset.day);
  else if (b.dataset.tab) {
    const secret = tapped(b.dataset.tab);
    go(() => {
      if (tab === 'day') { month = day.slice(0, 7); year = +day.slice(0, 4); }
      else if (b.dataset.tab === 'day') day = today();
      tab = b.dataset.tab;
      scrollTo(0, 0);
    }).then(() => { if (secret && tab === 'year') openBackup(); });
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'line') return;
  typed = { date: day, text: e.target.value };
  clearTimeout(typeTimer);
  typeTimer = setTimeout(flush, 500);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'line') flush();
  if (e.target.id === 'jump') { const v = e.target.value; if (v >= FIRST && v <= today()) openDay(v); else e.target.value = day; }
});
document.addEventListener('keydown', (e) => { if (e.target.id === 'line' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });

/* 접을 때 쓰던 글을 저장하고, 자정을 넘겨 다시 열면 오늘로 옮긴다 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { flush(); if (effect) effect.end(); if (player && player.on) setPlaying(false); return; }
  if (shownDay === today()) return;
  const old = shownDay;
  shownDay = today();
  if (!busy) go(() => { if (day === old) day = shownDay; });
});
addEventListener('pagehide', () => { flush(); });

/* 아이폰: 입력칸을 누를 때 생기는 자동 확대만 막음 (손가락 확대는 그대로 가능) */
if (/iPhone|iPad|iPod/.test(navigator.userAgent)) $('meta[name=viewport]').content += ', maximum-scale=1';

store.open().then(render, () => { $('#app').innerHTML = '<p class="empty">일기를 열지 못했어요. 사생활 보호 모드라면 끄고 다시 열어 주세요.</p>'; $('.tabs').hidden = true; });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
