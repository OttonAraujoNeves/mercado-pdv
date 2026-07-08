/* ============================================================
   Mercado PDV — Lógica principal
   Varejo & Atacado • Balança • Leitor de código • Pagamentos
   ============================================================ */
'use strict';

/* ==================== UTILITÁRIOS ==================== */
const $  = id => document.getElementById(id);
const $$ = sel => Array.from(document.querySelectorAll(sel));

const fmt   = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtKg = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' kg';
const fmtPlain = v => v.toFixed(2).replace('.', ',');
const pad = (n, l) => String(n).padStart(l, '0');
const round2 = n => Math.round(n * 100) / 100;
const round3 = n => Math.round(n * 1000) / 1000;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function parseDec(s) {
  s = String(s ?? '').trim();
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

/* ==================== SONS (WebAudio) ==================== */
let _actx = null;
function tone(freq, dur, delay = 0, gain = .06, type = 'square') {
  if (!db.settings.sound) return;
  try {
    _actx = _actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = _actx.createOscillator(), g = _actx.createGain();
    o.type = type; o.frequency.value = freq;
    o.connect(g); g.connect(_actx.destination);
    const t = _actx.currentTime + delay;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.start(t); o.stop(t + dur);
  } catch (e) { /* áudio indisponível */ }
}
const beepOk  = () => tone(1400, .07);
const beepErr = () => { tone(220, .16); tone(170, .18, .17); };
const beepPay = () => { tone(880, .09); tone(1318, .14, .1); };

/* ==================== TOASTS ==================== */
function toast(msg, type = 'ok', ms = 2600, channel = null) {
  const box = $('toasts');
  let el = channel ? box.querySelector(`[data-ch="${channel}"]`) : null;
  if (el) {
    el.innerHTML = msg;
    clearTimeout(el._t);
  } else {
    el = document.createElement('div');
    el.className = `toast ${type}`;
    if (channel) el.dataset.ch = channel;
    el.innerHTML = msg;
    box.appendChild(el);
  }
  el.className = `toast ${type}`;
  el._t = setTimeout(() => {
    el.classList.add('fade');
    setTimeout(() => el.remove(), 320);
  }, ms);
}

/* ==================== BANCO DE DADOS (localStorage) ==================== */
const DB_KEY = 'mercadoPDV.v1';
let db;

function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      db = JSON.parse(raw);
      db.settings = Object.assign({}, DEFAULT_SETTINGS, db.settings);
      return;
    }
  } catch (e) { /* dados corrompidos: recria */ }
  db = { products: seedProducts(), sales: [], seq: 1, settings: { ...DEFAULT_SETTINGS } };
  save();
}
function save() { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
const byId = id => db.products.find(p => p.id === id);

/* ==================== ESTADO ==================== */
const state = {
  view: 'caixa',
  cat: '',
  query: '',
  modoAtacado: false,
  cart: [],            // { key, pid, qty }  (qty em un ou kg)
  flashKey: null,
  scale: null,         // { p, editKey, weight, stable, timer }
  pay: null,           // { total, payments:[{label, amount, troco}], stage, amount, ctype, parcelas, approving }
  lastSale: null,
  openStack: [],       // modais abertos
};

/* ==================== PIX (payload EMV "copia e cola") ==================== */
function crc16(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function pixPayload({ key, name, city, amount, txid }) {
  const az = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .,-]/g, ' ').replace(/\s+/g, ' ').trim();
  const f = (id, v) => id + pad(v.length, 2) + v;
  name = (az(name).toUpperCase().slice(0, 25)) || 'LOJA DEMO';
  city = (az(city).toUpperCase().slice(0, 15)) || 'SAO PAULO';
  txid = String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const mai = f('00', 'br.gov.bcb.pix') + f('01', key);
  let p = f('00', '01') + f('26', mai) + f('52', '0000') + f('53', '986');
  if (amount > 0) p += f('54', amount.toFixed(2));
  p += f('58', 'BR') + f('59', name) + f('60', city) + f('62', f('05', txid)) + '6304';
  return p + crc16(p);
}

/* ==================== PREÇOS (varejo x atacado) ==================== */
function linePrice(line) {
  const p = byId(line.pid);
  const atacado = state.modoAtacado || line.qty >= p.minAta;
  const unit = atacado ? p.priceAta : p.price;
  return { unit, atacado, total: round2(unit * line.qty) };
}
const cartTotal = () => round2(state.cart.reduce((s, l) => s + linePrice(l).total, 0));
const cartQtyOf = pid => state.cart.filter(l => l.pid === pid).reduce((s, l) => s + l.qty, 0);
const cartSavings = () => round2(state.cart.reduce((s, l) => {
  const pr = linePrice(l);
  const p = byId(l.pid);
  return s + (pr.atacado ? (p.price - p.priceAta) * l.qty : 0);
}, 0));

/* ==================== LEITURA DE CÓDIGOS ==================== */
function handleCode(code) {
  code = String(code).trim();
  // Etiqueta de balança: 2 + código(6) + gramas(5) + DV
  if (/^2\d{12}$/.test(code)) {
    const sku = parseInt(code.slice(1, 7), 10);
    const grams = parseInt(code.slice(7, 12), 10);
    const p = db.products.find(x => x.code === sku && x.unit === 'kg');
    if (p && grams > 0) {
      addToCart(p, round3(grams / 1000), true);
      return p;
    }
  }
  const p = db.products.find(x => x.barcode === code) ||
            db.products.find(x => String(x.code) === code);
  if (!p) {
    beepErr();
    toast(`❌ Código não encontrado: <code>${esc(code)}</code>`, 'err');
    return null;
  }
  pick(p);
  return p;
}

function pick(p) {
  if (p.stock <= 0) { beepErr(); toast(`❌ ${esc(p.name)} sem estoque`, 'err'); return; }
  if (p.unit === 'kg') openScale(p);
  else addToCart(p, 1);
}

