'use strict';
/* Nutrición — app personal de Roberto. Datos guardados solo en este iPhone (IndexedDB). */

const VERSION = '1.0.0';
const MEALS = ['Desayuno', 'Media mañana', 'Almuerzo', 'Merienda', 'Cena', 'Extra'];
const AB = { 'Desayuno': 'DE', 'Media mañana': 'MM', 'Almuerzo': 'AL', 'Merienda': 'ME', 'Cena': 'CE', 'Extra': 'EX' };
const DEF_CFG = { kcal: 1800, prot: 140, carb: 180, grasa: 55, agua: 2750, get: 2250, metaGrasa: 17, metaFecha: '2027-02-24' };
const ACTS = ['Fuerza', 'Caminata', 'Fútbol', 'Otra'];

let S = { comidas: [], agua: {}, cuerpo: [], actividad: [], favoritos: [], config: { ...DEF_CFG }, nextId: 1, ultimoRespaldo: null };
const st = { view: 'hoy', day: today(), regTab: 'chat', preview: [], range: 7, actTipo: 'Fuerza' };

/* ---------- utilidades ---------- */
function pad(n) { return String(n).padStart(2, '0'); }
function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function today() { return iso(new Date()); }
function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); }
function fmtDay(s) { const d = parseISO(s); return ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][d.getDay()] + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }
function fmtShort(s) { const d = parseISO(s); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }
function nf(n, dec = 0) { return Number(n || 0).toLocaleString('es-PY', { minimumFractionDigits: dec, maximumFractionDigits: dec }); }
function litros(ml) { return nf(ml / 1000, 2).replace(/,?0+$/, ''); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function nid() { return S.nextId++; }
function num(s) {
  s = String(s ?? '').trim().replace(/\s/g, '');
  if (!s) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  const v = parseFloat(s);
  return isNaN(v) ? NaN : v;
}
function r1(v) { return Math.round(v * 10) / 10; }
function mealByHour() { const h = new Date().getHours(); return h < 10 ? 'Desayuno' : h < 12 ? 'Media mañana' : h < 15 ? 'Almuerzo' : h < 19 ? 'Merienda' : 'Cena'; }
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200); }

/* ---------- almacenamiento (IndexedDB) ---------- */
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('nutricion-roberto', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function load() {
  const d = await db();
  return new Promise(res => {
    const q = d.transaction('kv').objectStore('kv').get('estado');
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => res(null);
  });
}
async function save() {
  const d = await db();
  d.transaction('kv', 'readwrite').objectStore('kv').put(JSON.parse(JSON.stringify(S)), 'estado');
}
function commit() { save(); render(); }

/* ---------- cálculos ---------- */
function dayTot(f) {
  return S.comidas.filter(c => c.fecha === f).reduce((a, c) => ({ kcal: a.kcal + c.kcal, p: a.p + c.p, c: a.c + c.c, g: a.g + c.g, n: a.n + 1 }), { kcal: 0, p: 0, c: 0, g: 0, n: 0 });
}
function pesoDe(f) { const e = S.cuerpo.find(x => x.tipo === 'peso' && x.fecha === f); return e ? e.valor : null; }
function ultimo(tipo, hasta) { return S.cuerpo.filter(x => x.tipo === tipo && x.fecha <= hasta).sort((a, b) => a.fecha < b.fecha ? 1 : -1)[0] || null; }
function prom7(f) {
  const v = []; for (let i = 0; i < 7; i++) { const p = pesoDe(addDays(f, -i)); if (p != null) v.push(p); }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
function rango(fin, n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(addDays(fin, -i)); return out; }
function primerDia() {
  const f = [...S.comidas.map(c => c.fecha), ...S.cuerpo.map(c => c.fecha), ...Object.keys(S.agua)].sort()[0];
  return f || today();
}
function semanaDe(f) { const d = parseISO(f); const dow = (d.getDay() + 6) % 7; const lun = addDays(f, -dow); return rango(addDays(lun, 6), 7); }

/* ---------- parser de renglones del chat ---------- */
function parseDate(s) {
  s = s.trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; const r = `${y}-${pad(+m[2])}-${pad(+m[1])}`; return isNaN(parseISO(r)) ? null : r; }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return null;
}
function normMeal(s) {
  const t = s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return { 'desayuno': 'Desayuno', 'media manana': 'Media mañana', 'colacion': 'Media mañana', 'almuerzo': 'Almuerzo', 'merienda': 'Merienda', 'cena': 'Cena', 'extra': 'Extra', 'snack': 'Extra' }[t] || null;
}
function parseLines(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('```')).map((l, i) => {
    const p = l.split(';').map(x => x.trim());
    const n = `Renglón ${i + 1}`;
    if (p.length < 8) return { err: `${n}: tiene ${p.length} campos y necesita 8` };
    const fecha = parseDate(p[0]); if (!fecha) return { err: `${n}: fecha inválida (${esc(p[0])})` };
    const comida = normMeal(p[1]); if (!comida) return { err: `${n}: comida desconocida (${esc(p[1])})` };
    const v = p.slice(4, 8).map(num); if (v.some(isNaN)) return { err: `${n}: algún número es inválido` };
    return { fecha, comida, desc: p[2], cant: p[3], kcal: v[0], p: v[1], c: v[2], g: v[3] };
  });
}

