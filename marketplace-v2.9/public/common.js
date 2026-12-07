/* Campus Marketplace: shared helpers (API calls, navigation bar, small UI pieces). */
(function () {
  const API = '/api';
  class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
  const state = { me: null };

  const currentPath = () => location.pathname.split('/').pop() + location.search;
  function goLogin() { location.href = 'login.html?next=' + encodeURIComponent(currentPath()); }

  async function call(method, path, body) {
    const opt = { method, headers: {}, credentials: 'same-origin' };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(API + path, opt); }
    catch { throw new ApiError('Cannot reach the server. Check your connection and try again.', 0); }
    let data = null; try { data = await res.json(); } catch {}
    if (!res.ok) {
      if (res.status === 401 && !path.startsWith('/auth')) goLogin();       // session ended: ask to log in again
      throw new ApiError((data && (data.message || data.error)) || 'Something went wrong. Please try again.', res.status);
    }
    return data && typeof data === 'object' && 'data' in data ? data.data : data;
  }
  const api = {
    get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b),
    patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p),
  };

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
    return el;
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  const money = (n) => '฿' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const when = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const COND = { NEW: 'New', LIKE_NEW: 'Like new', GOOD: 'Good', FAIR: 'Fair' };
  const STATUS_CLASS = { AVAILABLE: 'ok', SOLD: 'bad', ARCHIVED: '', REMOVED: 'bad', PENDING: 'warn', COMPLETED: 'ok', CANCELLED: 'bad', RESOLVED: 'ok', DISMISSED: '', ACTIVE: 'ok', SUSPENDED: 'bad' };
  const badge = (text, cls) => h('span', { class: 'badge ' + (cls ?? STATUS_CLASS[text] ?? '') }, text);
  const stars = (avg, count) => avg == null ? h('span', { class: 'muted small' }, 'No reviews yet')
    : h('span', {}, h('span', { class: 'stars' }, '★'.repeat(Math.round(avg)) + '☆'.repeat(5 - Math.round(avg))), h('span', { class: 'muted small' }, ` ${avg} (${count})`));

  const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="100%" height="100%" fill="#e5e7eb"/><text x="50%" y="50%" text-anchor="middle" fill="#9ca3af" font-size="20" font-family="sans-serif">No photo</text></svg>');
  
  function photo(src, alt, cls) {
    const i = document.createElement('img'); 
    i.alt = alt || ''; 
    if (cls) i.className = cls;
    
    // Only a safe default here: width limit and block display. Height and object-fit come from styles.css
    // (an inline height/object-fit would override the stylesheet and break the card photo box).
    i.style.maxWidth = '100%';
    i.style.display = 'block';
    
    i.onerror = () => { i.onerror = null; i.src = PLACEHOLDER; };
    i.src = src || PLACEHOLDER; 
    return i;
  }

  function toast(msg, kind) {
    let box = document.getElementById('toasts');
    if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
    const t = h('div', { class: 'toast ' + (kind || '') }, msg); box.append(t);
    setTimeout(() => t.remove(), 3800);
  }
  async function act(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { toast(e.message || String(e), 'error'); }
    finally { if (btn) btn.disabled = false; }
  }

  async function refreshBag() {
    const pill = document.getElementById('bagCount'); if (!pill || !state.me) return;
    try { const b = await api.get('/bag'); pill.textContent = b.count; pill.classList.toggle('hidden', b.count === 0); } catch {}
  }
  const SVG_BAG = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 8h13l-1.1 12.5H6.6L5.5 8z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/></svg>';
  const SVG_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  const SVG_FILTER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8L4 5z"/></svg>';
  const svg = (markup, cls) => { const s = document.createElement('span'); s.className = cls || 'ico'; s.innerHTML = markup; return s; };

  const filters = { q: '', category: '', min: '', max: '', sort: '', other: '' };
  const catNames = {};
  let ui = null, catsReady = Promise.resolve();
  const isIndex = () => /(^|\/)(index\.html)?$/.test(location.pathname);
  const activeCount = () => ['category', 'min', 'max', 'sort'].filter((k) => filters[k]).length;
  function applyFilters() {
    if (ui) ui.sync();
    if (isIndex()) window.dispatchEvent(new CustomEvent('cm:search'));
    else { const p = new URLSearchParams(); for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v); location.href = 'index.html' + (p.toString() ? '?' + p : ''); }
  }
  function setFilters(partial) { Object.assign(filters, partial); if (ui) ui.fill(); applyFilters(); }

  function buildNav(active) {
    const nav = document.getElementById('nav'); if (!nav) return;
    const me = state.me, onIndex = isIndex();
    if (onIndex) { const p = new URLSearchParams(location.search); for (const k of Object.keys(filters)) filters[k] = p.get(k) || ''; }

    const input = h('input', { id: 'navSearch', type: 'search', placeholder: 'Search items…', 'aria-label': 'Search items', maxlength: 100, autocomplete: 'off', value: filters.q });
    let t;
    if (onIndex) input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { filters.q = input.value.trim(); applyFilters(); }, 350); });
    const search = h('form', { class: 'nav-search', role: 'search', onsubmit: (e) => { e.preventDefault(); clearTimeout(t); filters.q = input.value.trim(); applyFilters(); } }, svg(SVG_SEARCH, 'ico'), input);

    const fCategory = h('select', { id: 'fCategory' }, h('option', { value: '' }, 'All categories'));
    const fOther = h('input', { id: 'fOther', type: 'text', maxlength: 50, placeholder: 'e.g. Sports, Music', autocomplete: 'off' });
    const fOtherWrap = h('label', { id: 'fOtherWrap', class: 'hidden' }, 'Type the category', fOther);
    const isOther = (id) => catNames[id] === 'Other';
    const showOther = () => { const on = isOther(fCategory.value); fOtherWrap.classList.toggle('hidden', !on); if (!on) fOther.value = ''; };
    fCategory.addEventListener('change', showOther);
    const fMin = h('input', { id: 'fMin', type: 'number', min: 0, step: 1, placeholder: 'Min', inputmode: 'numeric' });
    const fMax = h('input', { id: 'fMax', type: 'number', min: 0, step: 1, placeholder: 'Max', inputmode: 'numeric' });
    const fSort = h('select', { id: 'fSort' }, h('option', { value: '' }, 'Newest first'), h('option', { value: 'price_asc' }, 'Price: low to high'), h('option', { value: 'price_desc' }, 'Price: high to low'));
    const fErr = h('div', { class: 'msg err hidden', id: 'fErr' });
    const dot = h('span', { id: 'filterDot', class: 'dot hidden' }, '0');
    const fBtn = h('button', { id: 'filterBtn', class: 'icon-link', type: 'button', title: 'Filters', 'aria-label': 'Filters', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, svg(SVG_FILTER), dot);
    const setFilterOpen = (open) => { panel.classList.toggle('hidden', !open); fBtn.setAttribute('aria-expanded', String(open)); };
    const panel = h('form', { id: 'filterForm', class: 'filter-panel hidden', novalidate: true, onsubmit: (e) => {
        e.preventDefault();
        const min = fMin.value.trim(), max = fMax.value.trim();
        const bad = (m) => { fErr.textContent = m; fErr.classList.remove('hidden'); };
        if ((min && Number(min) < 0) || (max && Number(max) < 0)) return bad('Prices cannot be negative.');
        if (min && max && Number(min) > Number(max)) return bad('Min price cannot be higher than max price.');
        fErr.classList.add('hidden');
        Object.assign(filters, { category: fCategory.value, min, max, sort: fSort.value, other: isOther(fCategory.value) ? fOther.value.trim() : '' });
        setFilterOpen(false); applyFilters();
      } },
      h('b', {}, 'Filters'),
      h('label', {}, 'Category', fCategory), fOtherWrap,
      h('div', { class: 'pricerow' }, h('label', {}, 'Min ฿', fMin), h('label', {}, 'Max ฿', fMax)),
      h('label', {}, 'Sort by', fSort), fErr,
      h('div', { class: 'row', style: 'justify-content:flex-end' },
        h('button', { id: 'fClear', class: 'btn sm', type: 'button', onclick: () => { Object.assign(filters, { category: '', min: '', max: '', sort: '', other: '' }); ui.fill(); fErr.classList.add('hidden'); setFilterOpen(false); applyFilters(); } }, 'Clear'),
        h('button', { class: 'btn sm primary', type: 'submit' }, 'Apply')));
    const filterWrap = h('div', { class: 'filter-wrap' }, fBtn, panel);
    fBtn.addEventListener('click', () => setFilterOpen(panel.classList.contains('hidden')));
    document.addEventListener('click', (e) => { if (!filterWrap.contains(e.target)) setFilterOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setFilterOpen(false); });
    ui = {
      fill() { fCategory.value = filters.category; fMin.value = filters.min; fMax.value = filters.max; fSort.value = filters.sort; input.value = filters.q; fOther.value = filters.other; fOtherWrap.classList.toggle('hidden', !isOther(filters.category)); },
      sync() { const n = activeCount(); dot.textContent = n; dot.classList.toggle('hidden', n === 0); },
    };
    catsReady = api.get('/categories').then((list) => { list.forEach((c) => { catNames[c.category_id] = c.category_name; fCategory.append(h('option', { value: c.category_id }, c.category_name)); }); ui.fill(); }).catch(() => {});
    ui.fill(); ui.sync();

    const bag = h('a', { class: 'icon-link', href: me ? 'bag.html' : 'login.html?next=bag.html', title: 'Shopping bag', 'aria-label': 'Shopping bag' },
      svg(SVG_BAG), me && h('span', { id: 'bagCount', class: 'dot hidden' }, '0'));

    let right;
    if (!me) {
      right = [bag, h('a', { class: 'btn sm', href: 'login.html?next=' + encodeURIComponent(currentPath()) }, 'Log in'), h('a', { class: 'btn sm primary', href: 'login.html?mode=signup' }, 'Sign up')];
    } else {
      const btn = h('button', { class: 'avatar', id: 'avatarBtn', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: me.name }, (me.name || '?').trim().charAt(0).toUpperCase());
      const item = (href, text) => h('a', { class: 'menu-item', href }, text);
      const menu = h('div', { class: 'menu hidden', id: 'profileMenu' },
        h('div', { class: 'menu-head' }, h('b', {}, me.name), h('div', { class: 'muted small' }, ({ ADMIN: 'Administrator', DEVELOPER: 'Developer' })[me.role] || 'Student')),
        item('profile.html', 'My profile'), item('orders.html', 'My orders'), item('orders.html#saved', 'Saved items'),
        h('div', { class: 'menu-sep' }), h('div', { class: 'menu-label' }, 'Sell'),
        item('seller.html', 'Seller dashboard'), item('create.html', 'Post an item'), item('earnings.html', 'Payouts'),
        me.role === 'ADMIN' ? [h('div', { class: 'menu-sep' }), item('admin.html', 'Admin')] : null,
        me.role === 'DEVELOPER' ? [h('div', { class: 'menu-sep' }), item('dev.html', 'Developer console')] : null,
        h('div', { class: 'menu-sep' }),
        h('button', { class: 'menu-item', type: 'button', onclick: async () => { try { await api.post('/auth/logout'); } catch {} location.href = 'index.html'; } }, 'Log out'));
      const menuWrap = h('div', { class: 'menu-wrap' }, btn, menu);
      const setOpen = (open) => { menu.classList.toggle('hidden', !open); btn.setAttribute('aria-expanded', String(open)); };
      btn.addEventListener('click', () => setOpen(menu.classList.contains('hidden')));
      document.addEventListener('click', (e) => { if (!menuWrap.contains(e.target)) setOpen(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
      right = [bag, menuWrap];
    }
    clear(nav).append(h('div', { class: 'nav-in' },
      h('a', { class: 'brand', href: 'index.html' }, 'Campus Marketplace'), h('div', { class: 'nav-group' }, search, filterWrap), h('span', { class: 'spacer' }),
      h('a', { class: 'nl' + (active === 'index.html' ? ' on' : ''), href: 'index.html' }, 'Browse'), right));
  }
  async function boot(opts) {
    const { active, need } = opts || {};
    try { state.me = (await api.get('/auth/me')).user; } catch { state.me = null; }
    if (need === 'login' && !state.me) { goLogin(); return new Promise(() => {}); }
    if (need === 'developer' && (!state.me || state.me.role !== 'DEVELOPER')) { location.href = state.me ? 'index.html' : 'login.html?next=dev.html'; return new Promise(() => {}); }
    if (need === 'admin' && (!state.me || state.me.role !== 'ADMIN')) { location.href = state.me ? 'index.html' : 'login.html?next=admin.html'; return new Promise(() => {}); }
    buildNav(active); refreshBag();
    return state.me;
  }

  async function addToBag(id, btn) {
    if (!state.me) return goLogin();
    return act(btn, async () => { await api.put('/bag/' + id); toast('Added to your bag', 'good'); refreshBag(); return true; });
  }
  async function toggleSave(id, on) {
    if (!state.me) return goLogin();
    return act(null, async () => { await (on ? api.put('/saved/' + id) : api.del('/saved/' + id)); toast(on ? 'Saved' : 'Removed from saved', 'good'); return true; });
  }

  function productCard(p, ctx) {
    const me = state.me, own = me && me.user_id === p.seller_id, saved = ctx && ctx.saved;
    const href = 'item.html?id=' + p.product_id;
    let isSaved = !!(saved && saved.has(p.product_id));
    const heart = !own && h('button', { class: 'icon-btn' + (isSaved ? ' on' : ''), title: 'Save for later', 'aria-label': 'Save for later',
      onclick: async (e) => { e.preventDefault(); const want = !isSaved; if (await toggleSave(p.product_id, want)) { isSaved = want; heart.classList.toggle('on', want); heart.textContent = want ? '♥' : '♡'; if (saved) want ? saved.add(p.product_id) : saved.delete(p.product_id); if (ctx && ctx.onSave) ctx.onSave(p, want); } } }, isSaved ? '♥' : '♡');
    const bagBtn = own ? h('span', { class: 'muted small' }, 'Your listing')
      : p.status !== 'AVAILABLE' ? badge(p.status)
      : h('button', { class: 'btn primary sm', onclick: (e) => addToBag(p.product_id, e.currentTarget) }, 'Add to bag');
    return h('div', { class: 'card' },
      h('a', { class: 'ph', href }, photo(p.cover_image, p.product_name), heart),
      h('div', { class: 'body' },
        h('a', { class: 'title', href }, p.product_name),
        h('div', { class: 'row' }, h('span', { class: 'price' }, money(p.price)), badge(COND[p.condition_status] || p.condition_status, '')),
        h('div', { class: 'muted small' }, 'by ' + p.seller_name),
        p.review_count !== undefined ? h('div', {}, stars(p.avg_rating, p.review_count)) : null,
        h('div', { class: 'actions' }, h('a', { class: 'btn sm', href }, 'View'), bagBtn)));
  }

  window.CM = { api, ApiError, h, clear, boot, filters, setFilters, categoryName: (id) => catNames[id], get catsReady() { return catsReady; }, money, when, COND, badge, stars, photo, toast, act, addToBag, toggleSave, refreshBag, productCard, goLogin, state };
})();