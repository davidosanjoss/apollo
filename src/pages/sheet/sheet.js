// Folha por cima da página (chave do Bitwarden, monitor de memória): desenha o modelo que o processo
// principal manda e devolve a key do que foi clicado. Textos vindos do cofre ou das abas entram
// sempre como texto (nunca HTML).
'use strict';

const box = document.getElementById('box');
const ICON = {
  shield: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  x: 'M6 6l12 12M18 6 6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
let model = null;
let query = '';
const expanded = new Set();

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v; // pelo CSSOM: o atributo style é barrado pela CSP
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c) e.append(c);
  return e;
}
function svg(name, size = 14) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICON[name]);
  s.append(p);
  return s;
}
const pick = (key) => window.sheet.pick(key);
const fold = (t) => (t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function actionButton(a, cls) {
  const b = h('button', { type: 'button', class: `${cls}${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}`, text: a.label,
    disabled: a.enabled === false, 'data-key': a.key });
  b.addEventListener('click', (e) => { e.stopPropagation(); pick(a.key); });
  return b;
}

function rowNodes(r) {
  const row = h('div', { class: `row${r.mark ? ' tall' : ''}${r.open ? ' click' : ''}${r.dim ? ' dim' : ''}`, 'data-key': r.key });
  if (r.open) {
    row.tabIndex = 0;
    row.addEventListener('click', () => pick(r.open));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === row) pick(r.open); });
  }
  if (r.mark) row.append(h('span', { class: 'mark', text: r.mark.text, style: `background:${r.mark.color}` }));
  if (r.dot) row.append(h('span', { class: 'dot', style: `background:${r.dot}` }));
  row.append(h('span', { class: 'txt' }, h('span', { class: 'n', text: r.name }), r.sub ? h('span', { class: 's', text: r.sub }) : null));
  if (r.tag) row.append(h('span', { class: 'tag', text: r.tag }));
  if (r.value) row.append(h('span', { class: 'val', text: r.value }));
  if (r.button) row.append(actionButton(r.button, 'act'));
  if (r.toggle) {
    const t = r.toggle;
    const sw = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': r.name, 'data-key': t.key, disabled: !t.enabled });
    sw.checked = t.on;
    sw.addEventListener('change', () => pick(t.key));
    row.append(sw);
    if (t.enabled) {
      row.classList.add('click');
      row.addEventListener('click', (e) => { if (e.target !== sw) pick(t.key); });
    }
  }
  if (r.choice) {
    row.classList.add('tall');
    row.append(h('span', { class: 'seg', role: 'radiogroup', 'aria-label': r.name }, r.choice.map((c) => {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(c.on), class: `${c.on ? 'on' : ''}${c.tone ? ` ${c.tone}` : ''}`,
        text: c.label, 'data-key': c.key });
      b.addEventListener('click', (e) => { e.stopPropagation(); if (!c.on) pick(c.key); });
      return b;
    })));
  }
  const nodes = [row];
  if (r.more && r.more.length) {
    const open = expanded.has(r.key);
    const more = h('button', { type: 'button', class: 'more', title: 'Mais opções', 'aria-expanded': String(open) }, svg('more', 16));
    more.addEventListener('click', (e) => {
      e.stopPropagation();
      if (expanded.has(r.key)) expanded.delete(r.key); else expanded.add(r.key);
      render();
    });
    row.append(more);
    if (open) nodes.push(h('div', { class: 'extra' }, r.more.map((a) => actionButton(a, ''))));
  }
  return nodes;
}

