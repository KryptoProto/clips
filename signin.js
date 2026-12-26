/* The sign-in page. After the shared sign-in it asks the server for the real page and writes it in. */
window.SITE_UPDATE = { files: ['app.js', 'style.css', 'signin.js', 'signin.css'], page: 'clips' };
if (/(^|; )tabs=./.test(document.cookie)) { const s = document.createElement('script'); s.src = 'https://vibe.alyxyeen.com/tabs.js'; document.head.append(s); }
(() => {
  const PAGE = 'https://page-gate.page-gate.workers.dev/page/clips';
  const $ = id => document.getElementById(id), f = $('f'), go = $('go');
  let timer = 0;
  const say = text => { $('msg').textContent = text; };
  const ask = text => { $('wait').hidden = true; $('card').hidden = false; if (text !== undefined) say(text); };
  // Signed out: drop the site menu too, if it's still there.
  function signedOut() { document.cookie = 'tabs=; domain=alyxyeen.com; path=/; max-age=0; secure'; document.querySelectorAll('site-tabs').forEach(bar => bar.remove()); }
  // Signed in, but the page didn't arrive: say so instead of asking for a password.
  const stuck = text => { $('card').hidden = true; $('wait').textContent = text; $('wait').hidden = false; };
  function left(s) { if (s >= 3600) { const m = Math.ceil(s / 60); return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; } return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`; }
  function hold(seconds, banned) {
    clearInterval(timer);
    const end = Date.now() + seconds * 1000;
    go.disabled = true;
    const tick = () => { const s = Math.ceil((end - Date.now()) / 1000); if (s <= 0) { clearInterval(timer); go.disabled = false; return say(''); } say(`Too many tries. ${banned ? 'Blocked for' : 'Try again in'} ${left(s)}.`); };
    tick(); timer = setInterval(tick, 1000);
  }
  async function open(token) {
    let reply, html;
    try { reply = await fetch(PAGE, { headers: { Authorization: 'Bearer ' + token } }); html = await reply.text(); } catch { return stuck('Couldn’t reach the server. Check your connection, then reload.'); }
    if (reply.status === 401) { await Gate.signOut(token); signedOut(); return ask(''); }
    if (!reply.ok) return stuck('The page couldn’t load right now. Reload in a minute.');
    clearInterval(timer);
    // The page's own sign-out button calls this. The random value shows the next load that the button was pressed.
    window.gateSignOut = async () => {
      try { const once = crypto.randomUUID(); sessionStorage.setItem('signout', once); location.replace(`${location.pathname}?signout=${once}`); }
      catch { await Gate.signOut(); location.replace(location.pathname); }
    };
    // This page's stamp goes away when the real page is written in, so the update check reads it here.
    window.SHELL_VERSION = document.querySelector('meta[name="site-version"]').content;
    document.open(); document.write(html); document.close();
  }
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true; say('Checking');
    let data;
    try { data = await Gate.login($('u').value.trim(), $('p').value); } catch { go.disabled = false; return say('Couldn’t reach the server. Check your connection.'); }
    $('p').value = ''; go.disabled = false;
    if (data.token) await open(data.token);
    else if (data.error === 'wrong') say(`Wrong username or password. ${data.triesLeft} ${data.triesLeft === 1 ? 'try' : 'tries'} left.`);
    else if (data.error === 'locked' || data.error === 'banned') hold(data.retryAfter, data.error === 'banned');
    else say('Something went wrong. Try again.');
  });
  (async () => {
    // A link can say ?signout too, so sign out only with the value the button kept. It works once.
    let once = null;
    try { once = sessionStorage.getItem('signout'); sessionStorage.removeItem('signout'); } catch { /* Storage is off. */ }
    if (once && location.search === `?signout=${once}`) { await Gate.signOut(); signedOut(); history.replaceState(null, '', location.pathname); return ask(); }
    if (/^\?signout(=|$)/.test(location.search)) history.replaceState(null, '', location.pathname);
    const token = await Gate.token();
    if (token) await open(token); else { signedOut(); ask(); }
  })();
})();
