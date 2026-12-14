/* Tirs 22 (version iPhone) — tout reste dans le téléphone : aucune connexion, aucun compte. */
(function () {
  'use strict';
  const GEO = Hunter.GEO;
  const $app = document.getElementById('app');

  /* ---------- Données ---------- */
  const KEY = 'tirs22.v1';
  const emptyDb = () => ({
    guns: [{ id: 'g1', name: 'Ma carabine', every: 500 }],
    cleanings: [], logs: [], purchases: [], ammoList: [], sessions: [],
    prefs: { clickMrad: 0.1, dist: 50 }, lastExport: 0,
  });
  let db = (() => {
    try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && o.guns) return Object.assign(emptyDb(), o); } catch (e) {}
    return emptyDb();
  })();
  let storageOk = true;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { storageOk = false; alert('Enregistrement impossible : stockage plein ou bloqué.'); } }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const nowStr = () => today() + ' ' + new Date().toTimeString().slice(0, 5);
  const frDate = s => { const p = (s || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : s; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f1 = (v, n = 1) => (Math.round(v * 10 ** n) / 10 ** n).toFixed(n).replace('.', ',');

  /* images (IndexedDB) */
  const IDB = {
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('tirs22img', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('img');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async put(id, blob) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('img', 'readwrite'); t.objectStore('img').put(blob, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
    async get(id) { const d = await this.open(); return new Promise((res, rej) => { const q = d.transaction('img').objectStore('img').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); },
    async del(id) { const d = await this.open(); return new Promise(res => { const t = d.transaction('img', 'readwrite'); t.objectStore('img').delete(id); t.oncomplete = res; t.onerror = res; }); },
    async clear() { const d = await this.open(); return new Promise(res => { const t = d.transaction('img', 'readwrite'); t.objectStore('img').clear(); t.oncomplete = res; t.onerror = res; }); },
  };

  /* ---------- Calculs armes / stock ---------- */
  const lastClean = gid => db.cleanings.filter(c => c.gun === gid).sort((a, b) => (a.date + a.ts).localeCompare(b.date + b.ts)).pop();
  function sinceClean(gid) {
    const c = lastClean(gid);
    return db.logs.filter(l => l.gun === gid && (!c || l.date > c.date || (l.date === c.date && l.ts > c.ts))).reduce((a, l) => a + l.qty, 0);
  }
  const totalRounds = gid => db.logs.filter(l => l.gun === gid).reduce((a, l) => a + l.qty, 0);
  const bought = a => db.purchases.filter(p => p.ammo === a).reduce((s, p) => s + p.qty, 0);
  const fired = a => db.logs.filter(l => l.ammo === a).reduce((s, l) => s + l.qty, 0);
  const ammoNames = () => [...new Set([...db.purchases.map(p => p.ammo), ...db.logs.map(l => l.ammo)])].filter(Boolean).sort();

  /* ---------- Petits utilitaires UI ---------- */
  function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  function sheet(inner, onClose) {
    const o = h('<div class="overlay"><div class="sheet"></div></div>');
    o.firstChild.innerHTML = inner;
    const close = () => { o.remove(); onClose && onClose(); };
    o.addEventListener('click', e => { if (e.target === o) close(); });
    document.body.appendChild(o);
    return { el: o.firstChild, close };
  }
  function confirmBox(title, text, okLabel, onOk) {
    const s = sheet(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row"><button class="btn sec" data-c>Annuler</button><button class="btn danger" data-o>${esc(okLabel)}</button></div>`);
    s.el.querySelector('[data-c]').onclick = s.close;
    s.el.querySelector('[data-o]').onclick = () => { s.close(); onOk(); };
  }
  function busy(msg) { const e = h(`<div class="spin">${esc(msg)}</div>`); document.body.appendChild(e); return () => e.remove(); }
  const nextFrame = () => new Promise(r => setTimeout(r, 30));

  /* ---------- Navigation ---------- */
  let view = { name: 'home' };
  function go(name, extra) { view = Object.assign({ name }, extra); render(); window.scrollTo(0, 0); }
  function header(title, back) {
    return `<header>${back ? '<button class="ic" data-back>‹ Retour</button>' : ''}<h1>${esc(title)}</h1>${view.name === 'home' ? '' : ''}</header>`;
  }
  function render() {
    if (view.name === 'home') return renderHome();
    if (view.name === 'gear') return renderGear();
    if (view.name === 'hunter') return renderHunterList();
    if (view.name === 'result') return renderResult();
    if (view.name === 'backup') return renderBackup();
  }
  function mount(html, backTo) {
    $app.innerHTML = html;
    const b = $app.querySelector('[data-back]');
    if (b) b.onclick = () => go(backTo || 'home');
  }

  /* ---------- Accueil ---------- */
  function renderHome() {
    const late = db.guns.filter(g => sinceClean(g.id) >= g.every);
    const old = db.lastExport && (Date.now() - db.lastExport > 30 * 864e5);
    const has = db.logs.length || db.sessions.length || db.purchases.length;
    mount(`${header('Tirs 22')}<main>
      ${has && (!db.lastExport || old) ? '<div class="banner">Pense à exporter une sauvegarde (menu « Sauvegarde ») : si Safari est vidé, les données du téléphone peuvent être perdues.</div>' : ''}
      <button class="tile" data-go="hunter"><b>Hunter 22 à 50 mètres</b><span>Scan de la feuille, score, dérive en clics, historique</span></button>
      <button class="tile" data-go="gear"><b>Armes et munitions</b><span>${late.length ? '⚠ Nettoyage à faire : ' + esc(late.map(g => g.name).join(', ')) : 'Séances, nettoyage, stock'}</span></button>
      <button class="tile" data-go="backup"><b>Sauvegarde</b><span>Exporter / importer toutes les données</span></button>
      <p class="mute">Tout est enregistré uniquement dans ce téléphone. Aucune connexion, aucun compte.</p>
    </main>`);
    $app.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  }

  /* ---------- Sauvegarde ---------- */
  async function exportAll() {
    const done = busy('Préparation de la sauvegarde…');
    try {
      const images = {};
      for (const s of db.sessions) {
        const b = await IDB.get(s.id);
        if (b) images[s.id] = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
      }
      db.lastExport = Date.now(); save();
      const blob = new Blob([JSON.stringify({ app: 'tirs22', version: 1, db, images })], { type: 'application/json' });
      const name = 'tirs22-sauvegarde-' + today() + '.json';
      const file = new File([blob], name, { type: 'application/json' });
      done();
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { done(); alert('Export impossible : ' + e.message); }
  }
  function importAll(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let o;
      try { o = JSON.parse(fr.result); if (o.app !== 'tirs22' || !o.db) throw 0; } catch (e) { alert('Ce fichier n\'est pas une sauvegarde Tirs 22.'); return; }
      confirmBox('Remplacer les données ?', 'Les données actuelles de ce téléphone seront remplacées par celles de la sauvegarde.', 'Remplacer', async () => {
        const done = busy('Import…');
        try {
          db = Object.assign(emptyDb(), o.db); save();
          await IDB.clear();
          for (const id of Object.keys(o.images || {})) { const r = await fetch(o.images[id]); await IDB.put(id, await r.blob()); }
        } catch (e) { alert('Import incomplet : ' + e.message); }
        done(); go('home');
      });
    };
    fr.readAsText(file);
  }
  function renderBackup() {
    mount(`${header('Sauvegarde', true)}<main>
      <div class="card"><b>Exporter</b><p class="mute">Crée un fichier avec tout (séances, entretien, stock, feuilles Hunter). Enregistre-le dans « Fichiers » ou envoie-le-toi : il sert à tout retrouver si tu changes de téléphone.</p>
      <button class="btn" id="ex" style="width:100%">Exporter la sauvegarde</button>
      <p class="mute">Dernier export : ${db.lastExport ? frDate(new Date(db.lastExport).toISOString()) : 'jamais'}</p></div>
      <div class="card"><b>Importer</b><p class="mute">Recharge un fichier de sauvegarde (remplace les données actuelles).</p>
      <input type="file" id="im" accept="application/json,.json"></div>
    </main>`);
    $app.querySelector('#ex').onclick = exportAll;
    $app.querySelector('#im').onchange = e => { if (e.target.files[0]) importAll(e.target.files[0]); };
  }

  /* ---------- Armes et munitions ---------- */
  function ammoSelect(id, value) {
    return `<select id="${id}"><option value="">— choisir —</option>${db.ammoList.map(a => `<option ${a === value ? 'selected' : ''}>${esc(a)}</option>`).join('')}<option value="__add">＋ Ajouter / supprimer…</option></select>`;
  }
  function manageAmmo(after) {
    const s = sheet('', after);
    const draw = () => {
      s.el.innerHTML = `<h3>Liste des munitions</h3>${db.ammoList.map((a, i) => `<div class="item"><div>${esc(a)}</div><button class="x" data-d="${i}">🗑</button></div>`).join('') || '<p class="mute">Liste vide.</p>'}
        <label>Nouvelle munition</label><div class="row"><input id="nw" placeholder="ex. RWS Special Match"><button class="btn" id="add" style="flex:0 0 auto">Ajouter</button></div>
        <p><button class="btn sec" id="ok" style="width:100%">Fermer</button></p>`;
      s.el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { db.ammoList.splice(+b.dataset.d, 1); save(); draw(); });
      s.el.querySelector('#add').onclick = () => { const v = s.el.querySelector('#nw').value.trim(); if (v && !db.ammoList.includes(v)) { db.ammoList.push(v); save(); lastAdded = v; } draw(); };
      s.el.querySelector('#ok').onclick = s.close;
    };
    draw();
  }
  let lastAdded = '';
  function bindAmmoSelect(root, id) {
    const sel = root.querySelector('#' + id);
    let prev = sel.value;
    sel.onchange = () => {
      if (sel.value === '__add') {
        sel.value = prev;
        manageAmmo(() => {
          const keep = lastAdded || (db.ammoList.includes(prev) ? prev : '');
          lastAdded = '';
          const n = h(ammoSelect(id, keep)); sel.replaceWith(n); bindAmmoSelect(root, id);
        });
      } else prev = sel.value;
    };
    return sel;
  }

  let gearTab = 0, gearForm = { gun: '', ammo: '', qty: '', date: '', note: '' };
  function renderGear() {
    mount(`${header('Armes et munitions', true)}<main>
      <div class="tabs">${['Séance', 'Entretien', 'Stock'].map((t, i) => `<button data-t="${i}" class="${gearTab === i ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div id="tab"></div></main>`);
    $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { gearTab = +b.dataset.t; renderGear(); });
    const tab = $app.querySelector('#tab');
    [tabSession, tabClean, tabStock][gearTab](tab);
  }
  function tabSession(tab) {
    if (!gearForm.gun || !db.guns.some(g => g.id === gearForm.gun)) gearForm.gun = db.guns[0] ? db.guns[0].id : '';
    if (!gearForm.date) gearForm.date = today();
    tab.innerHTML = `<div class="card"><b>Saisir une séance de tir</b>
      <label>Arme</label><select id="gun">${db.guns.map(g => `<option value="${g.id}" ${g.id === gearForm.gun ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
      <label>Munition</label>${ammoSelect('am', gearForm.ammo)}
      <label>Cartouches tirées</label><input id="qty" type="number" inputmode="numeric" min="1" value="${esc(gearForm.qty)}">
      <label>Date</label><input id="dt" type="date" value="${gearForm.date}">
      <label>Note (facultatif)</label><input id="nt" value="${esc(gearForm.note)}">
      <p><button class="btn" id="go" style="width:100%">Enregistrer la séance</button></p></div>
      <h2>Journal de tir</h2><div id="jl"></div>`;
    const q = s => tab.querySelector(s);
    bindAmmoSelect(tab, 'am');
    const gather = () => { gearForm = { gun: q('#gun').value, ammo: (q('#am') || {}).value || '', qty: q('#qty').value, date: q('#dt').value, note: q('#nt').value }; if (gearForm.ammo === '__add') gearForm.ammo = ''; };
    ['#gun', '#qty', '#dt', '#nt'].forEach(s => q(s).addEventListener('change', gather));
    q('#go').onclick = () => {
      gather();
      const n = parseInt(gearForm.qty, 10);
      if (!gearForm.gun || !gearForm.ammo || !(n > 0)) { alert('Choisis l\'arme, la munition et le nombre de cartouches.'); return; }
      db.logs.push({ id: uid(), gun: gearForm.gun, ammo: gearForm.ammo, qty: n, date: gearForm.date || today(), ts: Date.now(), note: gearForm.note.trim() });
      save(); gearForm.qty = ''; gearForm.note = ''; renderGear();
    };
    const logs = db.logs.slice().sort((a, b) => (b.date + b.ts).localeCompare(a.date + a.ts));
    q('#jl').innerHTML = logs.map(l => `<div class="card item" style="margin:0 0 8px"><div><b>${l.qty} × ${esc(l.ammo)}</b><div class="mute">${frDate(l.date)} · ${esc((db.guns.find(g => g.id === l.gun) || { name: 'arme supprimée' }).name)}${l.note ? ' · ' + esc(l.note) : ''}</div></div><button class="x" data-d="${l.id}">🗑</button></div>`).join('') || '<p class="mute">Aucune séance enregistrée.</p>';
    q('#jl').querySelectorAll('[data-d]').forEach(b => b.onclick = () => confirmBox('Supprimer cette séance ?', 'Les cartouches seront remises dans le stock et retirées du compteur d\'entretien.', 'Supprimer', () => { db.logs = db.logs.filter(l => l.id !== b.dataset.d); save(); renderGear(); }));
  }
  function gunDialog(g) {
    const s = sheet(`<h3>${g ? 'Modifier l\'arme' : 'Nouvelle arme'}</h3>
      <label>Nom</label><input id="n" value="${esc(g ? g.name : '')}">
      <label>Nettoyer tous les (coups)</label><input id="e" type="number" inputmode="numeric" value="${g ? g.every : 500}">
      <p class="row"><button class="btn sec" id="c">Annuler</button><button class="btn" id="o">OK</button></p>
      ${g ? '<p><button class="btn danger" id="d" style="width:100%">Supprimer cette arme (le journal est conservé)</button></p>' : ''}`);
    const q = x => s.el.querySelector(x);
    q('#c').onclick = s.close;
    q('#o').onclick = () => {
      const name = q('#n').value.trim(), every = parseInt(q('#e').value, 10);
      if (!name || !(every > 0)) return;
      if (g) { g.name = name; g.every = every; } else db.guns.push({ id: uid(), name, every });
      save(); s.close(); renderGear();
    };
    if (g) q('#d').onclick = () => { db.guns = db.guns.filter(x => x.id !== g.id); save(); s.close(); renderGear(); };
  }
  function tabClean(tab) {
    tab.innerHTML = db.guns.map(g => {
      const since = sinceClean(g.id), late = since >= g.every, last = lastClean(g.id);
      return `<div class="card ${late ? 'late' : ''}"><div class="big" style="font-size:18px">${esc(g.name)}</div>
        <div class="big">${since} / ${g.every} coups depuis le dernier nettoyage</div>
        ${late ? `<div style="color:var(--bad);font-weight:600">⚠ Nettoyage à faire (seuil dépassé de ${since - g.every})</div>` : ''}
        <div class="mute">${last ? 'Dernier nettoyage : ' + frDate(last.date) : 'Jamais nettoyée dans l\'appli'} · total tiré : ${totalRounds(g.id)}</div>
        <p class="row"><button class="btn" data-cl="${g.id}">Nettoyage fait</button><button class="btn sec" data-ed="${g.id}">Modifier</button></p></div>`;
    }).join('') + `<p><button class="btn sec" id="ag" style="width:100%">Ajouter une arme</button></p><h2>Historique des nettoyages</h2>` +
      (db.cleanings.slice().sort((a, b) => (b.date + b.ts).localeCompare(a.date + a.ts)).map(c => `<div class="item"><div>${frDate(c.date)} · ${esc((db.guns.find(g => g.id === c.gun) || { name: 'arme supprimée' }).name)}${c.note ? ' · ' + esc(c.note) : ''}</div></div>`).join('') || '<p class="mute">Aucun nettoyage enregistré.</p>');
    tab.querySelector('#ag').onclick = () => gunDialog(null);
    tab.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => gunDialog(db.guns.find(g => g.id === b.dataset.ed)));
    tab.querySelectorAll('[data-cl]').forEach(b => b.onclick = () => {
      const g = db.guns.find(x => x.id === b.dataset.cl);
      const s = sheet(`<h3>Nettoyage de ${esc(g.name)}</h3><p>Le compteur repart à 0.</p><label>Date</label><input id="d" type="date" value="${today()}"><label>Note (facultatif)</label><input id="n">
        <p class="row"><button class="btn sec" id="c">Annuler</button><button class="btn" id="o">Valider</button></p>`);
      s.el.querySelector('#c').onclick = s.close;
      s.el.querySelector('#o').onclick = () => { db.cleanings.push({ id: uid(), gun: g.id, date: s.el.querySelector('#d').value || today(), ts: Date.now(), note: s.el.querySelector('#n').value.trim() }); save(); s.close(); renderGear(); };
    });
  }
  function tabStock(tab) {
    const names = ammoNames().filter(a => bought(a) > 0 || fired(a) > 0);
    tab.innerHTML = `<p><button class="btn" id="ap" style="width:100%">Ajouter un achat</button></p><h2>Stock restant</h2>` +
      (names.map(a => { const s = bought(a) - fired(a); return `<div class="card item"><div><b>${esc(a)}</b><div class="mute">acheté ${bought(a)} · tiré ${fired(a)}</div></div><div class="big" style="${s < 0 ? 'color:var(--bad)' : ''}">${s}</div></div>`; }).join('') || '<p class="mute">Aucun achat enregistré.</p>') +
      `<h2>Achats</h2>` + (db.purchases.slice().sort((a, b) => (b.date + b.ts).localeCompare(a.date + a.ts)).map(p => `<div class="item"><div>${frDate(p.date)} · +${p.qty} ${esc(p.ammo)}${p.price > 0 ? ' · ' + f1(p.price, 2) + ' €' : ''}</div><button class="x" data-d="${p.id}">🗑</button></div>`).join('') || '<p class="mute">Aucun achat.</p>');
    tab.querySelectorAll('[data-d]').forEach(b => b.onclick = () => confirmBox('Supprimer cet achat ?', 'Le stock sera recalculé.', 'Supprimer', () => { db.purchases = db.purchases.filter(p => p.id !== b.dataset.d); save(); renderGear(); }));
    tab.querySelector('#ap').onclick = () => {
      const s = sheet(`<h3>Achat de munitions</h3><label>Munition</label>${ammoSelect('am', '')}
        <label>Quantité</label><input id="q" type="number" inputmode="numeric"><label>Prix total € (facultatif)</label><input id="p" type="number" inputmode="decimal" step="0.01">
        <label>Date</label><input id="d" type="date" value="${today()}"><p class="row"><button class="btn sec" id="c">Annuler</button><button class="btn" id="o">Ajouter</button></p>`);
      bindAmmoSelect(s.el, 'am');
      s.el.querySelector('#c').onclick = s.close;
      s.el.querySelector('#o').onclick = () => {
        const am = s.el.querySelector('#am').value, q = parseInt(s.el.querySelector('#q').value, 10);
        if (!am || am === '__add' || !(q > 0)) { alert('Choisis une munition et une quantité.'); return; }
        db.purchases.push({ id: uid(), ammo: am, qty: q, price: parseFloat(s.el.querySelector('#p').value) || 0, date: s.el.querySelector('#d').value || today(), ts: Date.now() });
        save(); s.close(); renderGear();
      };
    };
  }

  /* ---------- Hunter : chargement d'image ---------- */
  const MAXDIM = 3000;
  function canvasFrom(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  async function loadImageFile(file) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      if (!window.pdfjsLib) throw new Error('Lecteur PDF indisponible');
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const page = await doc.getPage(1);
      const v1 = page.getViewport({ scale: 1 });
      const sc = MAXDIM / Math.max(v1.width, v1.height);
      const vp = page.getViewport({ scale: sc });
      const c = canvasFrom(Math.round(vp.width), Math.round(vp.height));
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      return c;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image illisible')); i.src = url; });
      const sc = Math.min(1, MAXDIM / Math.max(img.naturalWidth, img.naturalHeight));
      const c = canvasFrom(Math.round(img.naturalWidth * sc), Math.round(img.naturalHeight * sc));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  function rotated(c, quarter) { // quarter : 1 = 90° horaire, 2 = 180°, 3 = 90° anti-horaire
    const q = ((quarter % 4) + 4) % 4; if (!q) return c;
    const sw = q % 2 === 1;
    const o = canvasFrom(sw ? c.height : c.width, sw ? c.width : c.height);
    const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(q * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
    return o;
  }
  function analyseCanvas(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const g = new Uint8Array(c.width * c.height);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    return Hunter.analyse(g, c.width, c.height);
  }

  /* ---------- Hunter : liste + graphiques ---------- */
  function lineChart(canvas, pts, label, fmt) {
    const dpr = window.devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const x = canvas.getContext('2d'); x.scale(dpr, dpr);
    const cs = getComputedStyle(document.documentElement);
    const ink = cs.getPropertyValue('--mute').trim(), acc = cs.getPropertyValue('--acc').trim(), line = cs.getPropertyValue('--line').trim();
    x.font = '11px sans-serif'; x.fillStyle = ink; x.fillText(label, 4, 12);
    if (pts.length < 1) { x.fillText('Pas encore de données', W / 2 - 60, H / 2); return; }
    let lo = Math.min(...pts), hi = Math.max(...pts); if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
    const L = 30, R = W - 10, T = 20, B = H - 14;
    x.strokeStyle = line; x.beginPath(); x.moveTo(L, T); x.lineTo(L, B); x.lineTo(R, B); x.stroke();
    x.fillText(fmt(hi), 2, T + 8); x.fillText(fmt(lo), 2, B);
    const px = i => pts.length === 1 ? (L + R) / 2 : L + (R - L) * i / (pts.length - 1), py = v => B - (B - T) * (v - lo) / (hi - lo);
    x.strokeStyle = acc; x.lineWidth = 2; x.beginPath(); pts.forEach((v, i) => i ? x.lineTo(px(i), py(v)) : x.moveTo(px(i), py(v))); x.stroke();
    x.fillStyle = acc; pts.forEach((v, i) => { x.beginPath(); x.arc(px(i), py(v), 3.5, 0, 7); x.fill(); });
  }
  function renderHunterList() {
    const ss = db.sessions.slice().sort((a, b) => a.date.localeCompare(b.date));
    mount(`${header('Hunter 22 à 50 m', true)}<main>
      <div class="card"><b>Nouvelle feuille</b>
        <p class="mute">Prends la feuille entière en photo (bien à plat, bonne lumière) ou importe une photo / un scan / un PDF. L'analyse se fait dans le téléphone.</p>
        <div class="row"><label class="btn" style="margin:0;text-align:center">📷 Photo<input type="file" id="cam" accept="image/*" capture="environment" hidden></label>
        <label class="btn sec" style="margin:0;text-align:center">📁 Importer<input type="file" id="imp" accept="image/*,application/pdf" hidden></label></div>
        <p style="margin:10px 0 0"><button class="btn sec" id="set" style="width:100%">Réglages lunette (clic ${f1(db.prefs.clickMrad, 3)} MRAD, ${db.prefs.dist} m)</button></p></div>
      <div class="card"><canvas class="chart" id="c1"></canvas></div>
      <div class="card"><canvas class="chart" id="c2"></canvas></div>
      <h2>Historique</h2>${ss.slice().reverse().map(s => { const st = Hunter.stats(s); return `<button class="tile" style="padding:14px;margin-bottom:8px" data-s="${s.id}"><b style="font-size:18px">${st.total}/250 · ${st.flies} mouche${st.flies > 1 ? 's' : ''}</b><span>${frDate(s.date)} ${esc(s.date.slice(11))} · ${esc(s.ammo || 'munition ?')}</span></button>`; }).join('') || '<p class="mute">Aucune feuille enregistrée.</p>'}
    </main>`);
    const q = s => $app.querySelector(s);
    q('#cam').onchange = q('#imp').onchange = e => { if (e.target.files[0]) startAnalysis(e.target.files[0]); };
    q('#set').onclick = settingsDialog;
    $app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => openSaved(b.dataset.s));
    const stats = ss.map(s => Hunter.stats(s));
    lineChart(q('#c1'), stats.map(s => s.total), 'Score (sur 250)', v => Math.round(v));
    lineChart(q('#c2'), stats.map(s => Math.hypot(s.meanX, s.meanY)), 'Dérive moyenne (mm)', v => f1(v));
  }
  function settingsDialog() {
    const p = db.prefs;
    const s = sheet(`<h3>Réglages lunette</h3>
      <label>Valeur d'un clic</label><select id="cl"><option value="0.1">0,1 MRAD</option><option value="0.0727">1/4 MOA</option><option value="0.0364">1/8 MOA</option><option value="0.05">0,05 MRAD</option></select>
      <label>Distance de tir (m)</label><input id="di" type="number" inputmode="decimal" value="${p.dist}">
      <p class="mute">À 50 m, 0,1 MRAD = 5 mm par clic.</p><p class="row"><button class="btn sec" id="c">Annuler</button><button class="btn" id="o">OK</button></p>`);
    const sel = s.el.querySelector('#cl'); const near = [...sel.options].find(o => Math.abs(+o.value - p.clickMrad) < 0.001); if (near) sel.value = near.value;
    s.el.querySelector('#c').onclick = s.close;
    s.el.querySelector('#o').onclick = () => { p.clickMrad = +sel.value; p.dist = parseFloat(s.el.querySelector('#di').value.replace(',', '.')) || 50; save(); s.close(); renderHunterList(); };
  }
  const mmPerClick = () => db.prefs.clickMrad * db.prefs.dist;

  /* ---------- Hunter : analyse ---------- */
  async function startAnalysis(file) {
    const done = busy('Analyse de la feuille…');
    try {
      await nextFrame();
      let base = await loadImageFile(file);
      let canvas = base.height > base.width ? rotated(base, 3) : base;
      await nextFrame();
      const r = analyseCanvas(canvas);
      done();
      if (!r) { alert('Feuille non reconnue. Essaie une photo plus nette, à plat, avec toute la feuille visible, ou utilise les boutons de rotation.'); }
      view = { name: 'result', isNew: true, base, canvas, rot: base.height > base.width ? 3 : 0, session: r ? { id: uid(), date: nowStr(), ammo: '', note: '', cond: { wind: '', dir: '', temp: '' }, scale: r.scale, angle: r.angle, targets: r.targets, shots: r.shots } : null };
      render();
    } catch (e) { done(); alert('Erreur : ' + e.message); }
  }
  async function openSaved(id) {
    const s = db.sessions.find(x => x.id === id); if (!s) return;
    const blob = await IDB.get(id);
    if (!blob) { alert('Image introuvable pour cette feuille.'); }
    let canvas = null;
    if (blob) canvas = await loadImageFile(new File([blob], 'x.jpg', { type: 'image/jpeg' }));
    view = { name: 'result', isNew: false, canvas, base: canvas, rot: 0, session: JSON.parse(JSON.stringify(s)) };
    render();
  }
  async function reanalyse(extraRot) {
    const done = busy('Nouvelle analyse…');
    await nextFrame();
    view.rot = (view.rot + extraRot + 4) % 4;
    view.canvas = rotated(view.base, view.rot);
    const r = analyseCanvas(view.canvas);
    done();
    if (!r) { view.session = null; alert('Feuille non reconnue dans cette orientation.'); }
    else {
      const old = view.session || { id: uid(), date: nowStr(), ammo: '', note: '', cond: { wind: '', dir: '', temp: '' } };
      view.session = Object.assign(old, { scale: r.scale, angle: r.angle, targets: r.targets, shots: r.shots });
    }
    render();
  }

  /* ---------- Hunter : résultat ---------- */
  function drawOverlay(canvas, v) {
    const s = v.session, c = v.canvas;
    canvas.width = c.width; canvas.height = c.height;
    const x = canvas.getContext('2d');
    x.drawImage(c, 0, 0);
    const st = Hunter.stats(s);
    const byN = new Map(st.shots.map(i => [i.n, i]));
    x.lineWidth = Math.max(2, s.scale * 0.5); x.font = `bold ${Math.round(s.scale * 6)}px sans-serif`; x.textAlign = 'center';
    for (const t of s.targets) {
      const sh = s.shots[t.n - 1], info = byN.get(t.n);
      if (!sh || !sh.present) { x.strokeStyle = '#888'; x.beginPath(); x.arc(t.cx, t.cy, 3 * s.scale, 0, 7); x.stroke(); continue; }
      x.strokeStyle = info.fly ? '#ffb300' : info.marginal ? '#ff7043' : '#e53935';
      x.beginPath(); x.arc(t.cx + sh.ix * s.scale, t.cy + sh.iy * s.scale, GEO.BULLET_R * s.scale, 0, 7); x.stroke();
      x.fillStyle = '#1565c0'; x.fillText(String(info.score), t.cx, t.cy - 25 * s.scale);
    }
  }
  function renderResult() {
    const v = view, s = v.session;
    const rotBtns = `<div class="row" style="margin-bottom:10px"><button class="btn sec" data-r="3">↺ 90°</button><button class="btn sec" data-r="2">180°</button><button class="btn sec" data-r="1">↻ 90°</button></div>`;
    if (!s) {
      mount(`${header('Résultat', true)}<main><div class="card">Feuille non reconnue. Essaie une rotation, ou refais une photo bien à plat avec toute la feuille.</div>${v.base ? rotBtns : ''}</main>`, 'hunter');
      $app.querySelectorAll('[data-r]').forEach(b => b.onclick = () => reanalyse(+b.dataset.r));
      return;
    }
    const st = Hunter.stats(s), mm = mmPerClick();
    const cx = -st.meanX / mm, cy = -st.meanY / mm; // correction à appliquer
    const hClick = cx, vClick = cy;
    const dirH = Math.abs(hClick) < 0.05 ? 'aucun clic' : f1(Math.abs(hClick)) + ' clic' + (Math.abs(hClick) >= 1.5 ? 's' : '') + (hClick > 0 ? ' à droite' : ' à gauche');
    const dirV = Math.abs(vClick) < 0.05 ? 'aucun clic' : f1(Math.abs(vClick)) + ' clic' + (Math.abs(vClick) >= 1.5 ? 's' : '') + (vClick > 0 ? ' vers le haut' : ' vers le bas');
    const derH = st.meanX > 0.05 ? f1(st.meanX) + ' mm à droite' : st.meanX < -0.05 ? f1(-st.meanX) + ' mm à gauche' : 'centré';
    const derV = st.meanY > 0.05 ? f1(st.meanY) + ' mm trop haut' : st.meanY < -0.05 ? f1(-st.meanY) + ' mm trop bas' : 'centré';
    mount(`${header('Feuille Hunter', true)}<main>
      <div class="card"><div class="big" style="font-size:32px">${st.total} / 250</div>
        <div>${st.flies} mouche${st.flies > 1 ? 's' : ''} · ${st.count}/25 impacts</div>
        <div class="mute">Dérive moyenne : ${derH}, ${derV}</div>
        <div style="margin-top:6px"><b>Correction :</b> ${dirH} · ${dirV}</div>
        <div class="mute">1 clic = ${f1(mm)} mm à ${db.prefs.dist} m · rayon moyen ${f1(st.meanRadius)} mm · écart max ${f1(st.maxSpread)} mm</div></div>
      ${rotBtns}
      <div class="imgwrap"><canvas id="ov"></canvas></div>
      <p class="mute">Touche une cible pour corriger son impact. ★ mouche · ≈ à vérifier à l'œil (moins de 0,5 mm d'une limite).</p>
      <div class="card"><label>Munition</label>${ammoSelect('am', s.ammo)}
        <label>Vent (m/s)</label><input id="vw" inputmode="decimal" value="${esc(s.cond.wind)}" placeholder="ex. 2">
        <label>Direction du vent</label><input id="vd" value="${esc(s.cond.dir)}" placeholder="ex. gauche, face, SO">
        <label>Température (°C)</label><input id="tp" inputmode="decimal" value="${esc(s.cond.temp)}">
        <label>Note</label><textarea id="nt" rows="2">${esc(s.note)}</textarea></div>
      <div class="row"><button class="btn" id="sv">Enregistrer</button>${v.isNew ? '' : '<button class="btn danger" id="dl">Supprimer</button>'}</div>
      <h2>Détail des 25 cibles</h2><div class="grid5">${st.shots.length ? Array.from({ length: 25 }, (_, i) => {
        const inf = st.shots.find(z => z.n === i + 1);
        return inf ? `<div class="cell ${inf.marginal ? 'm' : ''}">${i + 1}<b>${inf.score}${inf.fly ? '★' : ''}${inf.marginal ? '≈' : ''}</b></div>` : `<div class="cell">${i + 1}<b>–</b></div>`;
      }).join('') : ''}</div>
    </main>`, 'hunter');
    const q = x => $app.querySelector(x);
    $app.querySelectorAll('[data-r]').forEach(b => b.onclick = () => reanalyse(+b.dataset.r));
    if (v.canvas) {
      const ov = q('#ov'); drawOverlay(ov, v);
      ov.onclick = e => {
        const r = ov.getBoundingClientRect(), px = (e.clientX - r.left) * ov.width / r.width, py = (e.clientY - r.top) * ov.height / r.height;
        let best = null, bd = 1e9;
        for (const t of s.targets) { const d = Math.hypot(t.cx - px, t.cy - py); if (d < bd) { bd = d; best = t; } }
        if (best && bd < GEO.PITCH_MM * s.scale * 0.55) openEditor(best.n);
      };
    }
    const sel = bindAmmoSelect($app, 'am');
    const gather = () => { s.ammo = ($app.querySelector('#am').value === '__add' ? '' : $app.querySelector('#am').value); s.cond = { wind: q('#vw').value.trim(), dir: q('#vd').value.trim(), temp: q('#tp').value.trim() }; s.note = q('#nt').value.trim(); };
    q('#sv').onclick = async () => {
      gather();
      const done = busy('Enregistrement…');
      try {
        if (v.canvas) { const blob = await new Promise(r => v.canvas.toBlob(r, 'image/jpeg', 0.85)); await IDB.put(s.id, blob); }
        const i = db.sessions.findIndex(x => x.id === s.id);
        const copy = JSON.parse(JSON.stringify(s));
        if (i >= 0) db.sessions[i] = copy; else db.sessions.push(copy);
        save(); done(); go('hunter');
      } catch (e) { done(); alert('Enregistrement impossible : ' + e.message); }
    };
    const dl = q('#dl'); if (dl) dl.onclick = () => confirmBox('Supprimer cette feuille ?', 'Action définitive.', 'Supprimer', async () => { db.sessions = db.sessions.filter(x => x.id !== s.id); save(); await IDB.del(s.id); go('hunter'); });
    [q('#vw'), q('#vd'), q('#tp'), q('#nt')].forEach(el => el.addEventListener('change', gather));
  }

  /* ---------- Hunter : éditeur d'impact avec loupe ---------- */
  function openEditor(n) {
    const v = view, s = v.session, t = s.targets[n - 1], src = v.canvas;
    const sh0 = s.shots[n - 1];
    let cur = sh0.present ? { x: sh0.ix, y: sh0.iy } : { x: 0, y: 0 }, present = sh0.present, manual = sh0.manual;
    const WIN = 68, LW = 20; // mm
    const S = Math.min(window.innerWidth - 24, 440);
    const ed = h(`<div id="editor"><div class="big">Cible ${n}</div><div id="info" class="mute" style="margin-bottom:8px"></div>
      <div id="edwrap" style="width:${S}px;height:${S}px"><canvas id="main" width="${Math.round(S * 2)}" height="${Math.round(S * 2)}" style="width:${S}px;height:${S}px"></canvas><canvas id="loupe" width="300" height="300" style="width:150px;height:150px"></canvas></div>
      <p class="mute" style="text-align:center">Touche ou glisse pour placer l'impact (cercle rouge = plomb de 5,6 mm). La loupe en haut à droite montre le détail.</p>
      <div class="row" style="width:${S}px"><button class="btn danger" id="no">Aucun tir</button><button class="btn sec" id="ca">Annuler</button><button class="btn" id="ok">Valider</button></div></div>`);
    document.body.appendChild(ed);
    const main = ed.querySelector('#main'), loupe = ed.querySelector('#loupe'), wrap = ed.querySelector('#edwrap');
    const mx = main.getContext('2d'), lx = loupe.getContext('2d');
    function draw() {
      const pxmm = main.width / WIN, sc = s.scale;
      mx.fillStyle = '#fff'; mx.fillRect(0, 0, main.width, main.height);
      mx.drawImage(src, t.cx - WIN / 2 * sc, t.cy - WIN / 2 * sc, WIN * sc, WIN * sc, 0, 0, main.width, main.height);
      mx.strokeStyle = 'rgba(30,100,220,.45)'; mx.lineWidth = 1.5;
      for (const k of [10, 8, 6, 4]) { mx.beginPath(); mx.arc(main.width / 2, main.height / 2, GEO.ringR(k) * pxmm, 0, 7); mx.stroke(); }
      if (present) { mx.strokeStyle = '#e53935'; mx.lineWidth = 3; mx.beginPath(); mx.arc(main.width / 2 + cur.x * pxmm, main.height / 2 + cur.y * pxmm, GEO.BULLET_R * pxmm, 0, 7); mx.stroke(); }
      // loupe centrée sur l'impact (ou le centre de la cible)
      const cxm = present ? cur.x : 0, cym = present ? cur.y : 0, lp = loupe.width / LW;
      lx.fillStyle = '#fff'; lx.fillRect(0, 0, loupe.width, loupe.height);
      lx.drawImage(src, t.cx + (cxm - LW / 2) * sc, t.cy + (cym - LW / 2) * sc, LW * sc, LW * sc, 0, 0, loupe.width, loupe.height);
      lx.strokeStyle = 'rgba(30,100,220,.6)'; lx.lineWidth = 1.5;
      for (const k of [10, 9, 8]) { lx.beginPath(); lx.arc(loupe.width / 2 - cxm * lp, loupe.height / 2 - cym * lp, GEO.ringR(k) * lp, 0, 7); lx.stroke(); }
      if (present) { lx.strokeStyle = '#e53935'; lx.lineWidth = 3; lx.beginPath(); lx.arc(loupe.width / 2, loupe.height / 2, GEO.BULLET_R * lp, 0, 7); lx.stroke(); lx.lineWidth = 1; lx.beginPath(); lx.moveTo(loupe.width / 2 - 12, loupe.height / 2); lx.lineTo(loupe.width / 2 + 12, loupe.height / 2); lx.moveTo(loupe.width / 2, loupe.height / 2 - 12); lx.lineTo(loupe.width / 2, loupe.height / 2 + 12); lx.stroke(); }
      const d = Math.hypot(cur.x, cur.y);
      ed.querySelector('#info').textContent = present ? `Score ${GEO.score(d)}${GEO.isFly(d) ? ' ★ mouche' : ''}${GEO.marginal(d) ? ' ≈ à vérifier' : ''} · à ${f1(d)} mm du centre` : 'Aucun tir sur cette cible';
    }
    function place(e) {
      const r = wrap.getBoundingClientRect();
      cur = { x: ((e.clientX - r.left) / r.width - 0.5) * WIN, y: ((e.clientY - r.top) / r.height - 0.5) * WIN };
      present = true; manual = true; draw();
    }
    let down = false;
    wrap.addEventListener('pointerdown', e => { down = true; wrap.setPointerCapture(e.pointerId); place(e); e.preventDefault(); });
    wrap.addEventListener('pointermove', e => { if (down) { place(e); e.preventDefault(); } });
    wrap.addEventListener('pointerup', () => { down = false; });
    wrap.addEventListener('pointercancel', () => { down = false; });
    ed.querySelector('#ca').onclick = () => ed.remove();
    ed.querySelector('#no').onclick = () => { s.shots[n - 1] = { n, ix: 0, iy: 0, present: false, manual: true }; ed.remove(); render(); };
    ed.querySelector('#ok').onclick = () => { s.shots[n - 1] = { n, ix: cur.x, iy: cur.y, present, manual }; ed.remove(); render(); };
    draw();
  }

  /* ---------- Démarrage ---------- */
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
})();
