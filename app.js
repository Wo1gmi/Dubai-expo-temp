'use strict';
// Карточки и доступность лежат в data.json в ветке data этого же репозитория.
// Править код для новых карточек не нужно: все делается на самой странице.
const REPO = 'wo1gmi/Dubai-expo-temp', BRANCH = 'data', FILE = 'data.json';
const API = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${FILE}`;
const FROM = 6, TO = 24, HH = 40;
const PEOPLE = ['Маша', 'Света', 'Рома'];
const DAYS = [['5', 'Суббота'], ['6', 'Воскресенье'], ['7', 'Понедельник'], ['8', 'Вторник'], ['9', 'Среда'], ['10', 'Четверг'], ['11', 'Пятница'], ['12', 'Суббота'], ['13', 'Воскресенье']];
const PALETTE = { butter: [245, 200, 80], sky: [110, 175, 235], rose: [240, 130, 170], mint: [100, 200, 170], lavender: [165, 140, 230], peach: [245, 160, 110], gray: [140, 135, 125] };
const COLORS = ['peach', 'rose', 'lavender', 'sky', 'mint', 'butter'];

const $ = id => document.getElementById(id);
const rgba = (c, a) => `rgba(${(PALETTE[c] || PALETTE.gray).join(',')},${a})`;
const hatch = (c, a, b) => `repeating-linear-gradient(45deg, ${rgba(c, a)} 0 7px, ${rgba(c, b)} 7px 14px)`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('dubai.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dubai.' + k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') Object.assign(el.style, v); else if (v !== undefined) el[k] = v;
  }
  el.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return el;
}

// ---------- Данные ----------
// pending — изменения, которые еще не ушли в репозиторий. Они накладываются поверх
// свежей версии, поэтому одновременные правки разных карточек не затирают друг друга.
let remote = store.get('remote', { events: {}, avail: {} });
let pending = store.get('pending', []);
let key = store.get('key', '');
let problem = '', syncing = false;

function apply(base, ops) {
  const s = { events: { ...base.events }, avail: { ...base.avail } };
  for (const o of ops) { if (o.value === null) delete s[o.in][o.id]; else s[o.in][o.id] = o.value; }
  return s;
}
const state = () => apply(remote, pending);

function change(coll, id, value) {
  pending.push({ in: coll, id, value });
  store.set('pending', pending);
  render(); sync();
}

const headers = () => ({ Accept: 'application/vnd.github+json', ...(key ? { Authorization: 'Bearer ' + key } : {}) });
const decode = b64 => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0))));
const encode = obj => { let s = ''; new TextEncoder().encode(JSON.stringify(obj, null, 1)).forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };

async function read() {
  let r = await fetch(`${API}?ref=${BRANCH}`, { headers: headers(), cache: 'no-store' });
  if (r.status === 401 && key) r = await fetch(`${API}?ref=${BRANCH}`, { cache: 'no-store' });   // ключ истек, но смотреть можно и без него
  if (!r.ok) throw Object.assign(new Error('read'), { status: r.status });
  const j = await r.json();
  return { data: decode(j.content), sha: j.sha };
}

function keep(data) { remote = data; store.set('remote', remote); }

async function refresh() {
  if (syncing) return;
  let data = null;
  try { ({ data } = await read()); } catch {
    try { const r = await fetch(RAW, { cache: 'no-store' }); if (r.ok) data = await r.json(); } catch { /* нет сети: остается сохраненная копия */ }
  }
  if (syncing) return;
  if (data) keep(data);
  else if (!Object.keys(remote.events).length) problem = 'Не получилось загрузить расписание. Обнови страницу.';
  render();
}

async function sync() {
  if (syncing || !key || !pending.length) return;
  syncing = true; problem = ''; showStatus();
  try {
    for (let tries = 0; pending.length;) {
      const { data, sha } = await read();
      const n = pending.length, next = apply(data, pending.slice(0, n));
      const r = await fetch(API, {
        method: 'PUT', headers: headers(),
        body: JSON.stringify({ message: 'Update schedule', branch: BRANCH, sha, content: encode(next), committer: { name: 'Dubai schedule', email: 'noreply@example.com' } }),
      });
      if ((r.status === 409 || r.status === 422) && ++tries < 5) { await new Promise(ok => setTimeout(ok, 400 * tries)); continue; }
      if (!r.ok) throw Object.assign(new Error('write'), { status: r.status });
      keep(next);
      pending = pending.slice(n); store.set('pending', pending);
    }
  } catch (e) {
    problem = [401, 403, 404].includes(e.status)
      ? 'Ключ доступа не подходит или истек. Изменения пока видны только на этом устройстве.'
      : 'Не получилось отправить изменения. Они сохранены на этом устройстве.';
  }
  syncing = false; render();
}

function showStatus() {
  const el = $('status');
  el.replaceChildren();
  if (syncing) el.append('Сохраняем…');
  else if (problem) {
    el.append(problem + ' ');
    if (pending.length && key) el.append(h('button', { className: 'link', textContent: 'Повторить', onclick: sync }), ' ', h('button', { className: 'link', textContent: 'Сменить ключ', onclick: accessDialog }));
  } else if (pending.length) {
    el.append('Твои изменения видны только на этом устройстве. ', h('button', { className: 'link', textContent: 'Показать всем', onclick: accessDialog }));
  }
  el.hidden = !el.childNodes.length;
}

// ---------- Время ----------
const mins = t => { const [a, b] = t.split(':'); return +a * 60 + (+b || 0); };
const endMins = (s, e) => (mins(e) <= mins(s) ? TO * 60 : mins(e));      // закончилось после полуночи
const y = m => Math.max(0, Math.min(TO * 60, m) - FROM * 60) / 60 * HH;
const pad = t => t.padStart(5, '0');
const forInput = t => (t === '24:00' ? '00:00' : pad(t));
const span = e => `${e.start}–${e.end}`;
const tidy = t => t.replace(/^0(\d)/, '$1');
const box = (s, e) => ({ top: y(s) + 'px', height: Math.max(20, y(e) - y(s)) + 'px' });

// ---------- Расписание ----------
function availSlots(a) {
  if (!a) return [];
  if (a.mode === 'hours') return a.slots || [];
  if (a.mode === 'busy') return [{ kind: 'busy', start: '0:00', end: '24:00', all: true }];
  return [];
}
function availText(a) {
  if (a.note) return a.note;
  if (a.mode === 'free') return 'Свободно весь день';
  if (a.mode === 'busy') return 'Занято весь день';
  return (a.slots || []).map(s => `${s.kind === 'busy' ? 'Занято' : 'Свободно'} ${span(s)}`).join(', ');
}

// Карточки, которые пересекаются по времени, встают рядом
function lanes(list) {
  const items = list.map(e => ({ e, s: mins(e.start) - (e.buffer || 0), t: endMins(e.start, e.end) + (e.buffer || 0) })).sort((a, b) => a.s - b.s || b.t - a.t);
  let group = [], until = -1;
  const close = () => { const n = Math.max(0, ...group.map(i => i.lane + 1)); group.forEach(i => { i.of = n; }); group = []; };
  for (const it of items) {
    if (it.s >= until) { close(); until = -1; }
    it.lane = 0;
    while (group.some(g => g.lane === it.lane && g.t > it.s)) it.lane++;
    group.push(it); until = Math.max(until, it.t);
  }
  close();
  return items;
}

function drawColumn(col, day, who, s) {
  for (const a of availSlots(s.avail[`${day}-${who}`])) {
    const busy = a.kind === 'busy';
    const from = mins(a.start), to = endMins(a.start, a.end);
    col.append(h('div', { className: 'band', style: { ...box(from, to), borderRadius: '8px', background: busy ? hatch('gray', .30, .13) : rgba('mint', .22) } },
      h('b', { textContent: a.all ? 'Занято весь день' : `${busy ? 'Занято' : 'Свободно'} ${span(a)}`, onclick: ev => { ev.stopPropagation(); availDialog(day, who); } })));
  }
  const mine = Object.entries(s.events).map(([id, e]) => ({ id, ...e })).filter(e => e.day === day && e.who[who]);
  for (const e of mine.filter(e => e.band)) {
    const line = '1px dashed ' + rgba(e.color, .8);
    const maybe = e.who[who] === 'maybe';
    col.append(h('div', { className: 'band', style: { ...box(mins(e.start), endMins(e.start, e.end)), background: maybe ? hatch(e.color, .3, .12) : rgba(e.color, .36), borderTop: line, borderBottom: line } },
      h('b', { textContent: `${e.title} ${span(e)}`, onclick: ev => { ev.stopPropagation(); viewDialog(e.id); } })));
  }
  for (const { e, lane, of } of lanes(mine.filter(e => !e.band))) {
    const maybe = e.who[who] === 'maybe';
    const from = mins(e.start), to = endMins(e.start, e.end);
    const x = { left: `calc(${lane / of * 100}% + 3px)`, width: `calc(${100 / of}% - 6px)`, right: 'auto' };
    if (e.buffer) {
      for (const [a, b] of [[from - e.buffer, from], [to, to + e.buffer]]) {
        if (y(b) > y(a)) col.append(h('div', { className: 'buf', style: { ...x, top: y(a) + 'px', height: y(b) - y(a) + 'px', border: '1px dashed ' + rgba(e.color, .75), background: maybe ? hatch(e.color, .26, .08) : rgba(e.color, .28) } }));
      }
    }
    col.append(h('button', {
      className: 'ev', onclick: ev => { ev.stopPropagation(); viewDialog(e.id); },
      style: { ...x, ...box(from, to), background: maybe ? hatch(e.color, .42, .2) : rgba(e.color, .62), border: '1px solid ' + rgba(e.color, maybe ? .6 : .9) },
    }, e.title, h('small', { textContent: [span(e), e.place, e.price, e.note].filter(Boolean).join(' · ') })));
  }
}

function render() {
  const s = state();
  $('days').replaceChildren(...DAYS.map(([day, dow]) => {
    const notes = h('div', { className: 'notes' }, h('span'));
    PEOPLE.forEach((name, i) => {
      const a = s.avail[`${day}-${i}`];
      const text = a && availText(a);
      const dot = a && { free: 'mint', busy: 'gray', hours: 'butter' }[a.mode];
      notes.append(h('div', {}, h('button', { className: 'note' + (text ? '' : ' empty'), title: `${name}, ${day} декабря: когда свободно`, onclick: () => availDialog(day, i) },
        dot && h('i', { style: { background: rgba(dot, 1) } }), text || 'Доступность')));
    });
    const axis = h('div', { className: 'axis' });
    for (let t = FROM; t < TO; t++) axis.append(h('span', { textContent: String(t).padStart(2, '0') + ':00', style: { top: (t - FROM) * HH + 'px' } }));
    const plane = h('div', { className: 'plane' });
    PEOPLE.forEach((_, i) => {
      const col = h('div', { className: 'col', onclick: ev => {
        const half = Math.min(TO * 2 - 2, FROM * 2 + Math.floor((ev.clientY - col.getBoundingClientRect().top) / HH * 2));
        const t = n => `${Math.floor(n / 2)}:${n % 2 ? '30' : '00'}`;
        editDialog(null, { day, start: t(half), end: t(Math.min(half + 4, TO * 2)), who: { [i]: 'yes' } });
      } });
      drawColumn(col, day, i, s);
      plane.append(col);
    });
    return h('section', { className: 'day' },
      h('div', { className: 'dayhead' }, h('span', { className: 'num', textContent: day + ' дек' }), h('span', { className: 'dow', textContent: dow })),
      notes, h('div', { className: 'body', style: { height: (TO - FROM) * HH + 'px' } }, axis, plane));
  }));
  showStatus();
}

// ---------- Окна ----------
const dlg = $('dlg');
const done = () => dlg.close();
function open(...kids) { dlg.replaceChildren(...kids); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const btn = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick, className });
const field = (label, el) => h('label', { className: 'f' }, label, el);
const input = (value, props = {}) => h('input', { value: value || '', ...props });
const choice = (value, opts) => h('select', {}, ...opts.map(([v, t]) => h('option', { value: v, textContent: t, selected: v === value })));
function seg(name, value, opts, onchange) {
  return h('div', { className: 'seg' }, ...opts.map(([v, t]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value, onchange }), h('span', { textContent: t }))));
}
const picked = (form, name) => new FormData(form).get(name);

function viewDialog(id) {
  const e = state().events[id];
  if (!e) return;
  const going = s => PEOPLE.filter((_, i) => e.who[i] === s).join(', ');
  const line = (label, v) => v && h('p', {}, h('b', { textContent: label + ': ' }), v);
  const link = /^https?:\/\//i.test(e.url || '') && h('a', { href: e.url, target: '_blank', rel: 'noopener', textContent: 'Страница события' });
  open(h('h2', { textContent: e.title }), line('Когда', `${e.day} декабря, ${span(e)}`), ...[line('Где', e.place), line('Цена', e.price), line('Идут', going('yes')), line('Может быть', going('maybe')), line('Комментарий', e.note)].filter(Boolean),
    h('div', { className: 'acts' }, btn('Изменить', () => editDialog(id, e), 'main'), link, btn('Закрыть', done)));
}

function editDialog(id, e) {
  const day = choice(e.day, DAYS.map(([d, w]) => [d, `${d} дек, ${w.toLowerCase()}`]));
  const title = input(e.title, { required: true, maxLength: 120 });
  const start = input(forInput(e.start), { type: 'time', required: true }), end = input(forInput(e.end), { type: 'time', required: true });
  const place = input(e.place), price = input(e.price, { placeholder: '120 AED' });
  const url = input(e.url, { type: 'url', placeholder: 'https://' }), note = input(e.note);
  const band = h('input', { type: 'checkbox', checked: !!e.band }), buffer = h('input', { type: 'checkbox', checked: !!e.buffer });
  const err = h('div', { className: 'err', role: 'alert' });
  const color = e.color || COLORS[Object.keys(state().events).length % COLORS.length];
  const form = h('form', { onsubmit: ev => {
    ev.preventDefault();
    const who = {};
    PEOPLE.forEach((_, i) => { const v = picked(form, 'who' + i); if (v !== 'no') who[i] = v; });
    if (!title.value.trim()) { err.textContent = 'Напиши название.'; return; }
    if (!Object.keys(who).length) { err.textContent = 'Выбери, кто идет: карточка появится в колонке этого человека.'; return; }
    if (start.value === end.value) { err.textContent = 'Начало и конец совпадают.'; return; }
    const v = { day: day.value, start: tidy(start.value), end: end.value === '00:00' ? '24:00' : tidy(end.value), title: title.value.trim(), who, color: picked(form, 'color') };
    for (const [k, el] of Object.entries({ place, price, url, note })) if (el.value.trim()) v[k] = el.value.trim();
    if (band.checked) v.band = true;
    if (buffer.checked) v.buffer = e.buffer || 30;
    done();
    change('events', id || 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), v);
  } },
    h('h2', { textContent: id ? 'Изменить карточку' : 'Новая карточка' }),
    field('Название', title),
    h('div', { className: 'row' }, field('Дата', day), field('Начало', start), field('Конец', end)),
    h('div', { className: 'two' }, field('Место', place), field('Цена', price)),
    ...PEOPLE.map((p, i) => h('div', { className: 'person' }, p, seg('who' + i, e.who[i] || 'no', [['yes', 'Идет'], ['maybe', 'Может быть'], ['no', 'Нет']]))),
    h('div', { className: 'sw' }, ...COLORS.map(c => h('label', {}, h('input', { type: 'radio', name: 'color', value: c, checked: c === color, ariaLabel: 'Цвет ' + c }), h('span', { style: { background: rgba(c, 1) } })))),
    field('Ссылка', url), field('Комментарий', note),
    h('label', { className: 'check' }, buffer, 'Добавить по 30 минут на дорогу'),
    h('label', { className: 'check' }, band, 'Показать фоном (для долгих событий вроде экспо)'),
    err,
    h('div', { className: 'acts' }, h('button', { className: 'main', textContent: 'Сохранить' }), btn('Отмена', done),
      id && btn('Удалить', ev => {
        if (ev.target.dataset.sure) { done(); change('events', id, null); } else { ev.target.dataset.sure = 1; ev.target.textContent = 'Точно удалить?'; }
      }, 'del')));
  open(form);
  if (!id) title.focus();
}

function availDialog(day, who) {
  const id = `${day}-${who}`, a = state().avail[id] || { mode: 'free' };
  const list = h('div'), err = h('div', { className: 'err', role: 'alert' });
  const note = input(a.note, { placeholder: 'Например: вечером дома' });
  const addSlot = (s = { kind: 'busy', start: '10:00', end: '18:00' }) => {
    const row = h('div', { className: 'slot' }, choice(s.kind, [['busy', 'Занято'], ['free', 'Свободно']]),
      input(forInput(s.start), { type: 'time', required: true, ariaLabel: 'С' }), input(forInput(s.end), { type: 'time', required: true, ariaLabel: 'До' }),
      h('button', { type: 'button', className: 'x', textContent: '×', ariaLabel: 'Убрать', onclick: () => row.remove() }));
    list.append(row);
  };
  (a.slots || []).forEach(addSlot);
  const hours = h('div', { style: { marginTop: '12px' } }, list, btn('+ Еще время', () => addSlot(), 'link'));
  const toggle = () => {
    hours.hidden = picked(form, 'mode') !== 'hours';
    if (hours.hidden) list.querySelectorAll('input').forEach(i => { i.disabled = true; });
    else { list.querySelectorAll('input').forEach(i => { i.disabled = false; }); if (!list.children.length) addSlot(); }
  };
  const form = h('form', { onsubmit: ev => {
    ev.preventDefault();
    const v = { mode: picked(form, 'mode') };
    if (v.mode === 'hours') {
      v.slots = [...list.children].map(r => { const [k, s, e] = r.querySelectorAll('select,input'); return { kind: k.value, start: tidy(s.value), end: e.value === '00:00' ? '24:00' : tidy(e.value) }; });
      if (!v.slots.length) { err.textContent = 'Добавь хотя бы одно время.'; return; }
      if (v.slots.some(s => s.start === s.end)) { err.textContent = 'Начало и конец совпадают.'; return; }
    }
    if (note.value.trim()) v.note = note.value.trim();
    done(); change('avail', id, v);
  } },
    h('h2', { textContent: `${PEOPLE[who]}, ${day} декабря` }),
    seg('mode', a.mode, [['free', 'Свободно'], ['busy', 'Занято'], ['hours', 'По часам']], () => toggle()),
    hours, h('div', { style: { height: '14px' } }), field('Комментарий', note), err,
    h('div', { className: 'acts' }, h('button', { className: 'main', textContent: 'Сохранить' }), btn('Отмена', done),
      state().avail[id] && btn('Очистить', () => { done(); change('avail', id, null); }, 'del')));
  open(form); toggle();
}

function accessDialog() {
  if (key && !problem) {
    const link = location.origin + location.pathname + '#key=' + key;
    open(h('h2', { textContent: 'Общий доступ' }),
      h('p', { textContent: 'На этом устройстве изменения сразу видны всем. Чтобы Маша, Света и Рома тоже могли править расписание, отправь им ссылку. Не публикуй ее: с ней можно менять всю страницу.' }),
      h('div', { className: 'acts' }, btn('Скопировать ссылку', async ev => {
        try { await navigator.clipboard.writeText(link); ev.target.textContent = 'Скопировано'; } catch { ev.target.replaceWith(input(link, { readOnly: true })); }
      }, 'main'), btn('Закрыть', done), btn('Отключить', () => { key = ''; store.set('key', ''); done(); render(); }, 'del')));
    return;
  }
  const make = 'https://github.com/settings/personal-access-tokens/new?name=Dubai+schedule&target_name=wo1gmi&expires_in=30&contents=write';
  const k = input('', { required: true, autocomplete: 'off', placeholder: 'github_pat_…' });
  open(h('form', { onsubmit: ev => { ev.preventDefault(); setKey(k.value); done(); } },
    h('h2', { textContent: 'Показывать изменения всем' }),
    h('p', { textContent: 'Нужен ключ от репозитория. Создать его надо один раз, потом остальным хватит ссылки.' }),
    h('p', {}, '1. Войди в GitHub как wo1gmi и ', h('a', { href: make, target: '_blank', rel: 'noopener', textContent: 'открой создание ключа' }), '.'),
    h('p', { textContent: '2. В Repository access выбери Only select repositories и Dubai-expo-temp. В Permissions должно быть Contents: Read and write.' }),
    h('p', { textContent: '3. Нажми Generate token и вставь ключ сюда.' }),
    field('Ключ', k),
    h('div', { className: 'acts' }, h('button', { className: 'main', textContent: 'Подключить' }), btn('Отмена', done))));
}

function setKey(v) { key = v.trim(); problem = ''; store.set('key', key); render(); sync(); }

// ---------- Запуск ----------
const shared = location.hash.match(/^#key=([\w-]+)$/);
if (shared) { history.replaceState(null, '', location.pathname + location.search); setKey(shared[1]); }
$('add').onclick = () => editDialog(null, { day: DAYS[0][0], start: '18:00', end: '21:00', who: { 0: 'maybe', 1: 'maybe', 2: 'maybe' } });
$('access').onclick = accessDialog;
render();
refresh().then(sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh().then(sync); });