/* ---------- vistas ---------- */
const I = {
  star: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  starOn: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  del: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  plus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
};
function stat(l, v, cls = '') { return `<div class="stat ${cls}"><span class="muted sm">${l}</span><b>${v}</b></div>`; }
function macro(l, v, meta, col) { return `<div class="macro"><span class="muted sm">${l}</span><b>${nf(v)} / ${nf(meta)} g</b><div class="bar thin"><i style="width:${Math.min(100, v / meta * 100)}%;background:${col}"></i></div></div>`; }

function header(title) {
  const f = st.day;
  return `<header class="top"><h1>${title}</h1><div class="daynav"><button data-a="prev" aria-label="Día anterior">‹</button><button data-a="hoy" class="daylbl" aria-label="Ir a hoy">${fmtDay(f)}</button><button data-a="next" aria-label="Día siguiente">›</button></div></header>`;
}

function vHoy() {
  const f = st.day, t = dayTot(f), c = S.config, rest = c.kcal - t.kcal, agua = S.agua[f] || 0, bal = c.get - t.kcal;
  const favDesc = new Set(S.favoritos.map(x => x.desc.toLowerCase()));
  const meals = MEALS.map(m => {
    const es = S.comidas.filter(x => x.fecha === f && x.comida === m);
    if (!es.length && m === 'Extra') return '';
    const sub = es.reduce((a, x) => a + x.kcal, 0);
    return `<div class="meal"><div class="mhead"><div class="badge">${AB[m]}</div><div class="mname"><b>${m}</b>${es.length ? '' : '<span class="muted xs">Sin registrar</span>'}</div>
      ${es.length ? `<span class="mk">${nf(sub)}</span>` : `<button class="ico" data-a="addmeal" data-m="${m}" aria-label="Registrar ${m}">${I.plus}</button>`}</div>
      ${es.map(x => `<div class="ent"><div class="grow"><b>${esc(x.desc)}</b><span class="muted xs">${esc(x.cant)} · ${nf(x.kcal)} kcal · P ${nf(x.p)} · C ${nf(x.c)} · G ${nf(x.g)}</span></div>
        <button class="ico ${favDesc.has(x.desc.toLowerCase()) ? 'on' : ''}" data-a="fav" data-id="${x.id}" aria-label="Guardar como favorito">${favDesc.has(x.desc.toLowerCase()) ? I.starOn : I.star}</button>
        <button class="ico" data-a="delc" data-id="${x.id}" aria-label="Borrar">${I.del}</button></div>`).join('')}</div>`;
  }).join('');
  return `${header(f === today() ? 'Hoy' : 'Día')}
  <section class="card"><div class="row3">${stat('Consumidas', nf(t.kcal))}${stat('Meta', nf(c.kcal))}${stat(rest >= 0 ? 'Restantes' : 'Excedido', nf(Math.abs(rest)), rest >= 0 ? 'ok' : 'warn')}</div>
    <div class="bar"><i style="width:${Math.min(100, t.kcal / c.kcal * 100)}%;background:${rest >= 0 ? 'var(--acc)' : 'var(--org)'}"></i></div>
    <p class="muted sm">${t.n ? `Balance con GET ${nf(c.get)}: <b style="color:var(--tx)">${bal >= 0 ? 'déficit' : 'superávit'} ≈ ${nf(Math.abs(bal))} kcal</b>` : 'Todavía no hay comidas registradas este día.'}</p></section>
  <section class="card grid3">${macro('Proteína', t.p, c.prot, 'var(--acc)')}${macro('Carbos', t.c, c.carb, 'var(--org)')}${macro('Grasas', t.g, c.grasa, 'var(--pur)')}</section>
  <section class="card water"><div class="grow"><span class="muted sm">Agua</span><b class="big2">${litros(agua)} / ${litros(c.agua)} L</b><div class="bar thin"><i style="width:${Math.min(100, agua / c.agua * 100)}%;background:var(--wat)"></i></div></div>
    <button class="pill" data-a="agua" data-v="-250" aria-label="Restar 250 ml">−</button><button class="pill" data-a="agua" data-v="250">+250</button><button class="pill dark" data-a="agua" data-v="500">+500</button></section>
  <h2 class="sec">COMIDAS</h2><section class="card list">${meals}</section>`;
}

