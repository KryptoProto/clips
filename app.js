/* The video tracker. The list, the videos and the photos are kept in Google Drive, so every device shows the same. A small server holds the way in. */
{
  const SERVER = 'https://clips.page-gate.workers.dev', UP = 'https://www.googleapis.com/upload/drive/v3/files';
  const TRY = window.CLIPS_TRY; // Only the preview sets this. It stands in for the server.
  const STATES = { none: 'Not edited', editing: 'Editing', edited: 'Edited' }, SLOTS = { edited: 'Edited', raw: 'Unedited' };
  const $ = id => document.getElementById(id), apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let items = [], sets = [], inSet = '', drive = { ready: false, email: '' }, ticket = '', loaded = false, show = 'all', sort = 'new', find = '', space = null, bare = false, saving = 0, kind = 'all', picks = null, plans = null;
  try { bare = localStorage.getItem('clips-bare') === '1'; } catch { /* Pictures are shown. */ }

  // Everything on screen is made from text, never from HTML strings.
  const h = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked') n.checked = true;
      else n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...kids.flat(Infinity).filter(x => x != null && x !== false && x !== ''));
    return n;
  };
  const btn = (text, kind, onclick, more) => h('button', { type: 'button', class: `btn ${kind}`, onclick, ...more }, text);
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  // Browsers don't know every camera's raw photos, so the name decides for those.
  const PHOTO = /\.(jpe?g|png|heic|heif|webp|gif|tiff?|avif|dng|cr[23]|arw|nef|raf|orf|rw2)$/i;
  const kindOf = f => /^image\//.test(f.type || '') || (!/^video\//.test(f.type || '') && PHOTO.test(f.name)) ? 'photo' : 'video', isPhoto = v => v.kind === 'photo';
  // "2 videos", "1 photo" or "2 videos and 1 photo".
  const things = list => { const p = list.filter(isPhoto).length, v = list.length - p; return [(v || !p) && plural(v, 'video'), p && plural(p, 'photo')].filter(Boolean).join(' and '); };
  const setName = id => sets.find(s => s.id === id)?.name || '';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const day = d => { const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const size = b => b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
  const long = s => { const m = Math.floor(s / 60), h = Math.floor(m / 60); return `${h ? `${h}:${String(m % 60).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
  const get = id => items.find(v => v.id === id);

  // ---------- the server ----------
  const WHY = {
    offline: 'Couldn’t reach the server. Check your connection, then try again.', signed_out: 'You’re signed out. Reload the page to sign in.',
    connect: 'Connect your Google Drive first.', google: 'Google Drive didn’t answer. Try again in a minute.', file: 'That file isn’t in your Google Drive any more, or this site can’t open it.',
    kind: 'That file isn’t a video or a photo.', mixed: 'A video and a photo can’t share a place on the list. Add the photo on its own.', setup: 'Google Drive isn’t set up for this site yet.', full: 'The list is full.', trashed: 'Your list is in Google Drive’s trash. Restore “Video list.json” there, then try again.', damaged: 'Your list file in Google Drive was changed and can’t be read. Open its earlier versions in Google Drive and restore one.', missing: 'That was removed on another device.', noset: 'That set was removed on another device. Reload the page.', samename: 'You already have a set with that name.',
    planner: 'The Plan tab on your dashboard didn’t answer. Try again in a minute.', late: 'That took too long, or started on another device. Try again.', scope: 'Google Drive wasn’t allowed. Try again and tick its box.', account: 'That’s a different Google account. Disconnect the first one before you switch.',
  };
  class Trouble extends Error { constructor(why) { super(WHY[why] || 'That didn’t work. Try again in a minute.'); this.why = why; } }
  async function api(name, body) {
    if (TRY) return TRY.api(name, body || {});
    let r, j;
    try {
      const token = await Gate.token();
      if (!token) throw new Trouble('signed_out');
      r = await fetch(`${SERVER}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(60000) });
      j = await r.json();
    } catch (e) { throw e instanceof Trouble ? e : new Trouble('offline'); }
    if (!r.ok) throw new Trouble(j.error);
    return j;
  }
  const src = (kind, f) => TRY ? TRY.src(kind, f) : `${SERVER}/${kind}/${f.id}?t=${encodeURIComponent(ticket)}`;
  const put = v => { const at = items.findIndex(x => x.id === v.id); if (at < 0) items.push(v); else items[at] = v; };
  async function load() {
    let r;
    try { r = await api('load'); } catch (e) { if (e.why !== 'connect') throw e; r = await api('load'); } // Google ended the connection, so the page asks to connect again.
    const same = loaded && JSON.stringify([r.videos, r.sets, r.drive, r.plans || null]) === JSON.stringify([items, sets, drive, plans]);
    ticket = r.ticket;
    if (!same) { ({ videos: items, sets, drive } = r); plans = r.plans || null; loaded = true; draw(); }
  }
  // Shows a change at once, and puts it back if the server doesn't take it.
  async function change(v, set, said) {
    const was = Object.fromEntries(Object.keys(set).map(k => [k, v[k]]));
    put({ ...v, ...set }); draw(); saving++;
    try { put((await api('change', { id: v.id, set })).video); draw(); } catch (e) { const now = get(v.id); if (now) put({ ...now, ...was }); draw(); toast(`Not saved. ${e.message}`); return false; } finally { saving--; }
    if (said) toast(said, () => change(get(v.id) || v, was));
    return true;
  }

  let timer;
  function toast(text, undo, label = 'Undo') {
    clearTimeout(timer);
    const hide = () => $('toast').replaceChildren(), top = document.querySelector('dialog[open]') || document.body;
    top.append($('toast')); // A sheet covers the page, so the message goes inside it.
    $('toast').replaceChildren(h('div', null, h('span', null, text), undo && h('button', { type: 'button', onclick: async () => { hide(); try { await undo(); } catch (e) { toast(e.message); } } }, label)));
    timer = setTimeout(hide, undo ? 8000 : 5000);
  }

  // ---------- the Plan tab on the dashboard ----------
  // Where a video stands there. One that was posted by hand before is noted here instead.
  const when = p => { const [y, m, n] = p.date.split('-').map(Number), [a, b] = p.time.split(':').map(Number); return `${new Date(y, m - 1, n).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${a % 12 || 12}${b ? `:${String(b).padStart(2, '0')}` : ''} ${a < 12 ? 'AM' : 'PM'}`; };
  function stands(v) {
    const p = plans?.[v.id];
    if (p?.status === 'posted') return { is: 'posted', text: `Posted ${day(p.date)}`, link: p.link || v.link, post: p };
    if (p) return { is: 'planned', text: `${p.status === 'ready' ? 'Going out' : 'Drafted for'} ${when(p)}`, post: p };
    return v.posted || v.link ? { is: 'posted', text: v.posted ? `Posted ${day(v.posted)}` : 'Posted', link: v.link } : null;
  }
  const PLAN = 'https://vibe.alyxyeen.com/#plan';
  const toPlan = post => TRY?.open ? TRY.open(post) : window.open(post ? `${PLAN}-edit=${encodeURIComponent(post.id)}` : PLAN, '_blank', 'noopener');
  async function planIt(v) {
    const { post, had } = await api('plan', { id: v.id });
    plans = { ...plans, [v.id]: post }; draw();
    toast(had ? `It’s already drafted for ${when(post)}` : `Drafted for ${when(post)}`, () => toPlan(post), 'Open it');
  }
  // The line in a video's sheet that says where it stands, and plans it.
  function planRow(v) {
    const s = stands(v), row = h('div', { class: 'file plan' });
    const fill = () => { const s = stands(get(v.id) || v); row.replaceChildren(h('div', null, h('b', null, s ? s.text : 'Not planned yet'), h('span', null, !s ? 'This adds a draft to the next open day on your Plan tab.' : s.is === 'posted' ? s.link ? 'Its link on X is saved.' : 'Its link on X isn’t saved yet.' : s.post.status === 'ready' ? 'You get a reminder when it’s time.' : 'Check the draft, then set it ready.')),
      ...(!s ? [btn('Plan this post', '', e => working(e.currentTarget, async () => { await planIt(get(v.id) || v); fill(); }))] : [s.link && h('a', { class: 'btn quiet', href: s.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open on X'), s.post && btn('Open plan', 'quiet', () => toPlan(s.post))].filter(Boolean))); };
    fill();
    return s || v.state === 'edited' ? row : null;
  }

  // ---------- the list ----------
  const best = v => v.files.edited || v.files.raw;
  function flip(v) {
    const to = v.state === 'edited' ? 'none' : 'edited';
    change(v, { state: to }, to === 'edited' ? `${v.name} is edited` : `${v.name} is back to not edited`);
    document.querySelector(`[data-tick="${v.id}"]`)?.focus({ preventScroll: true });
  }
  function row(v) {
    const f = best(v), up = jobs.find(j => j.video === v.id && j.phase !== 'done'), on = picks?.has(v.id);
    const pick = () => { if (on) picks.delete(v.id); else picks.add(v.id); draw(); document.querySelector(`[data-tick="${v.id}"]`)?.focus({ preventScroll: true }); };
    return h('li', { class: (picks ? `choice${on ? ' on' : ''}` : v.state) + (f && !bare ? ' pic' : '') },
      h('button', { class: 'tick', 'data-tick': v.id, 'aria-label': picks ? `Select ${v.name}` : `${v.name}, edited`, 'aria-pressed': String(picks ? on : v.state === 'edited'), onclick: picks ? pick : () => flip(v) }, h('i')),
      h('button', { class: 'open', onclick: picks ? pick : () => openVideo(v) }, h('b', null, v.name),
        h('span', null, `${v.filmed ? `Filmed ${day(v.filmed)}` : 'No date'}${v.who ? ` with ${v.who}` : ''}`),
        up ? h('span', { class: 'up', 'data-up': v.id }, up.text()) : h('span', null, [!inSet && setName(v.set), f ? `${size(f.size)} in Google Drive` : v.where || 'No file yet'].filter(Boolean).join(', ')),
        stands(v) && h('span', { class: `stands ${stands(v).is}` }, stands(v).text)),
      f && !bare && h('button', { class: isPhoto(v) ? 'play still' : 'play', 'aria-label': `${isPhoto(v) ? 'See' : 'Watch'} ${v.name}`, onclick: () => watch(v) }, picture(f), f.secs > 0 && h('span', null, long(f.secs))));
  }
  const picture = f => h('img', { src: src('thumb', f), alt: '', loading: 'lazy', decoding: 'async', onerror: e => e.target.remove() });

  function draw() {
    if (!loaded) return;
    for (const e of document.querySelectorAll('.needs')) e.hidden = !drive.ready;
    if (!drive.ready) { $('count').textContent = 'Connect your Google Drive to see your list.'; $('bar').replaceChildren(); $('list').replaceChildren(); picks = null; drawPicks([]); return drawDrive(); }
    drawSets();
    // With one set showing, or only the photos, the numbers are for those.
    const mine = items.filter(v => (!inSet || (inSet === 'none' ? !v.set : v.set === inSet)) && (kind === 'all' || isPhoto(v) === (kind === 'photo'))), count = s => mine.filter(v => v.state === s).length;
    const all = mine.length, n = { edited: count('edited'), editing: count('editing'), none: count('none') };
    $('count').textContent = !all ? inSet ? 'Nothing in this set yet.' : 'Nothing here yet.' : n.edited === all ? `All ${all} are edited.` : `${n.edited} of ${all} edited. ${n.none ? `${n.none} not started` : 'None waiting to start'}${n.editing ? `, ${n.editing} being edited` : ''}.`;
    $('bar').replaceChildren(...['edited', 'editing'].filter(s => n[s]).map(s => { const i = h('i', { class: s }); i.style.width = `${n[s] / all * 100}%`; return i; }));
    $('filters').replaceChildren(...[['all', 'All', all], ['none', 'Not edited', n.none], ['editing', 'Editing', n.editing], ['edited', 'Edited', n.edited]].map(([k, t, c]) =>
      h('button', { type: 'button', id: `show-${k}`, 'aria-pressed': String(show === k), onclick: () => { show = k; draw(); $(`show-${k}`).focus({ preventScroll: true }); } }, h('b', null, String(c)), t)));

    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = mine.filter(v => (show === 'all' || v.state === show) && words.every(w => [v.name, v.who, v.caption, v.tag, setName(v.set), v.where, v.notes, v.filmed && day(v.filmed), ...Object.values(v.files).map(f => f.name)].join(' ').toLowerCase().includes(w)));
    // Videos with no date come last, whichever way the dates run.
    hits.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : !a.filmed || !b.filmed ? !a.filmed - !b.filmed : (sort === 'new' ? -1 : 1) * a.filmed.localeCompare(b.filmed));
    drawPicks(hits);
    const groups = [['editing', 'Editing now'], ['none', 'Not edited'], ['edited', 'Edited']].map(([s, t]) => [t, hits.filter(v => v.state === s)]).filter(([, vs]) => vs.length);
    $('list').replaceChildren(...groups.map(([t, vs]) => h('section', null, h('h2', null, t, ' ', h('span', null, String(vs.length))), h('ul', null, vs.map(row)))));
    if (!hits.length) $('list').append(h('div', { class: 'none' },
      h('p', null, !items.length ? 'Upload your first videos or photos, or paste a list of file names to add them all at once.' : words.length ? 'Nothing here matches that search.' : kind !== 'all' && show === 'all' ? `There are no ${kind}s here yet.` : inSet && show === 'all' ? 'This set is empty. Tap Add files to fill it.' : show === 'none' ? 'Everything has been started.' : `Nothing under ${STATES[show]} right now.`),
      items.length > 0 && btn('Show everything', 'quiet', () => { show = 'all'; inSet = ''; $('kind').value = kind = 'all'; find = $('find').value = ''; draw(); })));
    drawDrive();
  }
  // ---------- choosing several ----------
  function drawPicks(hits) {
    $('choose').textContent = picks ? 'Stop selecting' : 'Select';
    $('choose').hidden = !picks && !items.length;
    $('picks')?.remove();
    if (!picks) return;
    for (const id of picks) if (!get(id)) picks.delete(id);
    const all = hits.length > 0 && hits.every(v => picks.has(v.id));
    document.body.append(h('div', { id: 'picks', role: 'group', 'aria-label': 'Selected' }, h('b', { role: 'status' }, `${picks.size} selected`),
      btn(all ? 'None' : 'All', 'quiet', () => { picks = new Set(all ? [] : hits.map(v => v.id)); draw(); }), btn('Remove', 'bad', () => askRemove([...picks]), { disabled: !picks.size })));
  }
  // Removing takes the files out of Google Drive too. They wait in its trash for 30 days, and so does the place on the list.
  function askRemove(ids) {
    const vs = ids.map(get).filter(Boolean), files = vs.reduce((n, v) => n + Object.keys(v.files).length, 0), one = vs.length === 1;
    if (!vs.length) return;
    if (jobs.some(j => ids.includes(j.video) && j.phase !== 'done')) return toast(`${one ? 'It’s' : 'One of them is'} still uploading. Stop the upload first.`);
    const what = one ? vs[0].name : things(vs), kept = 'For 30 days you can bring it back under Recently removed. After that, Google deletes the file for good.';
    sure(`Remove ${what}?`, files ? one ? `It comes off your list, and ${files === 1 ? 'its file goes' : 'its 2 files go'} to the trash in your Google Drive. ${files === 1 ? kept : kept.replace('the file', 'the files')}` : `They come off your list, and their ${plural(files, 'file')} ${files === 1 ? 'goes' : 'go'} to the trash in your Google Drive. For 30 days you can bring them back under Recently removed. After that, Google deletes the files for good.`
      : `${one ? 'It comes' : 'They come'} off your list. For 30 days you can bring ${one ? 'it' : 'them'} back under Recently removed.`, 'Remove', async () => {
      const left = await drop(ids, true);
      picks = null; draw(); readSpace();
      if (left) toast(`Removed ${what}, but Google Drive didn’t take ${plural(left, 'file')} away.`, async () => { const n = await drop(ids, true); toast(n ? 'Google Drive still didn’t take it. You can delete it in Google Drive itself.' : 'Moved to the trash in Google Drive'); }, 'Try again');
      else toast(`Removed ${what}`, () => bringBack(ids));
    });
  }
  async function bringBack(ids) {
    let lost = 0;
    for (const id of ids) { const r = await api('restore', { id }); put(r.video); lost += r.lost || 0; draw(); }
    toast(lost ? `Back on your list, but ${plural(lost, 'file')} ${lost === 1 ? 'is' : 'are'} gone from Google Drive.` : 'Back on your list');
  }
  async function openGone() {
    const { gone } = await api('gone');
    raise('Recently removed', null, h('p', null, gone.length ? 'These can come back for 30 days after you remove them, with their files.' : 'Nothing was removed in the last 30 days.'),
      gone.length > 0 && h('div', { class: 'files' }, gone.map(g => h('div', { class: 'file' }, h('div', null, h('b', null, g.name), h('span', null, `${g.kind === 'photo' ? 'Photo' : 'Video'}, removed ${new Date(g.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`)),
        btn('Bring back', '', e => { const row = e.currentTarget.closest('.file'); working(e.currentTarget, async () => { await bringBack([g.id]); row.remove(); }); })))),
      h('div', { class: 'row' }, btn('Close', 'quiet', shut)));
  }

  function drawDrive() {
    $('drive').replaceChildren(h('h2', null, 'Google Drive'),
      ...(!drive.ready ? [h('p', null, 'Your list, videos and photos are kept in your own Google Drive, so your phone and computer always show the same thing. You connect it once, on one device. This site can only open files it made and files you pick.'), btn('Connect Google Drive', '', () => toGoogle())]
        : [h('p', null, `Connected${drive.email ? ` to ${drive.email}` : ''}. ${space ? `${size(space.used)} used${space.limit ? `, ${size(Math.max(0, space.limit - space.used))} free` : ''}.` : ''} Your list and uploads are in a private folder there${drive.folder ? ` called ${drive.folder}` : ''}.`),
          h('div', { class: 'row' }, btn('Recently removed', 'quiet', e => working(e.currentTarget, openGone)), btn('Disconnect', 'quiet', () => sure('Disconnect Google Drive?', 'This disconnects all your devices. Your list and files stay in your Google Drive, and come back here when you connect it again.', 'Disconnect', async () => { await api('drive-off'); items = []; sets = []; inSet = ''; drive = { ready: false, email: '' }; space = null; draw(); })))]),
      h('div', { class: 'row' }, btn(bare ? 'Show pictures' : 'Hide pictures', 'quiet', () => { bare = !bare; try { localStorage.setItem('clips-bare', bare ? '1' : ''); } catch { /* Kept until the page closes. */ } draw(); }), !TRY && btn('Sign out', 'quiet', () => { if (jobs.some(j => j.phase === 'go')) return toast('Wait for the upload to finish first.'); (window.gateSignOut || Gate.signOut)(); })));
  }
  const readSpace = () => api('space').then(r => { space = r; drawDrive(); }).catch(() => {});

  // ---------- sheets ----------
  let box = null;
  const shut = () => { if (!box) return; document.body.append($('toast')); for (const v of box.querySelectorAll('video')) { v.pause(); v.removeAttribute('src'); v.load(); } box.close(); box.remove(); box = null; };
  function raise(title, onsave, ...kids) {
    shut();
    box = h('dialog', { 'aria-labelledby': 'sheet-title', oncancel: e => { e.preventDefault(); shut(); } }, h('form', { onsubmit: e => { e.preventDefault(); onsave?.(e); } }, h('h2', { id: 'sheet-title', tabindex: -1 }, title), kids));
    document.body.append(box);
    box.showModal();
    if (matchMedia('(pointer:coarse)').matches) $('sheet-title').focus(); // Keeps the keyboard down until a field is tapped.
  }
  // Runs one save at a time, and leaves the sheet as it was if it fails.
  async function working(button, job) {
    if (button.disabled) return;
    button.disabled = true;
    try { await job(); } catch (e) { if (!(e instanceof Trouble)) console.error(e); toast(e instanceof Trouble ? e.message : new Trouble().message); } finally { button.disabled = false; }
  }
  function sure(title, text, action, job) {
    raise(title, e => working(e.submitter || box.querySelector('.btn'), async () => { await job(); shut(); }), h('p', null, text), h('div', { class: 'row' }, h('button', { class: 'btn' }, action), btn('Cancel', 'quiet', shut)));
  }
  const field = (d, key, label, o = {}) => h('div', { class: 'field' }, h('label', { for: `v-${key}` }, label),
    h(o.rows ? 'textarea' : 'input', { id: `v-${key}`, value: d[key], type: o.rows ? null : o.type || 'text', rows: o.rows, required: o.required, maxlength: o.type === 'date' ? null : o.most || 160, placeholder: o.placeholder, list: o.list && `l-${key}`, autocomplete: 'off', oninput: e => { d[key] = e.target.value; o.after?.(); } }),
    o.list && h('datalist', { id: `l-${key}` }, [...new Set(items.map(v => v[key]).filter(Boolean))].map(value => h('option', { value }))),
    o.hint && h('small', null, o.hint));
  const states = (d, label) => h('fieldset', null, h('legend', null, label), h('div', { class: 'state' }, Object.entries(STATES).map(([k, t]) =>
    h('label', null, h('input', { type: 'radio', name: 'state', value: k, checked: d.state === k, onchange: () => { d.state = k; } }), h('span', null, t)))));
  const FIELDS = ['name', 'state', 'filmed', 'who', 'set', 'where', 'notes'], MORE = ['caption', 'tag', 'release', 'posted', 'link'], RELEASES = { '': 'Not noted', need: 'Not on file yet', yes: 'On file' }, here = () => sets.some(s => s.id === inSet) ? inSet : '';

  // Only whether it's on file. The records themselves stay in the shoot planner.
  function releaseField(d) {
    const pick = h('select', { id: 'v-release', onchange: () => { d.release = pick.value; } }, Object.entries(RELEASES).map(([k, t]) => h('option', { value: k }, t)));
    pick.value = d.release;
    return h('div', { class: 'field' }, h('label', { for: 'v-release' }, 'Release from anyone else in it'), pick);
  }
  // Which set it belongs to. Choosing a new one makes it, and its folder, when the sheet is saved.
  function setField(d) {
    d.newSet = '';
    const box = field(d, 'newSet', 'Name of the new set', { most: 100 }), pick = h('select', { id: 'v-set', onchange: () => { d.set = pick.value; box.hidden = d.set !== 'new'; if (!box.hidden) $('v-newSet').focus(); } },
      h('option', { value: '' }, 'No set'), sorted().map(s => h('option', { value: s.id }, s.name)), h('option', { value: 'new' }, 'New set'));
    pick.value = d.set; box.hidden = d.set !== 'new';
    return h('div', { class: 'field' }, h('label', { for: 'v-set' }, 'Set'), pick, box);
  }
  const sorted = () => [...sets].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  async function madeSet(d) {
    if (d.set !== 'new') return true;
    if (!d.newSet.trim()) { $('v-newSet').focus(); return false; }
    const r = await api('set-add', { id: newId(), name: d.newSet });
    sets = r.sets; d.set = r.id;
    return true;
  }
  function openSet(s) { // Adds a set, or renames one.
    const d = { setname: s?.name || '' };
    raise(s ? 'Rename this set' : 'New set', e => working(e.submitter || box.querySelector('.save'), async () => {
      if (!d.setname.trim()) return $('v-setname').focus();
      const id = newId(), r = await api(s ? 'set-name' : 'set-add', { id: s?.id || id, name: d.setname });
      sets = r.sets; inSet = s?.id || r.id; show = 'all'; find = $('find').value = ''; shut(); draw(); toast(s ? 'Renamed' : `Made ${setName(inSet)} and its folder in Google Drive`);
    }), field(d, 'setname', 'Name', { required: true, most: 100 }), !s && h('p', { class: 'sub' }, 'It gets its own folder in your Google Drive. You can add videos and photos to it now or later.'),
    h('div', { class: 'row' }, h('button', { class: 'btn save' }, s ? 'Save' : 'Make set'), btn('Cancel', 'quiet', shut)));
  }
  function drawSets() {
    if (inSet && inSet !== 'none' && !sets.some(s => s.id === inSet)) inSet = '';
    const n = id => items.filter(v => v.set === id).length, loose = items.filter(v => !v.set).length;
    $('set').replaceChildren(h('option', { value: '' }, 'All sets'), ...sorted().map(s => h('option', { value: s.id }, `${s.name} (${n(s.id)})`)), ...(sets.length && loose ? [h('option', { value: 'none' }, `No set (${loose})`)] : []));
    if (inSet === 'none' && !(sets.length && loose)) inSet = '';
    $('set').value = inSet;
    const s = sets.find(x => x.id === inSet);
    $('about').hidden = !s;
    if (s) $('about').replaceChildren(h('h2', null, s.name), h('div', { class: 'row' }, btn('Add files', '', () => $('upload').click()), !TRY && s.folder && h('a', { class: 'btn quiet', href: `https://drive.google.com/drive/folders/${encodeURIComponent(s.folder)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open folder'), btn('Rename', 'quiet', () => openSet(s)),
      btn('Remove set', 'quiet', () => sure(`Remove ${s.name}?`, 'What’s in it stays on your list, and its folder and files stay in your Google Drive.', 'Remove set', async () => { sets = (await api('set-remove', { id: s.id })).sets; items = items.map(v => v.set === s.id ? { ...v, set: '' } : v); inSet = ''; draw(); }))));
  }

  function openVideo(v) {
    // What the post needs is only asked for once it's on the list, so adding many stays quick.
    const KEYS = v ? [...FIELDS, ...MORE] : FIELDS, d = v ? Object.fromEntries(KEYS.map(k => [k, v[k] || ''])) : { name: '', state: 'none', filmed: today(), who: '', set: here(), where: '', notes: '' };
    raise(v ? v.name : 'Add without a file', e => working(e.submitter || box.querySelector('.save'), async () => {
      d.name = d.name.trim();
      if (!d.name) return $('v-name').focus();
      if (!await madeSet(d)) return;
      if (v) {
        const now = get(v.id) || v, set = Object.fromEntries(KEYS.filter(k => d[k].trim() !== (v[k] || '')).map(k => [k, d[k].trim()])), was = Object.fromEntries(Object.keys(set).map(k => [k, now[k] || '']));
        if (d.tag.trim() && !/^@?\w{1,15}$/.test(d.tag.trim())) { $('v-tag').closest('details').open = true; $('v-tag').focus(); return toast('A name on X has only letters, numbers and _.'); }
        if (d.link.trim() && !/(?:x|twitter)\.com\/[\w/]+\/status\/\d+/i.test(d.link)) { $('v-link').closest('details').open = true; $('v-link').focus(); return toast('That isn’t a link to a post on X.'); }
        if (Object.keys(set).length) { const r = await api('change', { id: v.id, set }); put(r.video); shut(); draw(); toast(r.stayed ? 'Saved, but Google Drive couldn’t move its file to the new folder.' : 'Saved', () => change(get(v.id), was)); } else shut();
      } else {
        const x = { id: newId(), ...Object.fromEntries(FIELDS.map(k => [k, d[k]])) };
        (await api('add', { videos: [x] })).videos.forEach(put);
        show = 'all'; find = $('find').value = ''; shut(); draw(); toast(`Added ${x.name}`, () => drop([x.id]));
      }
    }),
    v && h('div', { class: 'files' }, planRow(v), Object.keys(SLOTS).map(slot => slotRow(v, slot))),
    states(d, 'Is it edited?'),
    field(d, 'name', 'Name', { required: true }),
    h('div', { class: 'pair' }, field(d, 'filmed', 'Filmed on', { type: 'date' }), field(d, 'who', 'Who else is in it', { list: true })),
    h('div', { class: 'pair' }, field(d, 'where', 'Where the original is', { list: true }), setField(d)),
    v && h('details', { class: 'post', open: v.state === 'edited' && !stands(v) }, h('summary', null, 'For the post'),
      field(d, 'caption', 'Caption', { rows: 3, most: 5000, hint: 'The Plan tab copies this into the draft.' }),
      h('div', { class: 'pair' }, field(d, 'tag', 'Who to tag on X', { placeholder: '@name', most: 16 }), releaseField(d)),
      h('div', { class: 'pair' }, field(d, 'posted', 'Already posted on', { type: 'date' }), field(d, 'link', 'Its link on X', { placeholder: 'Only if you posted it before', most: 300 }))),
    field(d, 'notes', 'Notes', { rows: 3, most: 4000 }),
    h('div', { class: 'row' }, h('button', { class: 'btn save' }, v ? 'Save' : 'Add it'), btn('Cancel', 'quiet', shut), !v && btn('Paste a list instead', 'quiet', () => openList())),
    v && h('div', { class: 'end' }, btn(`Remove this ${isPhoto(v) ? 'photo' : 'video'}`, 'bad', () => askRemove([v.id]))));
  }
  // With trash, their files go to Google Drive's trash too, a few at a time. Says how many files couldn't be moved.
  async function drop(ids, trash) {
    const step = trash ? 10 : 500;
    let left = 0;
    for (let i = 0; i < ids.length; i += step) { const some = ids.slice(i, i + step), r = await api('remove', { ids: some, trash }); left += r.left || 0; items = items.filter(v => !some.includes(v.id)); draw(); }
    return left;
  }

  function askUnlink(v, slot) {
    const f = v.files[slot], off = trash => e => working(e.currentTarget, async () => {
      const r = await api('detach', { id: v.id, slot, trash });
      put(r.video); draw(); openVideo(r.video); if (trash) readSpace();
      toast(!trash ? 'Unlinked. The file is still in your Google Drive.' : r.left ? 'Unlinked, but Google Drive didn’t take the file away. You can delete it in Google Drive itself.' : 'The file is in the trash in your Google Drive for 30 days');
    });
    raise('Remove this file?', null, h('p', null, `${f.name} is the ${SLOTS[slot].toLowerCase()} file of ${v.name}, which stays on your list.`),
      h('div', { class: 'row' }, btn('Move it to Google Drive’s trash', '', off(true)), btn('Only unlink it', 'quiet', off(false)), btn('Cancel', 'quiet', () => openVideo(get(v.id) || v))));
  }

  // One of its two files: the one from the camera and the finished one.
  function slotRow(v, slot) {
    const f = v.files[slot], up = jobs.find(j => j.video === v.id && j.slot === slot && j.phase !== 'done'), other = v.files[slot === 'raw' ? 'edited' : 'raw'];
    return h('div', { class: 'file' }, h('div', null, h('b', null, `${SLOTS[slot]} ${isPhoto(v) ? 'photo' : 'video'}`), h('span', up ? { 'data-up': v.id } : null, up ? up.text() : f ? `${f.name}, ${size(f.size)}` : 'No file yet')),
      up ? btn('Stop', 'quiet', () => { up.stop(); openVideo(get(v.id) || v); })
        : f ? [btn(isPhoto(v) ? 'See' : 'Watch', '', () => watch(v, slot)), btn('Remove', 'quiet', () => askUnlink(v, slot))]
          : [btn('Upload', '', async () => { const [file] = await pickFiles(false, other && kindOf(other)); if (file && other && kindOf(file) !== kindOf(other)) return toast(WHY.mixed); if (file) { start(v.id, slot, file); openVideo(get(v.id) || v); } }), btn('From Drive', 'quiet', () => toGoogle(true, { id: v.id, slot }))]);
  }

  function watch(v, slot = v.files.edited ? 'edited' : 'raw') {
    const f = v.files[slot], both = v.files.edited && v.files.raw, open = `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;
    const pretend = TRY && !src('watch', f), photo = isPhoto(v), wrong = h('div', { class: 'wrong', hidden: !pretend }, h('b', null, pretend ? `Your ${photo ? 'photo shows' : 'video plays'} here` : photo ? 'This photo can’t be shown here yet' : 'This one won’t play here'), h('p', null, photo && !pretend ? 'Google Drive can take a few minutes to get a new photo ready. You can open it in Google Drive now.' : pretend && photo ? 'This one is made up, so there’s nothing to show.' : pretend ? 'This one is made up, so there’s nothing to play. Upload one of yours to see how it looks.' : 'It may be a kind of video this browser can’t play, or Google Drive may be busy. Google Drive’s own player can often play it.'));
    const film = pretend ? null : photo ? h('img', { class: 'big', src: src('photo', f), alt: v.name, onerror: () => { film.hidden = true; wrong.hidden = false; } }) : h('video', { controls: true, playsinline: true, preload: 'metadata', autoplay: true, src: src('watch', f), onerror: () => { film.hidden = true; wrong.hidden = false; } });
    raise(v.name, null,
      both && h('div', { class: 'state two', role: 'group', 'aria-label': 'Which version' }, Object.entries(SLOTS).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === slot), onclick: () => watch(v, k) }, t))),
      film, wrong,
      h('div', { class: 'row' }, h('a', { class: 'btn quiet', href: TRY ? null : open, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Google Drive'), btn('Details', 'quiet', () => openVideo(get(v.id) || v)), btn('Close', 'quiet', shut)));
  }

  // ---------- many at once ----------
  const plain = name => name.trim().replace(/^.*[\\/]/, '').replace(/\.(mp4|mov|m4v|mkv|avi|mts|m2ts|webm|wmv|mxf|braw|3gp|mpg)$/i, '').replace(PHOTO, '').trim().slice(0, 160);
  // A date in the name (2025-08-14 or 20250814) becomes the filming date.
  function dated(name) {
    const m = name.match(/(?:^|\D)(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)/);
    return m && new Date(+m[1], +m[2] - 1, +m[3]).getDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }
  function readList(text) {
    const have = new Set(items.map(v => `${v.kind || 'video'} ${v.name}`.toLowerCase())), out = [];
    let twice = 0;
    for (const line of text.split(/\r?\n/)) {
      const name = plain(line), kind = kindOf({ name: line.trim() }), key = `${kind} ${name}`.toLowerCase();
      if (!name) continue;
      if (have.has(key)) { twice++; continue; }
      have.add(key); out.push({ name, kind });
    }
    return { out, twice };
  }
  const blank = (name, state, more) => ({ id: newId(), kind: 'video', name, state, filmed: dated(name), who: '', set: '', where: '', notes: '', ...more });
  async function addAll(list) { for (let i = 0; i < list.length; i += 500) (await api('add', { videos: list.slice(i, i + 500) })).videos.forEach(put); }
  function openList() {
    const d = { text: '', state: 'none', set: here(), where: '' }, found = h('p', { class: 'found', role: 'status' });
    const look = () => { const { out, twice } = readList(d.text); found.textContent = d.text.trim() ? `${things(out)} to add${twice ? `, ${twice} already on your list` : ''}.` : ''; };
    raise('Paste a list', e => working(e.submitter || box.querySelector('.save'), async () => {
      const { out } = readList(d.text);
      if (!out.length) { found.textContent = d.text.trim() ? 'Everything in that list is already here.' : 'Paste at least one name first.'; return $('v-text').focus(); }
      if (!await madeSet(d)) return;
      const add = out.map(x => blank(x.name, d.state, { kind: x.kind, set: d.set, where: d.where.trim() }));
      await addAll(add); show = 'all'; find = $('find').value = '';
      shut(); draw(); toast(`Added ${things(add)}`, () => drop(add.map(x => x.id)));
    }),
    field(d, 'text', 'One video or photo per line', { rows: 6, most: 200000, after: look, placeholder: 'couch 2025-08-14.mp4\nbeach house part 1.mov', hint: 'File names work. A date in the name is filled in for you.' }), found,
    states(d, 'Are these edited?'),
    h('div', { class: 'pair' }, setField(d), field(d, 'where', 'Where the originals are', { list: true })),
    h('div', { class: 'row' }, h('button', { class: 'btn save' }, 'Add them'), btn('Cancel', 'quiet', shut)));
  }

  // Asks whether they're edited, then puts each on the list. A name that's already there without that file gets the file instead of a second row.
  function sortOut(title, action, files, use) {
    const d = { state: 'none', set: here() };
    raise(title, e => working(e.submitter || box.querySelector('.save'), async () => {
      if (!await madeSet(d)) return;
      const slot = d.state === 'edited' ? 'edited' : 'raw', taken = new Set(), add = [];
      const to = files.map(f => {
        const kind = kindOf(f), name = plain(f.name) || `Untitled ${kind}`, had = items.find(v => (v.kind || 'video') === kind && v.name.toLowerCase() === name.toLowerCase() && (!d.set || !v.set || v.set === d.set) && !v.files[slot] && !taken.has(v.id) && !jobs.some(j => j.video === v.id && j.slot === slot && j.phase !== 'done'));
        const v = had || blank(name, d.state, { kind, set: d.set }); taken.add(v.id); if (!had) add.push(v); return v.id;
      });
      for (const id of to) { const v = get(id); if (v && d.set && !v.set) put((await api('change', { id, set: { set: d.set } })).video); }
      if (add.length) await addAll(add);
      shut(); show = 'all'; $('kind').value = kind = 'all'; find = $('find').value = ''; draw(); await use(to, slot);
    }), h('ul', { class: 'names' }, files.slice(0, 6).map(f => h('li', null, f.name)), files.length > 6 && h('li', null, `and ${files.length - 6} more`)),
    states(d, files.length === 1 ? 'Is it edited?' : 'Are these edited?'), setField(d), h('div', { class: 'row' }, h('button', { class: 'btn save' }, action), btn('Cancel', 'quiet', shut)));
  }

  // ---------- Google Drive ----------
  async function toGoogle(pick, wait) {
    if (jobs.some(j => j.phase === 'go')) return toast('Wait for the upload to finish first.');
    try { const { url } = await api('drive-start', { pick: !!pick, wait }); if (url) location.assign(url); } catch (e) { toast(e.message); }
  }
  async function fromGoogle() {
    const p = new URLSearchParams(location.search);
    if (!p.has('state') || !(p.has('code') || p.has('error'))) return;
    history.replaceState(null, '', location.pathname);
    if (p.has('error')) return toast('Google Drive wasn’t connected, because Google’s page was closed.');
    try {
      const r = await api('drive-finish', { code: p.get('code'), state: p.get('state'), picked: (p.get('picked_file_ids') || '').split(',').filter(Boolean) });
      await load(); readSpace();
      if (!r.pick) return toast('Google Drive is connected');
      if (!r.files.length) return toast(r.skipped ? 'Only videos and photos can be added here.' : 'Nothing was picked.');
      if (r.wait) { const { video } = await api('attach', { ...r.wait, file: r.files[0].id }); put(video); draw(); return toast(`Linked to ${video.name}`); }
      const all = things(r.files.map(f => ({ kind: kindOf(f) })));
      sortOut(`Add ${all} from Google Drive`, 'Add to list', r.files, async (ids, slot) => {
        for (const [i, id] of ids.entries()) { put((await api('attach', { id, slot, file: r.files[i].id })).video); draw(); }
        toast(`Added ${all}`);
      });
    } catch (e) { toast(e.message); }
  }

  // The input has to be on the page: iPhone Safari can drop one that isn't and never report the choice.
  const pickFiles = (many, only) => new Promise(done => {
    const end = f => { i.remove(); done(f.filter(x => x.size > 0)); };
    const i = h('input', { type: 'file', accept: [only !== 'photo' && 'video/*,.mov,.mp4,.m4v,.mkv,.avi,.mts', only !== 'video' && 'image/*,.dng,.cr2,.cr3,.arw,.nef,.raf,.orf,.rw2'].filter(Boolean).join(), multiple: many, class: 'away', tabindex: -1, 'aria-hidden': 'true', onchange: () => end([...i.files]), oncancel: () => end([]) });
    document.body.append(i); i.click();
  });

  // ---------- uploads ----------
  // Each file goes straight from this device to Google Drive in pieces, one at a time. After a lost connection it carries on from the last piece.
  const PIECE = 16 * 2 ** 20, KEPT = 'clips-uploads', jobs = [], wait = ms => new Promise(f => setTimeout(f, ms));
  const kept = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {}; } catch { return {}; } };
  const keep = (key, v) => { try { const all = kept(); if (v) all[key] = v; else delete all[key]; for (const [k, x] of Object.entries(all)) if (Date.now() - x.at > 6 * 864e5) delete all[k]; localStorage.setItem(KEPT, JSON.stringify(all)); } catch { /* It starts again next time. */ } };
  let pass = null, awake = null, going = false;
  async function drivePass(slot, video) { const set = get(video)?.set || '', key = slot + set; if (!pass || pass.until < Date.now() || pass.key !== key) { const r = await api('upload', { slot, set }); pass = { ...r, key, until: Date.now() + r.seconds * 1000 }; } return pass; }
  const send = async (job, url, o) => fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + (await drivePass(job.slot, job.video)).token }, signal: AbortSignal.any?.([job.halt.signal, AbortSignal.timeout(o.body ? 600000 : 60000)]) || job.halt.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
  const next = (r, or) => { const m = /-(\d+)$/.exec(r.headers.get('Range') || ''); return m ? +m[1] + 1 : or; };

  function start(video, slot, file) {
    const job = { video, slot, file, sent: 0, phase: 'wait', halt: new AbortController(), note: '', key: `${file.name}|${file.size}|${file.lastModified}|${slot}`,
      text() { return this.note || (this.phase === 'wait' ? 'Waiting to upload' : `Uploading, ${Math.floor(this.sent / this.file.size * 100)}% of ${size(this.file.size)}`); },
      stop() { this.halt.abort(); keep(this.key, null); this.phase = 'done'; draw(); } };
    jobs.push(job); draw(); run();
  }
  const tell = job => { for (const e of document.querySelectorAll(`[data-up="${job.video}"]`)) e.textContent = job.text(); };
  async function run() {
    if (going) return;
    going = true;
    try { awake = await navigator.wakeLock?.request('screen'); } catch { /* The screen may lock, and the upload waits. */ }
    for (let job; (job = jobs.find(j => j.phase === 'wait'));) {
      job.phase = 'go'; tell(job);
      try {
        const id = TRY ? await TRY.upload(job, () => tell(job)) : await upload(job);
        if (job.phase === 'done') continue;
        put((await again(job, () => api('attach', { id: job.video, slot: job.slot, file: id }))).video);
        keep(job.key, null); job.phase = 'done'; draw(); toast(`Uploaded ${get(job.video)?.name || job.file.name}`);
        if (box?.querySelector(`[data-up="${job.video}"]`)) openVideo(get(job.video));
      } catch (e) {
        if (job.phase === 'done') continue; // It was stopped.
        job.phase = 'done'; draw(); console.error(e);
        toast(e.name === 'NotReadableError' ? `This device can’t read ${job.file.name} any more. Choose it again to carry on.` : e instanceof Trouble ? `${job.file.name} didn’t upload. ${e.message}` : `${job.file.name} didn’t upload. Choose it again to carry on where it stopped.`);
      }
    }
    going = false; awake?.release().catch(() => {}); awake = null;
    readSpace();
  }
  // Keeps trying through a lost connection, for as long as the page stays open.
  async function again(job, act) {
    for (let n = 0; ; n++) {
      try { return await act(); } catch (e) {
        if (job.halt.signal.aborted || e.name === 'NotReadableError' || (e instanceof Trouble && !['offline', 'google'].includes(e.why)) || n > 60) throw e;
        job.note = navigator.onLine === false ? 'Waiting for a connection' : 'Trying again'; tell(job);
        await wait(Math.min(30000, 1500 * 2 ** Math.min(n, 5))); job.note = '';
      }
    }
  }
  const full = async r => { const why = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason; return why === 'storageQuotaExceeded' ? Object.assign(new Trouble(), { message: 'Your Google Drive is full.' }) : new Trouble(r.status >= 500 || r.status === 429 || /ateLimit/.test(why) ? 'google' : ''); };
  async function upload(job) {
    const { file } = job, had = kept()[job.key];
    let url = had?.url, id = '';
    const ask = () => again(job, async () => { // How much of it does Drive have already?
      const r = await send(job, url, { method: 'PUT', headers: { 'Content-Range': `bytes */${file.size}` } });
      if (r.ok) { id = (await r.json()).id; return file.size; }
      if (r.status === 308) return next(r, 0);
      if (r.status === 401) pass = null;
      if (r.status === 429 || r.status >= 500 || r.status === 401) throw new Trouble('google');
      return -1;
    });
    if (url) { job.sent = await ask(); if (job.sent < 0) { url = ''; keep(job.key, null); } }
    if (!url) url = await again(job, async () => {
      const type = file.type || (kindOf(file) === 'photo' ? '' : 'video/mp4'), p = await drivePass(job.slot, job.video);
      const r = await send(job, `${UP}?uploadType=resumable&fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(type && { 'X-Upload-Content-Type': type }), 'X-Upload-Content-Length': String(file.size) }, body: JSON.stringify({ name: file.name, ...(type && { mimeType: type }), parents: [p.folder] }) });
      if (r.status === 401) { pass = null; throw new Trouble('google'); }
      const to = r.headers.get('Location');
      if (!r.ok || !to?.startsWith('https://www.googleapis.com/upload/')) throw await full(r);
      job.sent = 0; keep(job.key, { url: to, at: Date.now() });
      return to;
    });
    tell(job);
    while (!id) {
      const from = job.sent, end = Math.min(from + PIECE, file.size);
      await again(job, async () => {
        let r;
        try { r = await send(job, url, { method: 'PUT', headers: { 'Content-Range': `bytes ${from}-${end - 1}/${file.size}` }, body: file.slice(from, end) }); }
        catch (e) { if (e.name === 'NotReadableError' || job.halt.signal.aborted) throw e; const at = await ask(); if (at < 0) throw new Trouble(); if (at <= from) throw new Trouble('offline'); job.sent = at; return; } // With nothing gained, it waits before the next try.
        if (r.ok) { id = (await r.json()).id; job.sent = file.size; return; }
        if (r.status === 308) { job.sent = next(r, end); return; }
        if (r.status === 401) pass = null;
        if (r.status === 404 || r.status === 410) { keep(job.key, null); throw new Trouble(); }
        throw await full(r);
      });
      tell(job);
    }
    return id;
  }
  addEventListener('beforeunload', e => { if (going) e.preventDefault(); });

  // ---------- the page ----------
  $('upload').onclick = async () => {
    const files = await pickFiles(true);
    if (files.length) sortOut(`Upload ${things(files.map(f => ({ kind: kindOf(f) })))}`, 'Upload', files, async (ids, slot) => { ids.forEach((id, i) => start(id, slot, files[i])); toast('Keep this page open until it’s done.'); });
  };
  $('pick').onclick = () => toGoogle(true);
  $('add').onclick = () => openVideo();
  $('newset').onclick = () => openSet();
  $('set').onchange = e => { inSet = e.target.value; draw(); };
  $('sort').after(h('select', { id: 'kind', 'aria-label': 'Show videos or photos', onchange: e => { kind = e.target.value; draw(); } }, h('option', { value: 'all' }, 'Videos and photos'), h('option', { value: 'video' }, 'Videos'), h('option', { value: 'photo' }, 'Photos')),
    btn('Select', 'quiet', () => { picks = picks ? null : new Set(); draw(); }, { id: 'choose' }));
  $('tip').hidden = !apple;
  $('find').oninput = e => { find = e.target.value; draw(); };
  $('sort').onchange = e => { sort = e.target.value; draw(); };
  // Catches up with your other devices when you come back to the page, and every minute while it's open.
  let last = Date.now();
  const fresh = () => { if (document.hidden || box || saving || going || !loaded || Date.now() - last < 30000) return; last = Date.now(); load().catch(() => {}); };
  if (!TRY) setInterval(fresh, 60000);
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    if (going) try { awake = await navigator.wakeLock?.request('screen'); } catch { /* As above. */ }
    fresh();
  });
  window.beforeUpdate = () => { if (going) throw new Error('An upload is under way'); };

  async function begin() {
    try { await load(); } catch (e) { $('count').textContent = e.message; $('list').replaceChildren(btn('Try again', '', begin)); return; }
    if (drive.ready) readSpace();
    if (!TRY) await fromGoogle();
  }
  const menu = document.querySelector('meta[name="site-list"]')?.content;
  if (menu && !TRY) {
    document.cookie = `tabs=${encodeURIComponent(menu)}; domain=alyxyeen.com; path=/; max-age=604800; secure; samesite=lax`;
    document.head.append(h('script', { src: 'https://vibe.alyxyeen.com/tabs.js' }));
  }
  begin();
}