/* ==================== CARRINHO ==================== */
function addToCart(p, qty, weighed = false) {
  if (p.unit === 'un') {
    const line = state.cart.find(l => l.pid === p.id);
    const cur = line ? line.qty : 0;
    if (cur + qty > p.stock) {
      qty = p.stock - cur;
      if (qty <= 0) { beepErr(); toast(`⚠️ Estoque insuficiente de ${esc(p.name)} (${p.stock} un)`, 'warn'); return; }
      toast(`⚠️ Estoque limitado: adicionadas ${qty} un`, 'warn');
    }
    if (line) { line.qty += qty; state.flashKey = line.key; }
    else {
      const key = Date.now() + Math.random();
      state.cart.push({ key, pid: p.id, qty });
      state.flashKey = key;
    }
    toast(`➕ ${esc(p.name)}`, 'ok', 1600, 'add');
  } else {
    if (cartQtyOf(p.id) + qty > p.stock) {
      beepErr();
      toast(`⚠️ Estoque insuficiente de ${esc(p.name)} (${fmtKg(p.stock)})`, 'warn');
      return;
    }
    const key = Date.now() + Math.random();
    state.cart.push({ key, pid: p.id, qty: round3(qty) });
    state.flashKey = key;
    toast(`⚖️ ${esc(p.name)} — ${fmtKg(qty)}${weighed ? ' (etiqueta)' : ''}`, 'ok', 1600, 'add');
  }
  beepOk();
  renderCart();
}

function renderCart() {
  const list = $('cartList');
  $('saleNumber').textContent = '#' + pad(db.seq, 6);

  if (!state.cart.length) {
    list.innerHTML = `<div class="cart-empty"><i>🛒</i><b>Carrinho vazio</b>
      <small class="muted">Bipe um código ou clique num produto</small></div>`;
  } else {
    list.innerHTML = state.cart.map(l => {
      const p = byId(l.pid);
      const pr = linePrice(l);
      const qtyCtl = p.unit === 'un'
        ? `<div class="stepper">
             <button data-act="dec" data-key="${l.key}" title="Diminuir">−</button>
             <b>${l.qty}</b>
             <button data-act="inc" data-key="${l.key}" title="Aumentar">+</button>
           </div>`
        : `<div class="cline-weight">
             <button class="icon-btn" data-act="weigh" data-key="${l.key}" title="Repesar">✏️</button>
           </div>`;
      return `<div class="cline${l.key === state.flashKey ? ' flash' : ''}">
        <div class="cline-top">
          <span class="cline-name">${esc(p.name)}</span>
          <span class="cline-total">${fmt(pr.total)}</span>
          <button class="icon-btn rm" data-act="rm" data-key="${l.key}" title="Remover">✕</button>
        </div>
        <div class="cline-bottom">
          <span class="cline-unit">${p.unit === 'un' ? l.qty + ' un' : fmtKg(l.qty)} × ${fmt(pr.unit)}</span>
          ${pr.atacado ? '<span class="badge-ata">ATACADO</span>' : ''}
          ${qtyCtl}
        </div>
      </div>`;
    }).join('');
  }
  state.flashKey = null;

  $('cartCount').textContent = `${state.cart.length} ${state.cart.length === 1 ? 'item' : 'itens'}`;
  $('totalValue').textContent = fmt(cartTotal());
  const sav = cartSavings();
  $('economyRow').hidden = !(sav > 0);
  $('economyValue').textContent = fmt(sav);
  $('btnPay').disabled = !state.cart.length;
  // rola para o último item
  list.scrollTop = list.scrollHeight;
}

/* ==================== CATÁLOGO ==================== */
function stockClass(p) {
  const low = p.unit === 'kg' ? 15 : 30;
  if (p.stock <= 0) return 'low';
  if (p.stock < low) return 'low';
  if (p.stock < low * 3) return 'mid';
  return 'ok';
}
const stockLabel = p => p.unit === 'kg' ? `${round3(p.stock)} kg` : `${p.stock} un`;

function renderChips() {
  $('chipRow').innerHTML =
    `<button class="chip-btn${state.cat === '' ? ' active' : ''}" data-cat="">⭐ Tudo</button>` +
    CATEGORIES.map(c =>
      `<button class="chip-btn${state.cat === c.id ? ' active' : ''}" data-cat="${c.id}">${c.emoji} ${c.label}</button>`
    ).join('');
}

function filteredProducts() {
  const q = norm(state.query);
  return db.products.filter(p =>
    (!state.cat || p.cat === state.cat) &&
    (!q || norm(p.name).includes(q) || String(p.code).includes(q) || (p.barcode || '').includes(q))
  );
}

function renderGrid() {
  const items = filteredProducts();
  $('productGrid').innerHTML = items.length ? items.map(p => {
    const main = state.modoAtacado ? p.priceAta : p.price;
    const sub = state.modoAtacado
      ? `<span class="tile-sub retail">Varejo: ${fmt(p.price)}</span>`
      : `<span class="tile-sub">Atacado: ${fmt(p.priceAta)} • ${p.minAta}+ ${p.unit}</span>`;
    return `<button class="tile${p.stock <= 0 ? ' out' : ''}" data-id="${p.id}">
      ${p.unit === 'kg' ? '<span class="tile-kg">⚖️ kg</span>' : ''}
      <span class="tile-stock ${stockClass(p)}">${stockLabel(p)}</span>
      <span class="tile-name">${esc(p.name)}</span>
      <span class="tile-price">${fmt(main)}${p.unit === 'kg' ? '<small style="font-size:11px;color:var(--tx-3)">/kg</small>' : ''}</span>
      ${sub}
    </button>`;
  }).join('') : `<div class="grid-empty">Nenhum produto encontrado 🤔</div>`;
}

/* ==================== BALANÇA ==================== */
function openScale(p, editKey = null) {
  const line = editKey != null ? state.cart.find(l => l.key === editKey) : null;
  state.scale = { p, editKey, weight: 0, stable: false, timer: null };
  $('scaleProdName').textContent = p.name;
  $('scalePriceKg').textContent = `${fmt(state.modoAtacado ? p.priceAta : p.price)} / kg — atacado ${fmt(p.priceAta)} a partir de ${p.minAta} kg`;
  $('scaleManual').value = '';
  $('btnScaleConfirm').innerHTML = line ? '✔ Atualizar peso &nbsp;<kbd>Enter</kbd>' : '✔ Adicionar &nbsp;<kbd>Enter</kbd>';
  openModal('modalScale');
  simulateWeigh(line ? line.qty : randomWeight());
}

