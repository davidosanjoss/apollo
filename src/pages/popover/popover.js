// Menu por cima da página (desenho e clique; quem decide é a UI).
const list = document.getElementById('list');
const title = document.getElementById('title');
const SVG = 'http://www.w3.org/2000/svg';

const CHECK = 'M5 12.5l4.5 4.5L19 7.5';

function icon(it) {
  const span = document.createElement('span');
  span.className = 'icon';
  // Item marcado (caixa de seleção / opção) sem ícone próprio: o ✓ no lugar do ícone.
  if (it.checked && !it.icon) it = { ...it, icon: { kind: 'svg', d: CHECK } };
  if (it.icon?.kind === 'svg') {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', it.icon.d);
    svg.append(p);
    span.append(svg);
  } else if (it.icon?.kind === 'img') {
    const img = document.createElement('img');
    img.src = it.icon.src;
    img.alt = '';
    img.onerror = () => { img.remove(); span.textContent = (it.label.trim()[0] ?? '?').toUpperCase(); };
    span.append(img);
  } else if (it.icon?.kind === 'mark') {
    span.textContent = it.icon.text;
    span.style.background = it.icon.color;
    span.style.color = '#fff';
  }
  return span;
}

window.popover.onItems(({ title: t, items, dense }) => {
  document.body.classList.toggle('dense', Boolean(dense));
  // Menu de contexto sem nenhum ícone/✓: sem a coluna vazia do ícone.
  document.body.classList.toggle('no-icons', Boolean(dense) && !items.some((it) => it.icon || typeof it.checked === 'boolean' || it.id === '__back'));
  title.hidden = !t;
  title.replaceChildren(document.createTextNode(t));
  if (items.some((it) => typeof it.toggle === 'boolean')) {
    const r = document.createElement('span');
    r.className = 'r';
    r.textContent = 'Fixar no menu';
    title.append(r);
  }
  list.replaceChildren(...items.map((it) => {
    const li = document.createElement('li');
    if (it.separator) {
      li.className = 'sep';
      li.setAttribute('role', 'separator');
      return li;
    }
    const open = document.createElement('button');
    open.className = 'open';
    open.setAttribute('role', typeof it.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem');
    if (typeof it.checked === 'boolean') open.setAttribute('aria-checked', String(it.checked));
    if (it.submenu) open.setAttribute('aria-haspopup', 'menu');
    open.disabled = Boolean(it.disabled);
    open.dataset.itemId = it.id;
    if (it.tooltip) open.title = it.tooltip;
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = it.label;
    open.append(icon(it), label);
    if (it.hint) {
      const h = document.createElement('span');
      h.className = 'hint';
      h.textContent = it.hint;
      open.append(h);
    }
    if (it.submenu) {
      const c = document.createElement('span');
      c.className = 'chevron';
      c.textContent = '›';
      open.append(c);
    }
    open.addEventListener('click', (e) => window.popover.pick(it.id, 'open', e.ctrlKey || e.metaKey));
    open.addEventListener('auxclick', (e) => { if (e.button === 1) window.popover.pick(it.id, 'open', true); });
    li.append(open);
    if (typeof it.toggle === 'boolean') {
      const sw = document.createElement('button');
      sw.className = 'switch';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(it.toggle));
      sw.setAttribute('aria-label', `Fixar ${it.label} no menu lateral`);
      sw.dataset.itemId = it.id;
      sw.addEventListener('click', () => window.popover.pick(it.id, 'toggle', false));
      li.append(sw);
    }
    return li;
  }));
  list.scrollTop = 0;
  list.querySelector('.open:not(:disabled)')?.focus({ preventScroll: true });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); window.popover.close(); return; }
  // Submenu: → entra, ← volta (como no menu nativo).
  if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup') === 'menu') { e.preventDefault(); document.activeElement.click(); return; }
  if (e.key === 'ArrowLeft') { const back = list.querySelector('[data-item-id="__back"]'); if (back) { e.preventDefault(); back.click(); } return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const opts = [...list.querySelectorAll('.open:not(:disabled)')];
  const i = opts.indexOf(document.activeElement);
  const next = opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length];
  next?.focus();
});