function vReg() {
  const tabs = [['chat', 'Desde el chat'], ['fav', 'Favoritos'], ['manual', 'Manual']].map(([k, l]) => `<button class="chip ${st.regTab === k ? 'on' : ''}" data-a="regtab" data-v="${k}">${l}</button>`).join('');
  let body = '';
  if (st.regTab === 'chat') {
    body = `<label for="paste">Pegá los renglones que te pasó Claude</label>
      <textarea id="paste" placeholder="09/12/2026;Desayuno;Huevos revueltos;2 huevos;180;13;1;13" autocapitalize="off" autocorrect="off" spellcheck="false">${esc(st.pasteText || '')}</textarea>
      <div style="display:flex;gap:8px;margin:10px 0 4px"><button class="pill" data-a="pegar">Pegar del portapapeles</button><button class="pill" data-a="limpiar">Limpiar</button></div>
      <div id="pv">${pvHtml()}</div>`;
  } else if (st.regTab === 'fav') {
    body = `<p class="muted sm" style="margin:0 4px 10px">Se agregan al ${fmtDay(st.day)}. Tocá la ★ en un registro de Hoy para guardarlo acá.</p>
      <section class="card list">${S.favoritos.length ? S.favoritos.map(x => `<div class="fav"><div class="grow"><b style="font-size:15px">${esc(x.desc)}</b><span class="muted xs">${esc(x.comida)} · ${esc(x.cant)} · ${nf(x.kcal)} kcal · P ${nf(x.p)}</span></div>
        <button class="ico" data-a="delfav" data-id="${x.id}" aria-label="Quitar favorito">${I.del}</button><button class="pill acc" data-a="usefav" data-id="${x.id}">Agregar</button></div>`).join('') : '<div class="empty">Todavía no tenés favoritos.</div>'}</section>`;
  } else {
    const m = st.regMeal || mealByHour();
    body = `<p class="muted sm" style="margin:0 4px 10px">Se agrega al ${fmtDay(st.day)}.</p>
      <div class="f"><label for="mm">Comida</label><select id="mm">${MEALS.map(x => `<option ${x === m ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="f"><label for="md">Descripción</label><input id="md" placeholder="Ej.: Banana"></div>
      <div class="grid2 f"><div><label for="mc">Cantidad</label><input id="mc" placeholder="1 unidad"></div><div><label for="mk">Kcal</label><input id="mk" inputmode="decimal"></div></div>
      <div class="grid3 f"><div><label for="mp">Prot. (g)</label><input id="mp" inputmode="decimal"></div><div><label for="mcar">Carbos (g)</label><input id="mcar" inputmode="decimal"></div><div><label for="mg">Grasas (g)</label><input id="mg" inputmode="decimal"></div></div>
      <button class="btn" data-a="manual">Agregar</button>`;
  }
  return `<header class="top"><h1>Registrar</h1></header><div class="chips">${tabs}</div>${body}`;
}
function pvHtml() {
  const pv = st.preview, ok = pv.filter(x => !x.err), errs = pv.filter(x => x.err);
  if (!pv.length) return '';
  const tot = ok.reduce((a, x) => ({ k: a.k + x.kcal, p: a.p + x.p, c: a.c + x.c, g: a.g + x.g }), { k: 0, p: 0, c: 0, g: 0 });
  return `<h2 class="sec">VISTA PREVIA · ${ok.length} REGISTRO${ok.length === 1 ? '' : 'S'}</h2>
    ${errs.map(e => `<p class="err" style="margin:0 4px 6px">${e.err}</p>`).join('')}
    ${ok.length ? `<section class="card list">${ok.map(x => `<div class="pv"><div class="t"><span>${esc(x.desc)}</span><span>${nf(x.kcal)} kcal</span></div><span class="muted xs">${fmtShort(x.fecha)} · ${x.comida} · ${esc(x.cant)} · P ${nf(x.p)} · C ${nf(x.c)} · G ${nf(x.g)}</span></div>`).join('')}</section>
    <div class="tot"><span class="muted">Total a agregar</span><b>${nf(tot.k)} kcal · P ${nf(tot.p)} · C ${nf(tot.c)} · G ${nf(tot.g)}</b></div>` : ''}
    <button class="btn" data-a="addpv" ${ok.length ? '' : 'disabled'}>Agregar ${ok.length} registro${ok.length === 1 ? '' : 's'}</button>`;
}

function vCuerpo() {
  const f = st.day, p = pesoDe(f), a7 = prom7(f), a7prev = prom7(addDays(f, -7));
  const cin = ultimo('cintura', f), bio = ultimo('bio', f), sem = semanaDe(f);
  const actsHoy = S.actividad.filter(x => x.fecha === f);
  const fuerzaSem = S.actividad.filter(x => sem.includes(x.fecha) && x.tipo === 'Fuerza').length;
  const dif = a7 != null && a7prev != null ? a7 - a7prev : null;
  return `${header('Cuerpo')}
  <section class="card"><div class="f inline"><div><label for="peso">Peso en ayunas (kg)</label><input id="peso" inputmode="decimal" value="${p != null ? nf(p, 1) : ''}" placeholder="72,4"></div><button class="pill acc" style="height:48px" data-a="peso">Guardar</button></div>
    <div class="grid2">${stat('Promedio 7 días', a7 != null ? nf(a7, 1) + ' kg' : '—')}${stat('vs. 7 días antes', dif != null ? (dif > 0 ? '+' : '−') + nf(Math.abs(dif), 1) + ' kg' : '—', dif != null && dif <= 0 ? 'ok' : '')}</div></section>
  <section class="card"><div class="f inline"><div><label for="cin">Cintura a la altura del ombligo (cm)</label><input id="cin" inputmode="decimal" placeholder="${cin ? nf(cin.valor, 1) : 'cm'}"></div><button class="pill acc" style="height:48px" data-a="cintura">Guardar</button></div>
    <p class="muted sm">Última: ${cin ? `<b style="color:var(--tx)">${nf(cin.valor, 1)} cm</b> (${fmtShort(cin.fecha)})` : '—'} · una vez por semana</p></section>
  <section class="card"><p style="font-weight:600;margin-bottom:10px">Bioimpedancia <span class="muted xs" style="font-weight:400">· cada 2 semanas</span></p>
    <div class="grid2 f"><div><label for="bg">% grasa</label><input id="bg" inputmode="decimal" placeholder="${bio ? nf(bio.grasa, 1) : '%'}"></div><div><label for="bm">Músculo (kg)</label><input id="bm" inputmode="decimal" placeholder="${bio ? nf(bio.musculo, 1) : 'kg'}"></div></div>
    <button class="btn sec" data-a="bio">Guardar medición</button>
    <div class="grid3">${stat('% grasa', bio ? nf(bio.grasa, 1) + ' %' : '—')}${stat('Músculo', bio && bio.musculo ? nf(bio.musculo, 1) + ' kg' : '—')}${stat('Meta ' + fmtShort(S.config.metaFecha), '≈ ' + nf(S.config.metaGrasa) + ' %')}</div></section>
  <h2 class="sec">ACTIVIDAD</h2>
  <section class="card"><div class="chips">${ACTS.map(x => `<button class="chip ${st.actTipo === x ? 'on' : ''}" data-a="acttipo" data-v="${x}">${x}</button>`).join('')}</div>
    <div class="f inline"><div><label for="amin">Minutos</label><input id="amin" inputmode="numeric" placeholder="40"></div><div><label for="apas">Pasos (opcional)</label><input id="apas" inputmode="numeric"></div><button class="pill acc" style="height:48px" data-a="act">Agregar</button></div>
    ${actsHoy.map(x => `<div class="fav" style="padding-left:0"><div class="grow"><b style="font-size:15px">${x.tipo} · ${x.min} min</b>${x.pasos ? `<span class="muted xs">${nf(x.pasos)} pasos</span>` : ''}</div><button class="ico" data-a="delact" data-id="${x.id}" aria-label="Borrar actividad">${I.del}</button></div>`).join('')}
    <p class="muted sm" style="margin-top:8px">Fuerza esta semana: <b style="color:var(--tx)">${fuerzaSem} de 4–5</b>. El ejercicio no suma calorías a la meta.</p></section>`;
}

function chartPeso(days) {
  const W = 340, H = 140, L = 30, T = 10, B = 20;
  const raw = days.map(d => pesoDe(d)), avg = days.map(d => pesoDe(d) != null || days.length <= 31 ? prom7(d) : null);
  const vals = [...raw, ...avg].filter(v => v != null);
  if (!vals.length) return '<div class="empty">Sin pesos registrados todavía.</div>';
  let mn = Math.min(...vals) - 0.3, mx = Math.max(...vals) + 0.3;
  const x = i => days.length === 1 ? L + (W - L) / 2 : L + i * (W - L - 6) / (days.length - 1);
  const y = v => T + (mx - v) / (mx - mn) * (H - T - B);
  const line = avg.map((v, i) => v != null ? `${x(i)},${y(v)}` : null).filter(Boolean).join(' ');
  return `<svg role="img" aria-label="Peso diario y promedio de 7 días" viewBox="0 0 ${W} ${H}" width="100%">
    ${[mx - 0.3, (mx + mn) / 2, mn + 0.3].map(v => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#EEF0F3"/><text x="0" y="${y(v) + 4}" font-size="10" fill="#5B6472">${nf(v, 1)}</text>`).join('')}
    ${raw.map((v, i) => v != null ? `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="#9AA3AF"/>` : '').join('')}
    <polyline points="${line}" fill="none" stroke="#1D6A8A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="${L}" y="${H - 4}" font-size="10" fill="#5B6472">${fmtShort(days[0])}</text><text x="${W}" y="${H - 4}" font-size="10" fill="#5B6472" text-anchor="end">${fmtShort(days[days.length - 1])}</text></svg>`;
}
function chartKcal(days) {
  const W = 340, H = 120, B = 18, c = S.config.kcal;
  const ks = days.map(d => dayTot(d).kcal), mx = Math.max(c * 1.3, ...ks);
  const bw = (W / days.length) * 0.7, y = v => (H - B) - v / mx * (H - B - 4);
  const lbl = days.length <= 7 ? days.map((d, i) => `<text x="${(i + 0.5) * W / days.length}" y="${H - 4}" font-size="10" fill="#5B6472" text-anchor="middle">${['D', 'L', 'M', 'M', 'J', 'V', 'S'][parseISO(d).getDay()]}</text>`).join('') : `<text x="0" y="${H - 4}" font-size="10" fill="#5B6472">${fmtShort(days[0])}</text><text x="${W}" y="${H - 4}" font-size="10" fill="#5B6472" text-anchor="end">${fmtShort(days[days.length - 1])}</text>`;
  return `<svg role="img" aria-label="Calorías por día contra la meta" viewBox="0 0 ${W} ${H}" width="100%">
    ${ks.map((k, i) => k ? `<rect x="${(i + 0.15) * W / days.length}" y="${y(k)}" width="${bw}" height="${(H - B) - y(k)}" rx="3" fill="${k > c * 1.05 ? '#C77A1C' : '#1D6A8A'}"/>` : '').join('')}
    <line x1="0" x2="${W}" y1="${y(c)}" y2="${y(c)}" stroke="#141A22" stroke-dasharray="4 4"/>${lbl}</svg>`;
}
function resumen(days) {
  const c = S.config, conDatos = days.filter(d => dayTot(d).n);
  const def = conDatos.reduce((a, d) => a + (c.get - dayTot(d).kcal), 0);
  const aguaDias = days.filter(d => S.agua[d]);
  const aguaProm = aguaDias.length ? aguaDias.reduce((a, d) => a + S.agua[d], 0) / aguaDias.length : 0;
  const enMeta = days.filter(d => (S.agua[d] || 0) >= c.agua).length;
  const kProm = conDatos.length ? conDatos.reduce((a, d) => a + dayTot(d).kcal, 0) / conDatos.length : 0;
  const pProm = conDatos.length ? conDatos.reduce((a, d) => a + dayTot(d).p, 0) / conDatos.length : 0;
  const fuerza = S.actividad.filter(x => days.includes(x.fecha) && x.tipo === 'Fuerza').length;
  return { def, aguaProm, enMeta, kProm, pProm, fuerza, n: conDatos.length };
}
function vProg() {
  const fin = today(), n = st.range || Math.max(7, Math.round((parseISO(fin) - parseISO(primerDia())) / 864e5) + 1);
  const days = rango(fin, n), r = resumen(days);
  const rb = [[7, 'Semana'], [30, 'Mes'], [0, 'Todo']].map(([k, l]) => `<button class="chip ${st.range === k ? 'on' : ''}" data-a="range" data-v="${k}">${l}</button>`).join('');
  return `<header class="top"><h1>Progreso</h1></header><div class="chips">${rb}</div>
  <section class="card"><p style="font-weight:600;margin-bottom:6px">Peso <span class="muted xs" style="font-weight:400">· línea = promedio 7 días</span></p>${chartPeso(days)}</section>
  <section class="card"><p style="font-weight:600;margin-bottom:6px">Calorías por día <span class="muted xs" style="font-weight:400">· punteada = meta ${nf(S.config.kcal)}</span></p>${chartKcal(days)}</section>
  <div class="grid2">
    <section class="card">${stat('Déficit acumulado', nf(r.def) + ' kcal')}<span class="muted xs">≈ ${nf(r.def / 7700, 2)} kg de grasa · ${r.n} días con registro</span></section>
    <section class="card">${stat('Promedio diario', nf(r.kProm) + ' kcal')}<span class="muted xs">Proteína ${nf(r.pProm)} g/día</span></section>
    <section class="card">${stat('Agua promedio', litros(r.aguaProm) + ' L')}<span class="muted xs">${r.enMeta} de ${days.length} días en meta</span></section>
    <section class="card">${stat('Fuerza', r.fuerza + ' sesiones')}<span class="muted xs">en el período</span></section>
  </div>
  <button class="btn" data-a="copiar">Copiar resumen semanal para Claude</button>`;
}

function vMas() {
  const c = S.config, fld = (id, l, v) => `<div><label for="${id}">${l}</label><input id="${id}" inputmode="decimal" value="${v}"></div>`;
  return `<header class="top"><h1>Más</h1></header>
  <h2 class="sec" style="margin-top:0">METAS DIARIAS</h2>
  <section class="card"><div class="grid2 f">${fld('ck', 'Calorías', c.kcal)}${fld('cget', 'GET estimado', c.get)}${fld('cp', 'Proteína (g)', c.prot)}${fld('cc', 'Carbos (g)', c.carb)}${fld('cg', 'Grasas (g)', c.grasa)}${fld('ca', 'Agua (ml)', c.agua)}</div>
    <div class="grid2 f">${fld('cmg', 'Meta % grasa', c.metaGrasa)}<div><label for="cmf">Fecha meta</label><input id="cmf" type="date" value="${c.metaFecha}"></div></div>
    <button class="btn" data-a="cfg">Guardar metas</button></section>
  <h2 class="sec">RESPALDO</h2>
  <section class="card"><p class="muted sm" style="margin-bottom:12px">Tus datos viven solo en este iPhone. Exportá un respaldo cada semana y guardalo en Archivos o en Drive.<br>Último respaldo: <b style="color:var(--tx)">${S.ultimoRespaldo ? fmtShort(S.ultimoRespaldo) + '/' + S.ultimoRespaldo.slice(0, 4) : 'nunca'}</b></p>
    <button class="btn" data-a="export">Exportar respaldo (JSON)</button>
    <label for="imp" class="btn sec" style="display:flex;align-items:center;justify-content:center;color:var(--tx);font-size:15px;margin:0">Importar respaldo</label>
    <input id="imp" type="file" accept="application/json,.json" style="display:none"></section>
  <p class="muted xs" style="text-align:center;margin-top:16px">Nutrición v${VERSION} · ${S.comidas.length} registros de comida</p>`;
}

/* ---------- render ---------- */
function render() {
  const v = { hoy: vHoy, reg: vReg, prog: vProg, cuerpo: vCuerpo, mas: vMas }[st.view];
  document.getElementById('app').innerHTML = v();
  const tb = (k, l, svg) => `<button class="${st.view === k ? 'on' : ''}" data-a="go" data-v="${k}">${svg}${l}</button>`;
  document.getElementById('tabs').innerHTML =
    tb('hoy', 'Hoy', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>') +
    tb('prog', 'Progreso', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/></svg>') +
    `<button class="fab" data-a="go" data-v="reg" aria-label="Registrar">${I.plus}</button>` +
    tb('cuerpo', 'Cuerpo', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="7" r="3"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/></svg>') +
    tb('mas', 'Más', '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>');
}

/* ---------- acciones ---------- */
function val(id) { const e = document.getElementById(id); return e ? e.value : ''; }
function addCuerpo(tipo, datos) { S.cuerpo = S.cuerpo.filter(x => !(x.tipo === tipo && x.fecha === st.day)); S.cuerpo.push({ id: nid(), fecha: st.day, tipo, ...datos }); }
async function exportar() {
  const fecha = today();
  const blob = new Blob([JSON.stringify({ app: 'nutricion', version: 1, fecha: new Date().toISOString(), data: S })], { type: 'application/json' });
  const name = `respaldo-nutricion-${fecha}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: name });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    S.ultimoRespaldo = fecha; commit(); toast('Respaldo exportado');
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo exportar'); }
}
async function copiarTexto(txt) {
  try { await navigator.clipboard.writeText(txt); return true; }
  catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
}
function textoResumen() {
  const days = rango(today(), 7), r = resumen(days), c = S.config;
  const lines = days.map(d => { const t = dayTot(d), p = pesoDe(d), a = S.agua[d] || 0, act = S.actividad.filter(x => x.fecha === d).map(x => `${x.tipo} ${x.min}′`).join(', ');
    return `${fmtDay(d)}: ${t.n ? `${nf(t.kcal)} kcal · P ${nf(t.p)} · C ${nf(t.c)} · G ${nf(t.g)}` : 'sin registro'} · agua ${litros(a)} L${p != null ? ` · peso ${nf(p, 1)}` : ''}${act ? ` · ${act}` : ''}`; });
  const a7 = prom7(today()), a7p = prom7(addDays(today(), -7)), cin = ultimo('cintura', today()), bio = ultimo('bio', today());
  return `RESUMEN SEMANAL ${fmtShort(days[0])} al ${fmtShort(days[6])}
Metas: ${nf(c.kcal)} kcal · P ${c.prot} · C ${c.carb} · G ${c.grasa} · agua ${litros(c.agua)} L · GET ${nf(c.get)}
${lines.join('\n')}
Promedios (${r.n} días con registro): ${nf(r.kProm)} kcal · P ${nf(r.pProm)} g · agua ${litros(r.aguaProm)} L (${r.enMeta}/7 en meta)
Déficit acumulado: ${nf(r.def)} kcal (≈ ${nf(r.def / 7700, 2)} kg)
Peso prom. 7 días: ${a7 != null ? nf(a7, 1) : '—'} kg (semana anterior: ${a7p != null ? nf(a7p, 1) : '—'})
Cintura: ${cin ? nf(cin.valor, 1) + ' cm (' + fmtShort(cin.fecha) + ')' : '—'} · Bio: ${bio ? nf(bio.grasa, 1) + ' % grasa (' + fmtShort(bio.fecha) + ')' : '—'}
Sesiones de fuerza: ${r.fuerza}`;
}

const A = {
  go: el => { st.view = el.dataset.v; if (st.view === 'reg') st.regMeal = null; render(); window.scrollTo(0, 0); },
  prev: () => { st.day = addDays(st.day, -1); render(); },
  next: () => { st.day = addDays(st.day, 1); render(); },
  hoy: () => { st.day = today(); render(); },
  agua: el => { const f = st.day; S.agua[f] = Math.max(0, (S.agua[f] || 0) + Number(el.dataset.v)); commit(); },
  addmeal: el => { st.view = 'reg'; st.regTab = 'manual'; st.regMeal = el.dataset.m; render(); window.scrollTo(0, 0); },
  delc: el => { const id = +el.dataset.id, x = S.comidas.find(c => c.id === id); if (x && confirm(`¿Borrar "${x.desc}"?`)) { S.comidas = S.comidas.filter(c => c.id !== id); commit(); } },
  fav: el => {
    const x = S.comidas.find(c => c.id === +el.dataset.id); if (!x) return;
    const i = S.favoritos.findIndex(f => f.desc.toLowerCase() === x.desc.toLowerCase());
    if (i >= 0) { S.favoritos.splice(i, 1); toast('Quitado de favoritos'); }
    else { S.favoritos.push({ id: nid(), comida: x.comida, desc: x.desc, cant: x.cant, kcal: x.kcal, p: x.p, c: x.c, g: x.g }); toast('Guardado en favoritos'); }
    commit();
  },
  regtab: el => { st.regTab = el.dataset.v; render(); },
  pegar: async () => { try { const t = await navigator.clipboard.readText(); document.getElementById('paste').value = t; onPaste(); } catch { toast('Mantené apretado el cuadro y elegí Pegar'); } },
  limpiar: () => { st.pasteText = ''; st.preview = []; render(); },
  addpv: () => {
    const ok = st.preview.filter(x => !x.err); if (!ok.length) return;
    ok.forEach(x => S.comidas.push({ id: nid(), ...x }));
    st.day = ok[0].fecha; st.preview = []; st.pasteText = ''; st.view = 'hoy';
    commit(); toast(`${ok.length} registro${ok.length === 1 ? '' : 's'} agregado${ok.length === 1 ? '' : 's'}`);
  },
  usefav: el => { const f = S.favoritos.find(x => x.id === +el.dataset.id); if (!f) return; const { id, ...rest } = f; S.comidas.push({ id: nid(), ...rest, fecha: st.day }); commit(); toast(`Agregado a ${f.comida}`); },
  delfav: el => { S.favoritos = S.favoritos.filter(x => x.id !== +el.dataset.id); commit(); },
  manual: () => {
    const d = val('md').trim(), k = num(val('mk'));
    if (!d || isNaN(k) || !k) { toast('Completá descripción y kcal'); return; }
    const p = num(val('mp')), c = num(val('mcar')), g = num(val('mg'));
    S.comidas.push({ id: nid(), fecha: st.day, comida: val('mm'), desc: d, cant: val('mc').trim() || '1 porción', kcal: k, p: p || 0, c: c || 0, g: g || 0 });
    st.view = 'hoy'; commit(); toast('Agregado');
  },
  peso: () => { const v = num(val('peso')); if (!v || isNaN(v) || v < 30 || v > 250) { toast('Peso inválido'); return; } addCuerpo('peso', { valor: r1(v) }); commit(); toast('Peso guardado'); },
  cintura: () => { const v = num(val('cin')); if (!v || isNaN(v) || v < 40 || v > 200) { toast('Medida inválida'); return; } addCuerpo('cintura', { valor: r1(v) }); commit(); toast('Cintura guardada'); },
  bio: () => { const g = num(val('bg')), m = num(val('bm')); if (!g || isNaN(g) || g < 3 || g > 60) { toast('% de grasa inválido'); return; } addCuerpo('bio', { grasa: r1(g), musculo: isNaN(m) ? 0 : r1(m) }); commit(); toast('Medición guardada'); },
  acttipo: el => { st.actTipo = el.dataset.v; render(); },
  act: () => { const m = Math.round(num(val('amin'))), ps = Math.round(num(val('apas'))); if (!m || isNaN(m)) { toast('Ingresá los minutos'); return; } S.actividad.push({ id: nid(), fecha: st.day, tipo: st.actTipo, min: m, pasos: isNaN(ps) ? 0 : ps }); commit(); toast('Actividad agregada'); },
  delact: el => { S.actividad = S.actividad.filter(x => x.id !== +el.dataset.id); commit(); },
  range: el => { st.range = +el.dataset.v; render(); },
  copiar: async () => { toast(await copiarTexto(textoResumen()) ? 'Resumen copiado: pegalo en el chat' : 'No se pudo copiar'); },
  cfg: () => {
    const c = S.config, g = (id, k) => { const v = num(val(id)); if (!isNaN(v) && v > 0) c[k] = v; };
    g('ck', 'kcal'); g('cget', 'get'); g('cp', 'prot'); g('cc', 'carb'); g('cg', 'grasa'); g('ca', 'agua'); g('cmg', 'metaGrasa');
    if (val('cmf')) c.metaFecha = val('cmf');
    commit(); toast('Metas guardadas');
  },
  export: exportar
};
function onPaste() { const t = document.getElementById('paste'); st.pasteText = t.value; st.preview = t.value.trim() ? parseLines(t.value) : []; document.getElementById('pv').innerHTML = pvHtml(); }

document.addEventListener('click', e => { const el = e.target.closest('[data-a]'); if (el && A[el.dataset.a]) A[el.dataset.a](el); });
document.addEventListener('input', e => { if (e.target.id === 'paste') onPaste(); });
document.addEventListener('change', e => {
  if (e.target.id !== 'imp' || !e.target.files[0]) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const j = JSON.parse(r.result);
      if (j.app !== 'nutricion' || !j.data || !Array.isArray(j.data.comidas)) throw new Error('formato');
      if (!confirm(`¿Reemplazar tus datos actuales con el respaldo del ${String(j.fecha).slice(0, 10)}?`)) return;
      S = { ...S, ...j.data, config: { ...DEF_CFG, ...(j.data.config || {}) } };
      commit(); toast('Respaldo importado');
    } catch { toast('Ese archivo no es un respaldo de Nutrición'); }
  };
  r.readAsText(e.target.files[0]);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.view === 'hoy' && st.lastOpen !== today()) { st.day = today(); st.lastOpen = today(); render(); } });

(async function init() {
  try { const d = await load(); if (d) S = { ...S, ...d, config: { ...DEF_CFG, ...(d.config || {}) } }; } catch (e) { console.error(e); }
  st.lastOpen = today();
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