const randomWeight = () => Math.max(.105, Math.round((Math.random() * 2.3 + .1) * 200) / 200);

function simulateWeigh(target) {
  const s = state.scale;
  clearInterval(s.timer);
  s.stable = false;
  const t0 = Date.now();
  const tag = $('scaleStable');
  tag.textContent = 'PESANDO…';
  tag.classList.remove('ok');
  s.timer = setInterval(() => {
    const t = (Date.now() - t0) / 900;
    if (t >= 1) {
      clearInterval(s.timer);
      s.weight = target;
      s.stable = true;
      tag.textContent = 'ESTÁVEL';
      tag.classList.add('ok');
      tone(1000, .05);
    } else {
      s.weight = Math.max(0, target + (Math.random() - .5) * .18 * (1 - t));
    }
    updateScaleUI();
  }, 70);
  updateScaleUI();
}

function activeScaleWeight() {
  const man = parseDec($('scaleManual').value);
  return man > 0 ? round3(man) : round3(state.scale.weight);
}

function updateScaleUI() {
  const s = state.scale;
  if (!s) return;
  const w = activeScaleWeight();
  $('scaleDisplay').textContent = w.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const atac = state.modoAtacado || w >= s.p.minAta;
  const unit = atac ? s.p.priceAta : s.p.price;
  $('scaleTotal').innerHTML = `${fmt(round2(unit * w))}${atac ? ' <span class="badge-ata">ATACADO</span>' : ''}`;
}

function confirmScale() {
  const s = state.scale;
  if (!s) return;
  const w = activeScaleWeight();
  if (!(w > 0)) { beepErr(); toast('⚠️ Peso inválido', 'warn'); return; }
  if (s.editKey != null) {
    const line = state.cart.find(l => l.key === s.editKey);
    if (line) {
      const others = cartQtyOf(s.p.id) - line.qty;
      if (others + w > s.p.stock) { beepErr(); toast(`⚠️ Estoque insuficiente (${fmtKg(s.p.stock)})`, 'warn'); return; }
      line.qty = w;
      state.flashKey = line.key;
      beepOk();
      renderCart();
    }
    closeModal('modalScale');
  } else {
    closeModal('modalScale');
    addToCart(s.p, w);
  }
}

/* ==================== PAGAMENTO ==================== */
let payTimers = [];
const addPayTimer = id => { payTimers.push(id); return id; };
function clearPayTimers() { payTimers.forEach(clearTimeout); payTimers = []; }

const payRemaining = () => !state.pay ? 0 : round2(state.pay.total - state.pay.payments.reduce((s, p) => s + p.amount, 0));

function openPayment() {
  if (!state.cart.length) { beepErr(); toast('⚠️ Carrinho vazio', 'warn'); return; }
  state.pay = { total: cartTotal(), payments: [], stage: 'methods', amount: 0, ctype: 'debito', parcelas: 1, approving: false };
  openModal('modalPay');
  renderPaySummary();
  showStage('methods');
}

function renderPaySummary() {
  const P = state.pay;
  if (!P) return;
  const rem = payRemaining();
  $('payTotal').textContent = fmt(P.total);
  $('payRemaining').textContent = fmt(Math.max(0, rem));
  $('payRemaining').parentElement.classList.toggle('zero', rem <= 0.009);
  $('payList').innerHTML = P.payments.map((p, i) =>
    `<div class="pay-item"><span>✔ ${esc(p.label)}${p.troco > 0 ? ` <small class="muted">(troco ${fmt(p.troco)})</small>` : ''}</span>
     <b>${fmt(p.amount)}</b>
     <button class="icon-btn rm" data-rmpay="${i}" title="Remover pagamento">✕</button></div>`
  ).join('');
  $('payAmount').value = fmtPlain(Math.max(0, rem));
}

function showStage(name) {
  const P = state.pay;
  if (!P) return;
  clearPayTimers();
  P.stage = name;
  P.approving = false;
  $$('.pay-stage').forEach(el => { el.hidden = el.id !== 'stage-' + name; });
  if (name === 'methods') renderPaySummary();
}

function chosenAmount() {
  const rem = payRemaining();
  let a = round2(parseDec($('payAmount').value));
  if (!(a > 0) || a > rem) a = rem;
  return a;
}

function startMethod(method) {
  const P = state.pay;
  if (!P) return;
  if (method === 'dinheiro') {
    showStage('cash');
    $('cashReceived').value = '';
    updateCashPreview();
    $('cashReceived').focus();
    return;
  }
  P.amount = chosenAmount();
  if (method === 'cartao') {
    showStage('card');
    $('cardIdle').hidden = false;
    $('cardProcessing').hidden = true;
    $('cardDone').hidden = true;
    renderParcelas();
  } else if (method === 'pixqr') {
    showStage('pixqr');
    startPixQr();
  } else if (method === 'pixnfc') {
    showStage('pixnfc');
    startPixNfc();
  }
}

function completePayment(label, amount, troco = 0) {
  const P = state.pay;
  if (!P) return;
  clearPayTimers();
  P.payments.push({ label, amount: round2(amount), troco: round2(troco) });
  if (payRemaining() <= 0.009) finalizeSale();
  else {
    showStage('methods');
    toast(`✔ ${esc(label)}: ${fmt(amount)} — falta ${fmt(payRemaining())}`, 'info');
  }
}

