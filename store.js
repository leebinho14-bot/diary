'use strict';

/* 저장소. 화면(app.js)은 여기 있는 함수만 쓴다. 사진과 글은 이 기기 안(IndexedDB)에만 있고 어디로도 보내지 않는다.
   days/{날짜}: {date: 'YYYY-MM-DD', text: 한 줄, thumb: 모자이크용 작은 사진|'', updated: 밀리초}
   photos/{날짜}: 큰 사진. 필요할 때만 읽는다 */
const store = (() => {
  const FORMAT = 'one-second-diary';
  const TEXT_MAX = 60;
  const days = new Map();
  let db;

  const isDate = (s) => {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  };
  const isPhoto = (s) => s === '' || (typeof s === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s));
  const valid = (x) => !!x && isDate(x.date) && typeof x.text === 'string' && x.text.length <= TEXT_MAX
    && isPhoto(x.thumb) && Number.isFinite(x.updated) && (x.thumb !== '' || x.text !== '');

  const ask = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  const done = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error); });

  async function open() {
    const req = indexedDB.open('diary', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('days', { keyPath: 'date' }); req.result.createObjectStore('photos'); };
    db = await ask(req);
    for (const x of await ask(db.transaction('days').objectStore('days').getAll())) if (valid(x)) days.set(x.date, x);
  }

  /** 하루를 통째로 바꾼다. photo가 undefined면 큰 사진은 그대로, ''면 지운다. 글과 사진은 함께 저장되거나 함께 실패한다 */
  async function put(x, photo) {
    const tx = db.transaction(['days', 'photos'], 'readwrite'), end = done(tx);
    const empty = !x.text && !x.thumb;
    if (empty) tx.objectStore('days').delete(x.date); else tx.objectStore('days').put(x);
    if (empty || photo === '') tx.objectStore('photos').delete(x.date);
    else if (photo !== undefined) tx.objectStore('photos').put(photo, x.date);
    await end;
    if (empty) days.delete(x.date); else days.set(x.date, x);
  }
  const photo = async (date) => (await ask(db.transaction('photos').objectStore('photos').get(date))) || '';

  /** 백업: 첫 줄은 머리말, 그다음은 한 줄에 하루씩. 사진이 많아도 한꺼번에 메모리에 올리지 않는다 */
  async function backup(progress) {
    const list = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const parts = [`${JSON.stringify({ format: FORMAT, version: 1, count: list.length })}\n`];
    for (const [i, x] of list.entries()) {
      parts.push(new Blob([`${JSON.stringify({ ...x, photo: await photo(x.date) })}\n`]));
      progress(i + 1, list.length);
    }
    return new Blob(parts, { type: 'application/octet-stream' });
  }

  async function* lines(file) {
    const reader = file.stream().getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done: end, value } = await reader.read();
      buf += end ? dec.decode() : dec.decode(value, { stream: true });
      let from = 0, at;
      while ((at = buf.indexOf('\n', from)) >= 0) { yield buf.slice(from, at); from = at + 1; }
      buf = buf.slice(from);
      if (end) { if (buf.trim()) yield buf; return; }
    }
  }
  /** 합치기: 없는 날은 넣고, 같은 날이 있으면 나중에 고친 쪽을 남긴다. 지금 일기를 지우지 않는다 */
  async function restore(file, progress) {
    let head, seen = 0, added = 0, bad = 0;
    for await (const line of lines(file)) {
      let x;
      try { x = JSON.parse(line); } catch (e) { x = null; }
      if (!head) {
        if (!x || x.format !== FORMAT || x.version !== 1) throw new Error('format');
        head = x;
        continue;
      }
      if (!valid(x) || !isPhoto(x.photo) || !x.photo !== !x.thumb) { bad++; continue; }
      seen++;
      const old = days.get(x.date);
      if (!old || old.updated < x.updated) {
        await put({ date: x.date, text: x.text, thumb: x.thumb, updated: x.updated }, x.photo);
        added++;
      }
      progress(seen, head.count);
    }
    if (!head) throw new Error('format');
    return { added, seen, missing: Math.max(bad, head.count - seen) };
  }

  return { TEXT_MAX, open, put, photo, backup, restore, get: (d) => days.get(d), has: (d) => days.has(d), all: () => [...days.values()] };
})();