function render() {
  box.replaceChildren();
  if (!model) { window.sheet.size(0); return; }
  const m = model;

  const head = h('header');
  if (m.badge) head.append(h('span', { class: 'badge' }, svg(m.badge, 16)));
  head.append(h('span', { class: `ttl${m.sub ? '' : ' big'}` }, h('strong', { text: m.title }), m.sub ? h('span', { text: m.sub }) : null));
  if (m.select) {
    const sel = h('select', { 'aria-label': m.select.label });
    for (const o of m.select.options) sel.append(h('option', { value: o.value, text: o.label, selected: o.value === m.select.value }));
    sel.addEventListener('change', () => pick(`select:${sel.value}`));
    head.append(h('label', { class: 'sel', title: m.select.title }, m.select.label, sel));
  }
  if (m.head) head.append(actionButton(m.head, 'soft'));
  if (m.close) {
    const x = h('button', { type: 'button', class: 'x', title: 'Fechar', 'data-key': m.close }, svg('x'));
    x.addEventListener('click', () => pick(m.close));
    head.append(x);
  }
  box.append(head);

  if (m.total) {
    const t = h('div', { class: 'total' },
      h('p', {}, h('strong', { class: m.total.over ? 'over' : '', text: m.total.big }), ' ', h('span', { class: 'rest', text: m.total.rest })));
    if (m.total.meter !== null) {
      t.append(h('div', { class: 'meter' }, h('span', { class: m.total.over ? 'over' : '', style: `width:${Math.round(m.total.meter * 100)}%` })));
    }
    box.append(t);
  }

  if (m.search) {
    const input = h('input', { type: 'search', 'aria-label': m.search, placeholder: m.search, spellcheck: 'false', autocomplete: 'off' });
    input.value = query;
    input.addEventListener('input', () => { query = input.value; renderList(); });
    box.append(h('label', { class: 'search' }, svg('search'), input));
  }

  list = h('div', { class: `list${m.total ? ' pad sep-top' : ''}` });
  box.append(list);
  renderList();

  if (m.footer) box.append(h('footer', {}, h('span', { text: m.footer[0] }), h('span', { text: m.footer[1] })));
  report();
}

let list = null;
function renderList() {
  if (!list || !model) return;
  const q = fold(query.trim());
  list.replaceChildren();
  let shown = 0;
  for (const sec of model.sections) {
    const rows = sec.rows.filter((r) => (q ? fold(`${r.name} ${r.sub || ''}`).includes(q) : !r.searchOnly));
    if (!rows.length) continue;
    if (sec.title) list.append(h('div', { class: 'sec', text: sec.title }));
    for (const r of rows) list.append(...rowNodes(r));
    shown += rows.length;
  }
  if (!shown) list.append(h('div', { class: 'empty', text: q ? 'Nada encontrado.' : model.empty || '' }));
  report();
}

/** Altura natural do conteúdo (o processo principal ajusta a view; acima do máximo, a lista rola). */
function report() {
  const prev = box.style.maxHeight;
  box.style.maxHeight = 'none';
  const height = box.getBoundingClientRect().height;
  box.style.maxHeight = prev;
  window.sheet.size(Math.ceil(height));
}
// Regressão: na primeira abertura a medida saía antes de a fonte carregar; com os números iguais o
// modelo não mudava, ninguém media de novo, e a folha de baixo (memória) ficava deslocada para cima
// até reabrir. Mede de novo quando a largura muda e quando uma fonte termina de carregar.
const remeasure = () => { if (model) report(); };
window.addEventListener('resize', remeasure);
document.fonts.addEventListener('loadingdone', remeasure);
document.fonts.ready.then(remeasure);

// Com o seletor aberto, a atualização espera (redesenhar fecharia a lista de opções).
let waiting = null;
document.addEventListener('focusout', () => { if (waiting) { const m = waiting; waiting = null; apply(m); } });
window.sheet.onModel((m) => {
  if (m && model && document.activeElement?.tagName === 'SELECT') { waiting = m; return; }
  apply(m);
});
function apply(m) {
  const fresh = !model || !m || model.title !== m.title;
  model = m;
  if (fresh) { query = ''; expanded.clear(); }
  render();
  if (fresh) box.querySelector('.search input')?.focus();
}
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.sheet.close(); });