/* ---------- dinheiro ---------- */
function updateCashPreview() {
  const rem = payRemaining();
  const rec = parseDec($('cashReceived').value);
  const el = $('cashPreview');
  if (!(rec > 0)) { el.textContent = `A pagar: ${fmt(rem)}`; el.className = 'cash-change'; return; }
  if (rec >= rem) {
    el.textContent = `Troco: ${fmt(round2(rec - rem))}`;
    el.className = 'cash-change ok';
  } else {
    el.textContent = `Recebe ${fmt(rec)} — faltarão ${fmt(round2(rem - rec))} (pagamento parcial)`;
    el.className = 'cash-change warn';
  }
}

function confirmCash() {
  const rec = round2(parseDec($('cashReceived').value));
  if (!(rec > 0)) { beepErr(); toast('⚠️ Informe o valor recebido', 'warn'); return; }
  const rem = payRemaining();
  const applied = Math.min(rec, rem);
  const troco = round2(Math.max(0, rec - rem));
  beepPay();
  completePayment('Dinheiro', applied, troco);
}

/* ---------- cartão ---------- */
function renderParcelas() {
  const P = state.pay;
  $('parcelasWrap').hidden = P.ctype !== 'credito';
  const sel = $('cardParcelas');
  sel.innerHTML = Array.from({ length: 6 }, (_, i) => {
    const n = i + 1;
    return `<option value="${n}">${n}x de ${fmt(round2(P.amount / n))} ${n === 1 ? 'à vista' : 'sem juros'}</option>`;
  }).join('');
  sel.value = String(Math.min(P.parcelas, 6));
  $('btnCardOk').textContent = `Cobrar ${fmt(P.amount)}`;
}

function chargeCard() {
  const P = state.pay;
  if (!P || P.approving) return;
  P.approving = true;
  P.parcelas = parseInt($('cardParcelas').value || '1', 10);
  $('cardIdle').hidden = true;
  $('cardProcessing').hidden = false;
  addPayTimer(setTimeout(() => {
    $('cardProcessing').hidden = true;
    $('cardDone').hidden = false;
    const auth = Math.random().toString(16).slice(2, 8).toUpperCase();
    const nsu = pad(Math.floor(Math.random() * 999999), 6);
    $('cardAuth').textContent = `AUT ${auth} • NSU ${nsu}`;
    beepPay();
    const label = P.ctype === 'credito'
      ? `Cartão de Crédito${P.parcelas > 1 ? ` ${P.parcelas}x` : ''}`
      : 'Cartão de Débito';
    addPayTimer(setTimeout(() => completePayment(label, P.amount), 1100));
  }, 2400));
}

/* ---------- PIX ---------- */
function startPixQr() {
  const P = state.pay;
  const txid = `MP${db.seq}${Date.now().toString().slice(-5)}`;
  const payload = pixPayload({
    key: db.settings.pixKey,
    name: db.settings.store,
    city: db.settings.city,
    amount: P.amount,
    txid,
  });
  P.pixPayload = payload;
  try {
    QRCode.drawCanvas($('pixCanvas'), payload, 6, 3);
  } catch (e) {
    toast('❌ Erro ao gerar QR: ' + e.message, 'err');
  }
  $('pixAmount').textContent = fmt(P.amount);
  $('pixKeyLabel').textContent = db.settings.pixKey;
  $('pixCopy').textContent = payload;
  const st = $('pixStatus');
  st.className = 'pix-status';
  st.innerHTML = '<span class="pulse-dot"></span> Aguardando pagamento…';
  $('btnPixPaid').disabled = false;
  // demo: pagamento chega sozinho após alguns segundos
  addPayTimer(setTimeout(() => approvePix('qr'), 7000));
}

function startPixNfc() {
  const P = state.pay;
  $('nfcAmount').textContent = fmt(P.amount);
  const st = $('nfcStatus');
  st.className = 'pix-status center';
  st.innerHTML = '<span class="pulse-dot"></span> Aguarde: aproxime o celular ou cartão…';
  document.querySelector('.nfc-area').classList.remove('done');
  addPayTimer(setTimeout(() => approvePix('nfc'), 4200));
}

function approvePix(kind) {
  const P = state.pay;
  if (!P || P.approving) return;
  if (kind === 'qr' && P.stage !== 'pixqr') return;
  if (kind === 'nfc' && P.stage !== 'pixnfc') return;
  P.approving = true;
  clearPayTimers();
  beepPay();
  if (kind === 'qr') {
    const st = $('pixStatus');
    st.className = 'pix-status paid';
    st.innerHTML = '✅ Pagamento recebido!';
    $('btnPixPaid').disabled = true;
    addPayTimer(setTimeout(() => completePayment('PIX (QR na tela)', P.amount), 1000));
  } else {
    const st = $('nfcStatus');
    st.className = 'pix-status paid center';
    st.innerHTML = '✅ Pagamento aprovado por aproximação!';
    document.querySelector('.nfc-area').classList.add('done');
    addPayTimer(setTimeout(() => completePayment('PIX (maquininha)', P.amount), 1000));
  }
}

/* ---------- fechamento ---------- */
function finalizeSale() {
  const P = state.pay;
  const sale = {
    id: db.seq,
    at: new Date().toISOString(),
    modo: state.modoAtacado ? 'atacado' : 'varejo',
    items: state.cart.map(l => {
      const p = byId(l.pid);
      const pr = linePrice(l);
      return { name: p.name, emoji: p.emoji, unit: p.unit, qty: l.qty, unitPrice: pr.unit, total: pr.total, atacado: pr.atacado };
    }),
    total: P.total,
    savings: cartSavings(),
    payments: P.payments,
    troco: round2(P.payments.reduce((s, p) => s + p.troco, 0)),
  };
  // baixa de estoque
  state.cart.forEach(l => {
    const p = byId(l.pid);
    p.stock = Math.max(0, round3(p.stock - l.qty));
  });
  db.sales.unshift(sale);
  db.seq++;
  save();

  state.cart = [];
  state.lastSale = sale;
  clearPayTimers();
  state.pay = null;
  closeModal('modalPay');
  renderCart();
  renderGrid();
  showReceipt(sale, false);
  tone(1568, .09); tone(2093, .16, .1);
}

