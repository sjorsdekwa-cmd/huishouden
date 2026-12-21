/* Ons huishouden: gegevenslaag op Firebase (login + Firestore).
   Biedt dezelfde functies als de oude Apps Script-server, zodat de pagina zelf nauwelijks hoeft te veranderen. */
(function () {
  const cfg = {
    apiKey: 'AIzaSyBUy_Twse2F2I75lD-YJUFlC6cjG69z17M',
    authDomain: 'ons-huishouden-2ed12.firebaseapp.com',
    projectId: 'ons-huishouden-2ed12',
    storageBucket: 'ons-huishouden-2ed12.firebasestorage.app',
    messagingSenderId: '777570712490',
    appId: '1:777570712490:web:bfdbd06c67b711d83549d3'
  };
  const ALLOWED = ['sjorsdekwa@gmail.com', 'dlinders90@gmail.com'];
  const NAMES = { 'sjorsdekwa@gmail.com': 'Sjors', 'dlinders90@gmail.com': 'Dana' };

  firebase.initializeApp(cfg);
  const auth = firebase.auth();
  const db = firebase.firestore();
  const FV = firebase.firestore.FieldValue;
  const FP = firebase.firestore.FieldPath;
  const H = db.collection('h').doc('ons');
  const C = { tasks: H.collection('tasks'), log: H.collection('log'), goals: H.collection('goals'), slog: H.collection('slog') };

  let T = [], L = [], G = [], S = [];
  const pad = n => String(n).padStart(2, '0');
  const now_ = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const round = v => Math.round((Number(v) || 0) * 100) / 100;
  const email = () => String((auth.currentUser && auth.currentUser.email) || '').toLowerCase();
  const me = () => NAMES[email()] || email() || 'Onbekend';
  const docs = snap => snap.docs.map(d => Object.assign({ id: d.id }, d.data()));

  function tasksOut() {
    const last = {};
    L.forEach(r => { if (!last[r.task] || r.t >= last[r.task].t) last[r.task] = { at: r.at, by: r.by, t: r.t }; });
    return T.filter(t => t.title).map(t => ({
      id: t.id, title: t.title, who: 'samen', day: 7, repeat: +t.repeat || 0, week: String(t.week || ''),
      done: t.done || {}, skip: t.skip || {}, last: last[t.id] ? { at: last[t.id].at, by: last[t.id].by } : null
    }));
  }
  function logOut() {
    return L.slice().sort((a, b) => b.t - a.t).slice(0, 40).map(r => ({ at: r.at, id: r.task, title: r.title, by: r.by }));
  }
  function savOut() {
    return {
      goals: G.slice().sort((a, b) => String(a.created || '').localeCompare(String(b.created || ''))).map(g => ({
        id: g.id, name: g.name, target: +g.target || 0, saved: +g.saved || 0, date: g.date || '', updated: g.updated || '', subs: Array.isArray(g.subs) ? g.subs : []
      })),
      log: S.slice().sort((a, b) => b.t - a.t).slice(0, 60).map(r => ({ at: r.at, id: r.goal, name: r.name, change: +r.change || 0, saved: +r.saved || 0, by: r.by }))
    };
  }
  function cleanSubs(subs) {
    return (Array.isArray(subs) ? subs : []).map(x => ({ name: String(x.name || '').trim().slice(0, 50), amount: round(x.amount) }))
      .filter(x => x.name && x.amount > 0).slice(0, 20);
  }

  const API = {
    me,
    getTasks: () => tasksOut(),
    getLog: () => logOut(),
    getSavings: () => savOut(),

    async saveTask(t) {
      const title = String(t.title || '').trim().slice(0, 80);
      if (!title) throw new Error('Geen taak ingevuld');
      const repeat = [0, 1, 2, 3].includes(+t.repeat) ? +t.repeat : 0;
      if (t.id) {
        const upd = { title, repeat };
        if (t.week) upd.week = String(t.week);
        await C.tasks.doc(t.id).update(upd);
      } else {
        await C.tasks.add({ title, repeat, week: String(t.week), done: {}, skip: {}, created: now_() });
      }
      return tasksOut();
    },
    async deleteTask(id) { await C.tasks.doc(id).delete(); return tasksOut(); },

    async setDone(id, week, done) {
      const t = T.find(x => x.id === id); if (!t) return tasksOut();
      await C.tasks.doc(id).update(new FP('done', String(week)), done ? true : FV.delete());
      if (done) {
        await C.log.add({ at: now_(), t: Date.now(), task: id, title: t.title, by: me(), week: String(week) });
      } else {
        const hit = L.filter(r => r.task === id && r.week === String(week)).sort((a, b) => b.t - a.t)[0];
        if (hit) await C.log.doc(hit.id).delete();
      }
      return tasksOut();
    },
    async setSkip(id, week, skip) {
      await C.tasks.doc(id).update(new FP('skip', String(week)), skip ? true : FV.delete());
      return tasksOut();
    },

    async saveGoal(g) {
      const name = String(g.name || '').trim().slice(0, 60);
      if (!name) throw new Error('Geen naam ingevuld');
      const subs = cleanSubs(g.subs);
      const target = round(Number(g.target) || subs.reduce((a, x) => a + x.amount, 0));
      const date = /^\d{4}-\d{2}$/.test(String(g.date || '')) ? String(g.date) : '';
      if (g.id) {
        // saldo wijzig je alleen via addDeposit, zodat elke wijziging in de spaarlog staat
        await C.goals.doc(g.id).update({ name, target, date, subs, updated: now_() });
      } else {
        const saved = round(g.saved);
        const ref = C.goals.doc();
        const batch = db.batch();
        batch.set(ref, { name, target, saved, date, subs, updated: now_(), created: now_() + ':' + Date.now() });
        if (saved) batch.set(C.slog.doc(), { at: now_(), t: Date.now(), goal: ref.id, name, change: saved, saved, by: me() });
        await batch.commit();
      }
      return savOut();
    },
    async addDeposit(id, amount) {
      const a = round(amount);
      if (a) {
        const ref = C.goals.doc(id);
        await db.runTransaction(async tx => {
          const d = await tx.get(ref); if (!d.exists) return;
          const nw = round((+d.data().saved || 0) + a);
          tx.update(ref, { saved: nw, updated: now_() });
          tx.set(C.slog.doc(), { at: now_(), t: Date.now(), goal: id, name: d.data().name, change: a, saved: nw, by: me() });
        });
      }
      return savOut();
    },
    async deleteGoal(id) { await C.goals.doc(id).delete(); return savOut(); },

    listen(cb) {
      const fail = e => { console.error(e); cb.err && cb.err(e); };
      C.tasks.onSnapshot(s => { T = docs(s); cb.tasks(tasksOut()); }, fail);
      C.log.onSnapshot(s => { L = docs(s); cb.tasks(tasksOut()); cb.log(logOut()); }, fail);
      C.goals.onSnapshot(s => { G = docs(s); cb.sav(savOut()); }, fail);
      C.slog.orderBy('t', 'desc').limit(60).onSnapshot(s => { S = docs(s); cb.sav(savOut()); }, fail);
    },

    /* eenmalige import uit de oude Sheet (zie import-instructie) */
    async importAll(data) {
      const ops = [];
      (data.tasks || []).forEach(t => ops.push([C.tasks.doc(t.id), { title: t.title, repeat: +t.repeat || 0, week: t.week, done: t.done || {}, skip: t.skip || {}, created: t.created || '' }]));
      (data.log || []).forEach((r, i) => ops.push([C.log.doc(), { at: r.at, t: Date.parse(r.at.replace(' ', 'T')) + i % 1000, task: r.id, title: r.title, by: r.by, week: r.week }]));
      (data.goals || []).forEach((g, i) => ops.push([C.goals.doc(g.id), { name: g.name, target: +g.target || 0, saved: +g.saved || 0, date: g.date || '', subs: g.subs || [], updated: g.updated || '', created: (g.updated || '') + ':' + i }]));
      (data.slog || []).forEach((r, i) => ops.push([C.slog.doc(), { at: r.at, t: Date.parse(r.at.replace(' ', 'T')) + i % 1000, goal: r.id, name: r.name, change: +r.change || 0, saved: +r.saved || 0, by: r.by }]));
      for (let i = 0; i < ops.length; i += 400) {
        const b = db.batch(); ops.slice(i, i + 400).forEach(([ref, v]) => b.set(ref, v)); await b.commit();
      }
      return ops.length;
    }
  };
  window.API = API;

  /* ---------- inloggen ---------- */
  const $ = s => document.querySelector(s);
  function show(msg, login, err, logout) {
    $('#auth').hidden = false; $('#authMsg').textContent = msg;
    $('#loginBtn').hidden = !login; $('#authErr').hidden = !err; $('#authErr').textContent = err || ''; $('#logoutBtn').hidden = !logout;
  }
  /* Inloggen via een volledige doorverwijzing naar Google en terug naar deze pagina.
     Geen pop-up en geen opslag bij een ander domein nodig, dus dit werkt ook in Safari
     en als app op het beginscherm. */
  const CLIENT_ID = '777570712490-uvm4rpl7d23qqng2ve60ccjrtktvaakm.apps.googleusercontent.com';
  const BACK = location.origin + location.pathname.replace(/index\.html$/, '');
  function login() {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem('hh-nonce', nonce); } catch (e) {}
    const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: BACK, response_type: 'id_token', scope: 'openid email profile', nonce, state: nonce, prompt: 'select_account' });
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q.toString());
  }
  (function finishLogin() {
    if (!location.hash || location.hash.indexOf('id_token=') < 0 && location.hash.indexOf('error=') < 0) return;
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', BACK);
    if (h.get('error')) { if (h.get('error') !== 'access_denied') setTimeout(() => show('Log in met je eigen Google-account.', true, 'Inloggen lukte niet (' + h.get('error') + ').'), 0); return; }
    let ok = true; try { ok = h.get('state') === sessionStorage.getItem('hh-nonce'); sessionStorage.removeItem('hh-nonce'); } catch (e) {}
    if (!ok) { setTimeout(() => show('Log in met je eigen Google-account.', true, 'Inloggen verlopen, probeer het opnieuw.'), 0); return; }
    show('Inloggen\u2026', false);
    auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(h.get('id_token')))
      .catch(e => show('Log in met je eigen Google-account.', true, 'Inloggen lukte niet (' + (e.code || e.message) + ').'));
  })();
  document.addEventListener('DOMContentLoaded', () => {
    $('#loginBtn').onclick = login;
    $('#logoutBtn').onclick = () => auth.signOut();
    $('#logout2').onclick = () => auth.signOut();
  });
  let started = false;
  auth.onAuthStateChanged(u => {
    if (!u) { if (started) location.reload(); else if ($('#authMsg').textContent.indexOf('Inloggen') !== 0) show('Log in met je eigen Google-account.', true); return; }
    if (!ALLOWED.includes(email()) || !u.emailVerified) { show('Deze planner is alleen voor Sjors en Dana. Je bent ingelogd als ' + email() + '.', false, '', true); return; }
    $('#auth').hidden = true;
    if (!started) { started = true; window.__authed = true; if (window.__startApp) window.__startApp(); }
  });

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