/* ==================== RECIBO ==================== */
function showReceipt(sale, fromHistory) {
  const d = new Date(sale.at);
  const dt = `${pad(d.getDate(), 2)}/${pad(d.getMonth() + 1, 2)}/${d.getFullYear()} ${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
  const items = sale.items.map((it, i) => `
    <div class="rc-item">
      <div class="rc-item-name">${pad(i + 1, 2)} ${esc(it.name)}</div>
      <div class="rc-sub">
        <span>${it.unit === 'un' ? it.qty + ' un' : fmtKg(it.qty)} × ${fmt(it.unitPrice)} ${it.atacado ? '<span class="rc-ata">ATACADO</span>' : ''}</span>
        <span>${fmt(it.total)}</span>
      </div>
    </div>`).join('');
  const pays = sale.payments.map(p => `<div class="rc-row"><span>${esc(p.label)}</span><span>${fmt(p.amount + p.troco)}</span></div>`).join('');

  $('receiptPaper').innerHTML = `
    <div class="rc-center rc-store">${esc(db.settings.store).toUpperCase()}</div>
    <div class="rc-center rc-muted">CNPJ ${esc(db.settings.cnpj)} — ${esc(db.settings.city)}</div>
    <hr class="rc-hr">
    <div class="rc-center"><b>CUPOM NÃO FISCAL</b> (demonstração)</div>
    <div class="rc-row rc-muted"><span>Venda #${pad(sale.id, 6)}</span><span>${dt}</span></div>
    <div class="rc-row rc-muted"><span>Operador: CAIXA 01</span><span>Modo: ${sale.modo.toUpperCase()}</span></div>
    <hr class="rc-hr">
    ${items}
    <hr class="rc-hr">
    <div class="rc-row total"><span>TOTAL</span><span>${fmt(sale.total)}</span></div>
    ${pays}
    ${sale.troco > 0 ? `<div class="rc-row"><span>TROCO</span><span>${fmt(sale.troco)}</span></div>` : ''}
    <hr class="rc-hr">
    ${sale.savings > 0 ? `<div class="rc-center">🏷️ Você economizou ${fmt(sale.savings)} no atacado!</div>` : ''}
    <div class="rc-center rc-muted">Obrigado pela preferência! ⭐<br>Mercado PDV — sistema de demonstração</div>
  `;
  $('btnNewSale').innerHTML = fromHistory ? 'Fechar' : '🛒 Nova venda';
  openModal('modalReceipt');
  setTimeout(() => $('btnNewSale').focus(), 60);
}

/* ==================== ESTOQUE ==================== */
function renderStockFilters() {
  const sel = $('stCat');
  if (sel.options.length <= 1)
    CATEGORIES.forEach(c => sel.add(new Option(`${c.emoji} ${c.label}`, c.id)));
  const pSel = $('pCat');
  if (pSel.options.length === 0)
    CATEGORIES.forEach(c => pSel.add(new Option(`${c.emoji} ${c.label}`, c.id)));
}

function renderStock() {
  const q = norm($('stSearch').value);
  const cat = $('stCat').value;
  const onlyLow = $('stLow').checked;
  const items = db.products.filter(p =>
    (!cat || p.cat === cat) &&
    (!q || norm(p.name).includes(q) || String(p.code).includes(q) || (p.barcode || '').includes(q)) &&
    (!onlyLow || stockClass(p) !== 'ok')
  );
  $('stCount').textContent = `${items.length} produto${items.length === 1 ? '' : 's'}`;
  $('stockRows').innerHTML = items.map(p => {
    const c = CATEGORIES.find(x => x.id === p.cat);
    return `<tr>
      <td><code>${p.code}</code></td>
      <td><code>${p.barcode || 'balança'}</code></td>
      <td>${esc(p.name)}</td>
      <td><span class="badge cat">${c ? c.emoji + ' ' + c.label : p.cat}</span></td>
      <td><span class="badge ${p.unit === 'kg' ? 'kg' : 'cat'}">${p.unit}</span></td>
      <td class="num">${fmt(p.price)}</td>
      <td class="num">${fmt(p.priceAta)} <span class="muted small">(${p.minAta}+)</span></td>
      <td class="num"><span class="badge ${stockClass(p)}">${stockLabel(p)}</span></td>
      <td><button class="btn btn-ghost btn-sm" data-edit="${p.id}">✏️ Editar</button></td>
    </tr>`;
  }).join('');
}

/* -------- cadastro de produto -------- */
let editingPid = null;

function openProductModal(p) {
  editingPid = p ? p.id : null;
  $('productTitle').textContent = p ? '✏️ Editar produto' : '➕ Novo produto';
  $('pName').value = p ? p.name : '';
  $('pCat').value = p ? p.cat : CATEGORIES[0].id;
  $('pUnit').value = p ? p.unit : 'un';
  $('pPrice').value = p ? fmtPlain(p.price) : '';
  $('pPriceAta').value = p ? fmtPlain(p.priceAta) : '';
  $('pMinAta').value = p ? p.minAta : '';
  $('pStock').value = p ? String(p.stock).replace('.', ',') : '';
  $('pBarcode').value = p ? (p.barcode || '') : '';
  $('btnProductDelete').hidden = !p;
  openModal('modalProduct');
  setTimeout(() => $('pName').focus(), 60);
}

function saveProduct() {
  const name = $('pName').value.trim();
  const price = parseDec($('pPrice').value);
  let priceAta = parseDec($('pPriceAta').value);
  const minAta = Math.max(1, Math.round(parseDec($('pMinAta').value)) || 10);
  const stock = Math.max(0, parseDec($('pStock').value));
  const unit = $('pUnit').value;
  if (!name || !(price > 0)) { beepErr(); toast('⚠️ Preencha nome e preço de varejo', 'warn'); return; }
  if (!(priceAta > 0)) priceAta = price;

  if (editingPid) {
    const p = byId(editingPid);
    Object.assign(p, {
      name, cat: $('pCat').value, unit,
      price, priceAta, minAta,
      stock: unit === 'kg' ? round3(stock) : Math.round(stock),
    });
    if (unit === 'un') p.barcode = $('pBarcode').value.trim() || p.barcode || ean13('789100' + pad(p.id, 6));
    else p.barcode = null;
    if (unit === 'kg' && p.code < 100000) p.code = 100000 + p.id;
    if (unit === 'un' && p.code >= 100000) p.code = p.id;
  } else {
    const id = db.products.reduce((m, p) => Math.max(m, p.id), 0) + 1;
    db.products.push({
      id,
      code: unit === 'kg' ? 100000 + id : id,
      barcode: unit === 'un' ? ($('pBarcode').value.trim() || ean13('789100' + pad(id, 6))) : null,
      name, cat: $('pCat').value, unit,
      price, priceAta, minAta,
      stock: unit === 'kg' ? round3(stock) : Math.round(stock),
      emoji: '',
    });
  }
  save();
  closeModal('modalProduct');
  renderStock();
  renderGrid();
  toast('💾 Produto salvo!');
}

async function deleteProduct() {
  const p = byId(editingPid);
  if (!p) return;
  if (state.cart.some(l => l.pid === p.id)) { toast('⚠️ Produto está no carrinho atual', 'warn'); return; }
  const ok = await confirmAsk(`Excluir o produto "${p.name}"?`);
  if (!ok) return;
  db.products = db.products.filter(x => x.id !== p.id);
  save();
  closeModal('modalProduct');
  renderStock();
  renderGrid();
  toast('🗑 Produto excluído', 'info');
}

/* ==================== VENDAS (histórico) ==================== */
function renderSales() {
  const today = new Date().toDateString();
  const todays = db.sales.filter(s => new Date(s.at).toDateString() === today);
  const fat = todays.reduce((s, v) => s + v.total, 0);
  const itens = todays.reduce((s, v) => s + v.items.length, 0);
  $('sumQtd').textContent = todays.length;
  $('sumFat').textContent = fmt(fat);
  $('sumTicket').textContent = fmt(todays.length ? fat / todays.length : 0);
  $('sumItens').textContent = itens;

  $('salesRows').innerHTML = db.sales.length ? db.sales.map(s => {
    const d = new Date(s.at);
    const dt = `${pad(d.getDate(), 2)}/${pad(d.getMonth() + 1, 2)}/${d.getFullYear()} ${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
    return `<tr>
      <td><b>#${pad(s.id, 6)}</b></td>
      <td>${dt}</td>
      <td><span class="badge ${s.modo}">${s.modo}</span></td>
      <td class="num">${s.items.length}</td>
      <td>${s.payments.map(p => esc(p.label)).join(' + ')}</td>
      <td class="num"><b>${fmt(s.total)}</b></td>
      <td><button class="btn btn-ghost btn-sm" data-sale="${s.id}">🧾 Ver</button></td>
    </tr>`;
  }).join('') : `<tr><td colspan="7" class="center muted" style="padding:40px">Nenhuma venda registrada ainda</td></tr>`;
}

/* ==================== SIMULADOR DE LEITOR ==================== */
function renderSimulator() {
  const kgs = db.products.filter(p => p.unit === 'kg');
  $('simScaleList').innerHTML = kgs.map(p => {
    const grams = Math.round((Math.random() * 2400 + 100) / 5) * 5;
    const code = balanceCode(p.code, grams);
    return `<div class="sim-row">
      <span class="sim-name">${esc(p.name)}</span>
      <small>${fmtKg(grams / 1000)}</small>
      <code>${code}</code>
      <button class="sim-bip" data-bip="${code}">📡 Bipar</button>
    </div>`;
  }).join('');
  const uns = db.products.filter(p => p.unit === 'un');
  $('simEanList').innerHTML = uns.map(p =>
    `<div class="sim-row">
      <span class="sim-name">${esc(p.name)}</span>
      <code>${p.barcode}</code>
      <button class="sim-bip" data-bip="${p.barcode}">📡 Bipar</button>
    </div>`
  ).join('');
}

/* ==================== CÂMERA (BarcodeDetector) ==================== */
let camStream = null, camTimer = null;

async function openCamera() {
  openModal('modalCam');
  $('camStatus').textContent = 'Iniciando câmera…';
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('camVideo');
    video.srcObject = camStream;
    await video.play();
    const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'qr_code'] });
    $('camStatus').textContent = 'Aponte para o código de barras…';
    camTimer = setInterval(async () => {
      try {
        const codes = await detector.detect(video);
        if (codes.length) {
          const value = codes[0].rawValue;
          stopCamera();
          closeModal('modalCam');
          handleCode(value);
        }
      } catch (e) { /* frame inválido, tenta de novo */ }
    }, 350);
  } catch (e) {
    $('camStatus').textContent = '❌ Câmera indisponível: ' + e.message;
  }
}

function stopCamera() {
  clearInterval(camTimer);
  camTimer = null;
  if (camStream) {
    camStream.getTracks().forEach(t => t.stop());
    camStream = null;
  }
}

/* ==================== MODAIS ==================== */
function openModal(id) {
  $(id).classList.add('open');
  state.openStack = state.openStack.filter(x => x !== id);
  state.openStack.push(id);
}

function closeModal(id) {
  $(id).classList.remove('open');
  state.openStack = state.openStack.filter(x => x !== id);
  if (id === 'modalCam') stopCamera();
  if (id === 'modalScale' && state.scale) { clearInterval(state.scale.timer); state.scale = null; }
  if (id === 'modalPay') { clearPayTimers(); state.pay = null; }
  if (!state.openStack.length && state.view === 'caixa') $('scanInput').focus();
}

async function attemptClosePay() {
  if (!state.pay) { closeModal('modalPay'); return; }
  if (state.pay.payments.length) {
    const ok = await confirmAsk('Cancelar o pagamento? Os valores parciais já registrados serão descartados.');
    if (!ok) return;
  }
  closeModal('modalPay');
  toast('Pagamento cancelado', 'info');
}

/* confirmação com Promise */
let _confirmResolve = null;
function confirmAsk(msg) {
  $('confirmMsg').textContent = msg;
  openModal('modalConfirm');
  return new Promise(res => { _confirmResolve = res; });
}
function answerConfirm(v) {
  closeModal('modalConfirm');
  if (_confirmResolve) { _confirmResolve(v); _confirmResolve = null; }
}

/* ==================== NAVEGAÇÃO / RELÓGIO ==================== */
function switchView(view) {
  state.view = view;
  $$('.nav-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  ['caixa', 'estoque', 'vendas'].forEach(v => { $('view-' + v).hidden = v !== view; });
  if (view === 'estoque') renderStock();
  if (view === 'vendas') renderSales();
  if (view === 'caixa') $('scanInput').focus();
}

function tickClock() {
  const d = new Date();
  $('clock').textContent = `${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}:${pad(d.getSeconds(), 2)}`;
  $('dateLabel').textContent = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
}

/* ==================== EVENTOS ==================== */
function bindEvents() {
  /* navegação */
  $$('.nav-btn[data-view]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
  $('btnConfig').addEventListener('click', () => {
    $('cfgStore').value = db.settings.store;
    $('cfgCnpj').value = db.settings.cnpj;
    $('cfgCity').value = db.settings.city;
    $('cfgPixKey').value = db.settings.pixKey;
    openModal('modalConfig');
  });
  $('btnHelp').addEventListener('click', () => openModal('modalHelp'));
  $('btnSound').addEventListener('click', () => {
    db.settings.sound = !db.settings.sound;
    save();
    $('soundIcon').textContent = db.settings.sound ? '🔊' : '🔇';
    toast(db.settings.sound ? '🔊 Sons ativados' : '🔇 Sons desativados', 'info');
  });

  /* busca / leitor */
  const scan = $('scanInput');
  scan.addEventListener('input', () => { state.query = scan.value; renderGrid(); });
  scan.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = scan.value.trim();
    if (!v) return;
    if (/^\d{7,14}$/.test(v)) {
      handleCode(v);
      scan.value = ''; state.query = ''; renderGrid();
      return;
    }
    const matches = filteredProducts();
    if (matches.length === 1) {
      pick(matches[0]);
      scan.value = ''; state.query = ''; renderGrid();
    } else {
      toast(`🔍 ${matches.length} produtos encontrados — refine a busca`, 'info');
    }
  });

  /* catálogo */
  $('chipRow').addEventListener('click', e => {
    const b = e.target.closest('.chip-btn');
    if (!b) return;
    state.cat = b.dataset.cat;
    renderChips(); renderGrid();
  });
  $('productGrid').addEventListener('click', e => {
    const t = e.target.closest('.tile');
    if (t) pick(byId(+t.dataset.id));
  });

  /* modo varejo/atacado */
  $('modeToggle').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    state.modoAtacado = b.dataset.mode === 'atacado';
    $$('#modeToggle button').forEach(x => x.classList.toggle('active', x === b));
    renderGrid(); renderCart();
    if (state.scale) updateScaleUI();
    toast(state.modoAtacado ? '📦 Modo ATACADO: preços de atacado para toda a venda' : '🛒 Modo VAREJO', 'info');
  });

  /* carrinho */
  $('cartList').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const line = state.cart.find(l => l.key === +b.dataset.key);
    if (!line) return;
    const p = byId(line.pid);
    const act = b.dataset.act;
    if (act === 'inc') addToCart(p, 1);
    else if (act === 'dec') {
      line.qty--;
      if (line.qty <= 0) state.cart = state.cart.filter(l => l !== line);
      renderCart();
    } else if (act === 'rm') {
      state.cart = state.cart.filter(l => l !== line);
      renderCart();
    } else if (act === 'weigh') openScale(p, line.key);
  });

  $('btnCancelSale').addEventListener('click', async () => {
    if (!state.cart.length) return;
    if (await confirmAsk('Cancelar a venda atual? Todos os itens serão removidos.')) {
      state.cart = [];
      renderCart();
      toast('Venda cancelada', 'info');
    }
  });
  $('btnPay').addEventListener('click', openPayment);

  /* balança */
  $('btnScaleAgain').addEventListener('click', () => {
    $('scaleManual').value = '';
    simulateWeigh(randomWeight());
  });
  $('scaleManual').addEventListener('input', () => {
    if (state.scale) { clearInterval(state.scale.timer); $('scaleStable').textContent = 'MANUAL'; $('scaleStable').classList.add('ok'); }
    updateScaleUI();
  });
  $('btnScaleConfirm').addEventListener('click', confirmScale);

  /* pagamento */
  $('btnPayClose').addEventListener('click', attemptClosePay);
  $$('.method').forEach(b => b.addEventListener('click', () => startMethod(b.dataset.method)));
  $$('[data-payback]').forEach(b => b.addEventListener('click', () => showStage('methods')));
  $('payList').addEventListener('click', e => {
    const b = e.target.closest('[data-rmpay]');
    if (!b || !state.pay) return;
    state.pay.payments.splice(+b.dataset.rmpay, 1);
    renderPaySummary();
    toast('Pagamento parcial removido', 'info');
  });

  $('cashReceived').addEventListener('input', updateCashPreview);
  $('cashReceived').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); confirmCash(); } });
  document.querySelector('.cash-quick').addEventListener('click', e => {
    const b = e.target.closest('[data-cash]');
    if (!b) return;
    const inp = $('cashReceived');
    if (b.dataset.cash === 'exato') inp.value = fmtPlain(payRemaining());
    else inp.value = fmtPlain(round2(parseDec(inp.value) + parseInt(b.dataset.cash, 10)));
    updateCashPreview();
  });
  $('btnCashOk').addEventListener('click', confirmCash);

  $('cardType').addEventListener('click', e => {
    const b = e.target.closest('button[data-ctype]');
    if (!b || !state.pay) return;
    state.pay.ctype = b.dataset.ctype;
    $$('#cardType button').forEach(x => x.classList.toggle('active', x === b));
    renderParcelas();
  });
  $('btnCardOk').addEventListener('click', chargeCard);

  $('btnPixPaid').addEventListener('click', () => approvePix('qr'));
  $('btnPixCopy').addEventListener('click', async () => {
    const txt = state.pay ? state.pay.pixPayload : '';
    try {
      await navigator.clipboard.writeText(txt);
      toast('📋 Código PIX copiado!');
    } catch (e) {
      toast('⚠️ Não foi possível copiar automaticamente', 'warn');
    }
  });

  /* recibo */
  $('btnPrint').addEventListener('click', () => window.print());
  $('btnNewSale').addEventListener('click', () => closeModal('modalReceipt'));

  /* estoque */
  ['input', 'change'].forEach(ev => {
    $('stSearch').addEventListener(ev, renderStock);
    $('stCat').addEventListener(ev, renderStock);
    $('stLow').addEventListener(ev, renderStock);
  });
  $('stockRows').addEventListener('click', e => {
    const b = e.target.closest('[data-edit]');
    if (b) openProductModal(byId(+b.dataset.edit));
  });
  $('btnNewProduct').addEventListener('click', () => openProductModal(null));
  $('btnProductSave').addEventListener('click', saveProduct);
  $('btnProductDelete').addEventListener('click', deleteProduct);
  $('btnResetDemo').addEventListener('click', async () => {
    if (await confirmAsk('Restaurar os dados de demonstração? Produtos, estoque e histórico de vendas serão redefinidos.')) {
      db.products = seedProducts();
      db.sales = [];
      db.seq = 1;
      save();
      state.cart = [];
      renderCart(); renderGrid(); renderStock(); renderSales();
      toast('♻️ Dados de demonstração restaurados!');
    }
  });

  /* vendas */
  $('salesRows').addEventListener('click', e => {
    const b = e.target.closest('[data-sale]');
    if (!b) return;
    const sale = db.sales.find(s => s.id === +b.dataset.sale);
    if (sale) showReceipt(sale, true);
  });

  /* ajustes */
  $('btnCfgSave').addEventListener('click', () => {
    db.settings.store = $('cfgStore').value.trim() || 'Mercado Estrela';
    db.settings.cnpj = $('cfgCnpj').value.trim();
    db.settings.city = $('cfgCity').value.trim() || 'São Paulo';
    db.settings.pixKey = $('cfgPixKey').value.trim() || DEFAULT_SETTINGS.pixKey;
    save();
    $('storeNameSide').textContent = db.settings.store;
    closeModal('modalConfig');
    toast('💾 Ajustes salvos!');
  });

  /* simulador */
  $('btnSimulator').addEventListener('click', () => { renderSimulator(); openModal('modalSim'); });
  $('btnSimRegen').addEventListener('click', renderSimulator);
  $('modalSim').addEventListener('click', e => {
    const b = e.target.closest('[data-bip]');
    if (b) handleCode(b.dataset.bip);
  });

  /* câmera */
  $('btnCamera').addEventListener('click', openCamera);

  /* confirmação */
  $('btnConfirmYes').addEventListener('click', () => answerConfirm(true));
  $('btnConfirmNo').addEventListener('click', () => answerConfirm(false));

  /* fechar modais: botões [data-close] e clique no fundo */
  $$('[data-close]').forEach(b => b.addEventListener('click', () => {
    const m = b.closest('.modal');
    if (m) closeModal(m.id);
  }));
  $$('.modal').forEach(m => m.addEventListener('mousedown', e => {
    if (e.target !== m) return;
    if (['modalPay', 'modalReceipt', 'modalConfirm'].includes(m.id)) return;
    closeModal(m.id);
  }));

  /* teclado global */
  window.addEventListener('keydown', e => {
    const top = state.openStack[state.openStack.length - 1];
    const el = document.activeElement;
    const typing = el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);

    if (e.key === 'F2') { e.preventDefault(); if (!top && state.view === 'caixa') openPayment(); return; }
    if (e.key === 'F4') { e.preventDefault(); if (!top && state.view === 'caixa') $('btnCancelSale').click(); return; }
    if (e.key === 'F6') { e.preventDefault(); switchView('caixa'); $('scanInput').focus(); return; }
    if (e.key === 'F9') {
      e.preventDefault();
      const target = state.modoAtacado ? 'varejo' : 'atacado';
      document.querySelector(`#modeToggle button[data-mode="${target}"]`).click();
      return;
    }

    if (e.key === 'Escape') {
      if (!top) return;
      e.preventDefault();
      if (top === 'modalConfirm') { answerConfirm(false); return; }
      if (top === 'modalPay') {
        if (state.pay && state.pay.stage !== 'methods') showStage('methods');
        else attemptClosePay();
        return;
      }
      closeModal(top);
      return;
    }

    /* Enter confirma a balança (fora de botões) */
    if (e.key === 'Enter' && top === 'modalScale' && (!el || el.tagName !== 'BUTTON')) {
      e.preventDefault();
      confirmScale();
      return;
    }

    /* 1-4 escolhem a forma de pagamento */
    if (top === 'modalPay' && state.pay && state.pay.stage === 'methods' && !typing && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      const map = { 1: 'dinheiro', 2: 'cartao', 3: 'pixqr', 4: 'pixnfc' };
      startMethod(map[e.key]);
      return;
    }

    /* digitou em qualquer lugar do caixa → cai no campo de busca (leitor USB) */
    if (!top && state.view === 'caixa' && !typing && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      $('scanInput').focus();
    }
  });
}

/* ==================== INICIALIZAÇÃO ==================== */
function init() {
  loadDb();
  $('storeNameSide').textContent = db.settings.store;
  $('soundIcon').textContent = db.settings.sound ? '🔊' : '🔇';
  renderChips();
  renderGrid();
  renderCart();
  renderStockFilters();
  bindEvents();
  tickClock();
  setInterval(tickClock, 1000);
  if ('BarcodeDetector' in window && navigator.mediaDevices) $('btnCamera').hidden = false;
  $('scanInput').focus();
}

init();

/* exposto para depuração e testes */
window.PDV = { db, state, scan: handleCode, balanceCode, ean13, pixPayload, crc16, save };
