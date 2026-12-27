/**
 * The whole admin page in one answer: no other files, no outside requests. It holds no data;
 * the script fetches that and puts it into the page as text only, never as HTML.
 * The script avoids backticks and dollar-brace, because it lives in a template string.
 */
export function adminPage(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Server admin</title>
<link rel="icon" href="data:,">
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><span class="flagmark" aria-hidden="true"></span><strong id="brand">Server admin</strong><button id="signout" class="plain" type="button" hidden>Sign out</button></header>
<nav id="nav" aria-label="Admin" hidden></nav>
<main id="main" tabindex="-1"><noscript>This page needs JavaScript.</noscript></main>
<div id="status" role="status" aria-live="polite"></div>
<dialog id="dialog" aria-labelledby="dialog-title"></dialog>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>
`
}

// Colours from docs/_includes/style.css.
const STYLE = String.raw`
:root {
  color-scheme: light dark;
  --madder: #d8452e; --marigold: #f4b22b; --grass: #4e9a57; --sky: #63b4cf; --bone: #fbf3df;
  --bg: #fbfefe; --panel: #eaf4f4; --ink: #12303d; --soft: #456470; --line: #d2e3e4; --edge: #6d8993; --link: #0b6480; --mark: #b5321d;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0b2733; --panel: #143c4c; --ink: #e6f1ef; --soft: #a3c0c6; --line: #29566a; --edge: #7fa3ae; --link: #85d3ea; --mark: #ff9b80; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 1rem/1.55 "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", system-ui, sans-serif; }
a { color: var(--link); text-underline-offset: .18em; }
:focus-visible { outline: 3px solid var(--marigold); outline-offset: 2px; border-radius: 3px; }
main:focus { outline: none; }
.skip { position: absolute; left: -999px; z-index: 9; background: var(--bone); color: #12303d; padding: .5rem 1rem; }
.skip:focus { left: 1rem; top: .5rem; }
h1, h2, h3 { line-height: 1.2; text-wrap: balance; }
h1 { font-size: 1.9rem; font-weight: 800; letter-spacing: -.02em; margin: 0 0 1rem; }
h2 { font-size: 1.3rem; margin: 2.4rem 0 .6rem; }
h3 { font-size: 1.05rem; margin: 1.6rem 0 .3rem; }
p { margin: 0 0 .8rem; max-width: 42rem; }
.soft, .help { color: var(--soft); }
.help { font-size: .93rem; margin: .15rem 0 .4rem; }
code { font: .9em ui-monospace, Consolas, monospace; background: var(--panel); padding: .1em .3em; border-radius: 3px; overflow-wrap: anywhere; }
pre { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .8rem 1rem; overflow-x: auto; }
pre code { background: none; padding: 0; overflow-wrap: normal; }

.top { display: flex; align-items: center; gap: .6rem; min-height: 3.6rem; padding: 0 clamp(1rem, 3vw, 1.5rem); border-bottom: 1px solid var(--line); }
.top strong { font-size: 1.1rem; margin-right: auto; overflow-wrap: anywhere; }
.flagmark { width: 1.05rem; height: 1.5rem; background: var(--madder); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%); }
nav { display: flex; gap: .2rem; overflow-x: auto; padding: .4rem clamp(.6rem, 3vw, 1rem); border-bottom: 1px solid var(--line); }
nav a { flex: none; padding: .55rem .8rem; border-radius: 6px; color: var(--soft); text-decoration: none; }
nav a:hover { background: var(--panel); color: var(--ink); }
nav a[aria-current] { background: var(--panel); color: var(--mark); font-weight: 700; }
main { max-width: 62rem; padding: 1.6rem clamp(1rem, 3vw, 2.5rem) 7rem; }
@media (min-width: 56rem) {
  body { display: grid; grid-template: auto 1fr / 13rem minmax(0, 1fr); min-height: 100vh; }
  .top { grid-column: 1 / -1; }
  nav { flex-direction: column; border: 0; border-right: 1px solid var(--line); padding: 1.2rem .8rem; }
  main { grid-column: 2; width: 100%; }
  body:not(.in) main { grid-column: 1 / -1; margin: 0 auto; max-width: 34rem; }
}

button, input, select { font: inherit; color: inherit; }
button { min-height: 2.6rem; padding: .4rem 1rem; border: 1px solid var(--edge); border-radius: 5px; background: var(--bg); font-weight: 650; cursor: pointer; }
button:hover { background: var(--panel); }
button.main { background: var(--marigold); border-color: var(--marigold); color: #12303d; }
button.main:hover { filter: brightness(1.07); }
button.danger { color: var(--mark); border-color: currentColor; }
button.plain { border-color: transparent; background: none; color: var(--link); padding: .4rem .6rem; }
button:disabled { opacity: .55; cursor: default; }
input:not([type=checkbox], [type=radio]), select { min-height: 2.6rem; width: 100%; max-width: 24rem; padding: .4rem .6rem; border: 1px solid var(--edge); border-radius: 5px; background: var(--bg); }
input[type=number] { max-width: 10rem; }
input[type=checkbox], input[type=radio] { width: 1.25rem; height: 1.25rem; margin: 0; flex: none; accent-color: var(--link); }
label, legend { font-weight: 650; }
.field > label { display: block; margin-bottom: .2rem; }
.check { display: flex; gap: .6rem; align-items: center; }
label.check.top-line { display: flex; gap: .6rem; align-items: flex-start; margin: .5rem 0; } .check.top-line .help { margin: 0; font-weight: 400; display: block; }
.field { margin: 1rem 0; }
.row { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin: .8rem 0; }
.row input { flex: 1 1 12rem; }
.acts { display: flex; flex-wrap: wrap; gap: .4rem; }
fieldset.field { border: 1px solid var(--line); border-radius: 6px; padding: .2rem 1rem .5rem; max-width: 44rem; }
.error { color: var(--mark); font-weight: 650; margin: .3rem 0; }
input[aria-invalid=true], select[aria-invalid=true] { border: 2px solid var(--mark); }

.note { border: 1px solid var(--line); border-radius: 6px; padding: .8rem 1rem; margin: 1rem 0; background: color-mix(in srgb, var(--marigold) 14%, var(--bg)); }
.note p:last-child, .note ul { margin: 0; } .note ul { padding-left: 1.2rem; } .note li + li { margin-top: .3rem; }
.good { color: color-mix(in srgb, var(--grass) 65%, var(--ink)); font-weight: 650; }
.bad { color: var(--mark); font-weight: 650; }

dl { display: grid; grid-template-columns: minmax(8rem, 13rem) 1fr; margin: 0; max-width: 46rem; }
dt, dd { margin: 0; padding: .5rem 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; } dt { color: var(--soft); padding-right: 1rem; }
table { width: 100%; border-collapse: collapse; margin: .8rem 0; font-variant-numeric: tabular-nums; }
th, td { text-align: left; vertical-align: top; padding: .55rem 1rem .55rem 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
th { border-bottom: 2px solid var(--ink); overflow-wrap: normal; } td small { display: block; color: var(--soft); font-size: .9rem; } td button { margin: -.2rem 0; }
.num { text-align: right; }
.manage { background: var(--panel); border-radius: 6px; padding: .4rem 1rem 1rem; }
@media (max-width: 44rem) {
  table, tbody, tr, td { display: block; } thead { position: absolute; clip-path: inset(50%); height: 1px; overflow: hidden; }
  tr { border-bottom: 1px solid var(--line); padding: .6rem 0; } td { border: 0; padding: .12rem 0; }
  td[data-label] { display: grid; grid-template-columns: 7.5rem 1fr; gap: .6rem; } td[data-label]::before { content: attr(data-label); color: var(--soft); }
  td:empty { display: none; } .num { text-align: left; } td button { margin: .4rem 0; }
}

.rope { display: flex; flex-wrap: wrap; gap: .5rem .4rem; border-top: 3px solid var(--edge); margin: 1rem 0 .6rem; }
.rope button { width: 2.7rem; min-height: 3.6rem; padding: .3rem 0 1.1rem; border: 0; border-radius: 0; font-weight: 800; font-size: 1.1rem; color: #12303d; background: var(--sky); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%); }
.rope .now { background: var(--marigold); } .rope .next { background: var(--line); color: var(--soft); }
.rope button[aria-pressed=true] { box-shadow: inset 0 -100vh 0 var(--madder); color: #fff; background: var(--madder); }
.rope button:focus-visible { outline: none; box-shadow: inset 0 0 0 4px var(--ink); }

.savebar { position: fixed; inset: auto 0 0; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: .7rem; padding: .7rem clamp(1rem, 3vw, 2rem); background: var(--panel); border-top: 1px solid var(--edge); z-index: 3; }
.savebar span { margin-right: auto; font-weight: 650; }
#status { position: fixed; left: 50%; top: 4.2rem; transform: translateX(-50%); z-index: 5; width: max-content; max-width: calc(100vw - 2rem); }
#status p { margin: 0; padding: .7rem 1.1rem; border-radius: 6px; background: var(--ink); color: var(--bg); font-weight: 650; }
dialog { width: min(32rem, calc(100vw - 2rem)); border: 1px solid var(--edge); border-radius: 8px; padding: 1.3rem 1.4rem; background: var(--bg); color: var(--ink); }
dialog::backdrop { background: rgb(8 40 54 / .55); } dialog h2 { margin: 0 0 .6rem; } dialog .row { justify-content: flex-end; margin-bottom: 0; }
dialog ul { padding-left: 1.2rem; max-height: 40vh; overflow: auto; }
`

const SCRIPT = String.raw`
'use strict'
const byId = id => document.getElementById(id)
const main = byId('main'), dialog = byId('dialog')
let csrf = null, drafts = {}, giftFor = '', messageTimer = 0, loading = 0

// ---- Building the page. Strings always become text, so names from players cannot add HTML.
function h(tag, props, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'value') node.value = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children.flat(9).filter(c => c !== null && c !== undefined && c !== false))
  return node
}
const button = (label, onclick, kind) => h('button', { type: 'button', class: kind || null, onclick }, label)
const number = n => Number(n).toLocaleString('en')
const plural = (n, one, many) => number(n) + ' ' + (Number(n) === 1 ? one : many)
const when = t => t ? new Date(t * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never'
const playerName = p => p.name || 'No name yet'
const refresh = () => show(false)

function say(message) {
  byId('status').replaceChildren(h('p', {}, message))
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => byId('status').replaceChildren(), 6000)
}

function table(headings, rows, empty) {
  if (!rows.length) return h('p', { class: 'soft' }, empty)
  const names = headings.map(t => typeof t === 'string' ? { text: t } : t)
  return h('table', {}, h('thead', {}, h('tr', {}, names.map(n => h('th', { scope: 'col', class: n.num ? 'num' : null }, n.text)))),
    h('tbody', {}, rows.map(cells => h('tr', {}, cells.map((cell, i) => h('td', { 'data-label': i && names[i].text ? names[i].text : null, class: names[i].num ? 'num' : null }, cell === null ? null : h('div', {}, cell)))))))
}

function pages(data, go) {
  if (data.total <= data.size) return null
  return h('div', { class: 'row' }, h('span', { class: 'soft' }, 'Page ' + (data.page + 1) + ' of ' + Math.ceil(data.total / data.size)),
    data.page > 0 && button('Previous page', () => go(data.page - 1)), (data.page + 1) * data.size < data.total && button('Next page', () => go(data.page + 1)))
}

/** Asks before something that cannot be undone. Calls run() only after the button in the dialog. */
function ask(title, content, label, run, options) {
  const { danger, typed } = options || {}
  const problem = h('p', { class: 'error', role: 'alert' })
  const input = typed && h('input', { id: 'typed', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: () => { go.disabled = input.value.trim() !== typed } })
  const go = h('button', { type: 'submit', class: danger ? 'danger' : 'main', disabled: !!typed }, label)
  const form = h('form', { onsubmit: async event => {
    event.preventDefault()
    go.disabled = true
    try { await run(); dialog.close() } catch (error) { problem.textContent = error.message; go.disabled = false }
  } }, h('h2', { id: 'dialog-title' }, title), content,
    typed && h('div', { class: 'field' }, h('label', { for: 'typed' }, 'Type ' + typed + ' to confirm'), input),
    problem, h('div', { class: 'row' }, button('Cancel', () => dialog.close()), go))
  dialog.replaceChildren(form)
  dialog.showModal()
}

async function api(path, body, method) {
  let response, data
  try {
    response = await fetch('/admin/api/' + path, body === undefined ? {} : {
      method: method || 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf || '' }, body: JSON.stringify(body),
    })
    data = await response.json()
  } catch { throw new Error('The server did not answer. Check that it is running') }
  if (response.status === 401) { csrf = null; signIn('Your session has ended. Sign in again.') }
  if (!response.ok) throw Object.assign(new Error(data.message || 'The server reported an error. Its log has the details'), { errors: data.errors })
  return data
}

/** For buttons outside a dialog: runs once at a time and shows errors as a message. */
const act = run => async event => {
  const pressed = event.currentTarget
  pressed.disabled = true
  try { await run() } catch (error) { say(error.message) }
  pressed.disabled = false
}

// ---- Sign in
async function stretch(password, session) {
  const bytes = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes.encode(session.salt), iterations: session.rounds }, key, 256)
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('')
}

async function signIn(message) {
  document.body.classList.remove('in')
  byId('nav').hidden = byId('signout').hidden = true
  if (dialog.open) dialog.close()
  let session
  try { session = await api('session') } catch (error) { main.replaceChildren(h('h1', {}, 'No connection'), h('p', {}, error.message + '.'), button('Try again', start, 'main')); return }
  if (session.csrf) return enter(session.csrf)
  if (!session.enabled) {
    main.replaceChildren(h('h1', {}, 'Admin is switched off'),
      h('p', {}, session.badHash ? 'ADMIN_PASSWORD_HASH is set, but it is not a value from the command below.' : 'Nobody can sign in until the host sets a password.'),
      h('p', {}, 'Run this in the server folder and type a password of at least 12 characters:'), h('pre', {}, h('code', {}, 'npm run hash-password')),
      h('p', {}, 'Then set the printed line as ', h('code', {}, 'ADMIN_PASSWORD_HASH'), ' and restart the server. The README explains it for each way to host.'))
    return
  }
  const problem = h('p', { class: 'error', role: 'alert' }, message || '')
  const input = h('input', { type: 'password', id: 'password', autocomplete: 'current-password', required: true })
  const send = h('button', { type: 'submit', class: 'main' }, 'Sign in')
  main.replaceChildren(h('h1', {}, 'Sign in'), h('form', { onsubmit: async event => {
    event.preventDefault()
    send.disabled = true
    problem.textContent = ''
    try {
      const body = globalThis.crypto && crypto.subtle ? { key: await stretch(input.value, session) } : { password: input.value }
      enter((await api('login', body)).csrf)
    } catch (error) { problem.textContent = error.message + '.'; send.disabled = false; input.select() }
  } }, h('div', { class: 'field' }, h('label', { for: 'password' }, 'Admin password'), input), problem, send))
  input.focus()
}

const VIEWS = { overview: ['Overview', viewOverview], players: ['Players', viewPlayers], gifts: ['Gifts', viewGifts], settings: ['Settings', viewSettings], arena: ['Arena', viewArena], log: ['Action log', viewLog] }
function enter(token) {
  csrf = token
  document.body.classList.add('in')
  byId('nav').hidden = byId('signout').hidden = false
  show(true)
}
byId('nav').append(...Object.entries(VIEWS).map(([name, view]) => h('a', { href: '#' + name }, view[0])))
byId('signout').onclick = act(async () => { await api('logout', {}); csrf = null; drafts = {}; signIn() })

async function show(focus) {
  if (!csrf) return
  const name = Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : 'overview'
  for (const link of byId('nav').children) {
    if (link.hash === '#' + name) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  document.title = VIEWS[name][0] + ' | Server admin'
  const mine = ++loading
  let content
  try { content = await VIEWS[name][1]() } catch (error) { content = [h('p', { class: 'error' }, error.message + '.'), button('Try again', refresh)] }
  if (mine !== loading || !csrf) return // the host went to another part meanwhile
  main.replaceChildren(h('h1', {}, VIEWS[name][0]), ...[content].flat(9).filter(Boolean))
  if (focus) { main.focus(); scrollTo(0, 0) }
}
addEventListener('hashchange', () => { if (location.hash !== '#main') show(true) })
document.querySelector('.skip').onclick = event => { event.preventDefault(); main.focus() }
addEventListener('beforeunload', event => { if (Object.keys(drafts).length) event.preventDefault() })

// ---- Overview
const facts = pairs => h('dl', {}, pairs.map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)]))
async function viewOverview() {
  const o = await api('overview')
  byId('brand').textContent = o.name || 'Server admin'
  const c = o.counts
  return [
    o.problems.length ? h('div', { class: 'note' }, h('ul', {}, o.problems.map(p => h('li', {}, p.text, p.view && ' ', p.view && h('a', { href: '#' + p.view }, 'Open ' + VIEWS[p.view][0].toLowerCase())))))
      : h('p', { class: 'good' }, 'No problems found.'),
    facts([
      ['Players', plural(c.players, 'player', 'players') + ', ' + number(c.active) + ' seen in the last 7 days' + (c.banned ? ', ' + number(c.banned) + ' banned' : '')],
      ['New players', { open: 'Anyone can join', invite: 'Only with your invite code', approval: 'You approve each one', closed: 'Nobody new can join' }[o.registration]],
      ['Arena', o.turn ? 'Round ' + o.turn.number + ' of ' + o.turn.of + ', until ' + when(o.turn.end) : 'Closed, no season is running'],
      ['Bots', number(c.bots) + ' loaded, ' + (o.bots_enabled ? 'switched on' : 'switched off')],
      ['Gifts not sent yet', number(c.gifts)],
      ['Address for players', o.address],
      ['Runs on', o.runtime],
      ['Server time', when(o.now)],
    ]),
    h('h2', {}, 'Game files'),
    table(['File', 'State'], o.files.map(f => [h('code', {}, f.name), f.size === null ? h('span', { class: 'bad' }, 'Missing') : number(Math.ceil(f.size / 1024)) + ' KB']), ''),
    h('p', { class: 'soft' }, 'The game asks for more files than these four, such as other languages and pictures.'),
  ]
}

// ---- Players
let playerSearch = '', playerPage = 0
async function viewPlayers() {
  const data = await api('players?page=' + playerPage + '&search=' + encodeURIComponent(playerSearch))
  const input = h('input', { type: 'search', id: 'search', value: playerSearch, placeholder: 'Name or support ID' })
  const state = p => p.banned ? h('span', { class: 'bad' }, 'Banned') : p.approved ? 'Can play' : h('span', { class: 'bad' }, 'Waits for approval')
  return [
    h('form', { role: 'search', onsubmit: event => { event.preventDefault(); playerSearch = input.value; playerPage = 0; refresh() } },
      h('label', { for: 'search' }, 'Find a player'), h('div', { class: 'row' }, input, h('button', { type: 'submit' }, 'Search'))),
    h('p', { class: 'soft' }, plural(data.total, 'player', 'players') + (playerSearch ? ' found' : '') + '. The support ID is the one that the game shows to the player.'),
    data.waiting ? h('p', {}, plural(data.waiting, 'player waits', 'players wait') + ' for approval. They are removed after 14 days. ', button('Delete all waiting players', () => ask('Delete all waiting players?',
      h('p', {}, 'This removes everyone who has not been approved yet. They have no save on this server and can ask again.'), 'Delete all waiting',
      async () => { const { deleted } = await api('players/waiting/delete', {}); await refresh(); say(plural(deleted, 'player', 'players') + ' deleted.') }, { danger: true }), 'danger')) : null,
    table(['Player', { text: 'Level', num: true }, 'Last login', 'Last save', 'State', ''], data.players.map(p => [
      [playerName(p), h('small', {}, p.support_id)], number(p.level), when(p.last_login), when(p.saved), state(p),
      h('div', { class: 'acts' }, !p.approved && button('Approve', act(async () => { await change(p, 'approve'); say('Approved.') }), 'main'), button('Manage', event => manage(p, event.currentTarget))),
    ]), playerSearch ? 'Nobody matches this search.' : 'No players yet. They appear here after their first login.'),
    pages(data, page => { playerPage = page; refresh() }),
  ]
}
async function change(p, action, more) { await api('players/' + p.id, { action, ...more }); await refresh() }

function manage(p, opener) {
  const row = opener.closest('tr')
  if (row.nextElementSibling && row.nextElementSibling.classList.contains('open')) { row.nextElementSibling.remove(); opener.setAttribute('aria-expanded', 'false'); return }
  opener.setAttribute('aria-expanded', 'true')
  const name = h('input', { id: 'name-' + p.id, value: p.name || '', maxlength: 60 })
  const banned = p.banned
    ? button('Lift the ban', act(async () => { await change(p, 'unban'); say('The ban is lifted.') }))
    : button('Ban', () => ask('Ban ' + playerName(p) + '?', h('p', {}, 'The game shows this player an error. Their save is kept, and you can lift the ban at any time.'), 'Ban', async () => { await change(p, 'ban'); say('Banned.') }, { danger: true }), 'danger')
  row.after(h('tr', { class: 'open' }, h('td', { colspan: 6 }, h('div', { class: 'manage' },
    h('form', { onsubmit: async event => { event.preventDefault(); try { await change(p, 'rename', { name: name.value }); say('Renamed.') } catch (error) { say(error.message) } } },
      h('div', { class: 'field' }, h('label', { for: 'name-' + p.id }, 'Name on this page'), h('p', { class: 'help' }, 'The name inside the game comes from the save of the player and does not change.'),
        h('div', { class: 'row' }, name, h('button', { type: 'submit' }, 'Rename')))),
    facts([['First login', when(p.created)], ['Team power', p.power === null ? 'not reported yet' : number(p.power)], ['Gifts not sent yet', number(p.waiting_gifts)]]),
    h('div', { class: 'row' }, !p.banned && p.approved ? button('Give a gift', () => { giftFor = p.id; location.hash = 'gifts' }, 'main') : null, banned,
      button('Delete', () => ask('Delete ' + playerName(p) + '?', [h('p', {}, 'This removes the account, its cloud save, scores and gifts for good. There is no undo.'),
        h('p', {}, 'The device can join again as a new player if your server accepts new players. To keep someone out, ban them instead.')],
        'Delete for good', async () => { await api('players/' + p.id, { confirm: p.support_id }, 'DELETE'); await refresh(); say('Deleted.') }, { danger: true, typed: p.support_id }), 'danger')),
  ))))
}

// ---- Gifts
const ITEMS = { gold: ['coin (Snoutling)', 'coins (Snoutlings)'], lucky_coin: ['lucky coin', 'lucky coins'], friendship_essence: ['friendship essence', 'friendship essence'],
  shard: ['enchantment shard', 'enchantment shards'], event_energy: ['event stamina', 'event stamina'], potion_energy: ['stamina drink', 'stamina drinks'], mastery_all: ['mastery for all classes', 'mastery for all classes'] }
const itemText = items => Object.entries(items).map(([name, amount]) => number(amount) + ' ' + (ITEMS[name] ? ITEMS[name][amount === 1 ? 0 : 1] : name.replaceAll('_', ' '))).join(' and ')
function needText(need) {
  const place = /^hotspot_0*(\d+)/.exec(need.name)
  if (need.type === 15 && place) return 'the player has reached place ' + place[1] + ' on the map'
  if (need.type === 4) return 'the player has the bird ' + need.name.replace('bird_', '')
  return 'another condition in the game data is met'
}
const UNTESTED = 'Not tested in the game yet'
let giftPage = 0
async function viewGifts() {
  // One after the other: listing also looks for collected gifts.
  const [catalog, players] = await Promise.all([api('gift-rows'), api('players?search=' + encodeURIComponent(giftFor))])
  const list = await api('gifts?page=' + giftPage)
  const known = new Set(catalog.rows.flatMap(r => Object.keys(r.items)))
  const lacking = ['gold', 'lucky_coin', 'friendship_essence', 'shard'].filter(name => !known.has(name)).map(name => ITEMS[name][1])
  return [
    h('div', { class: 'note' }, h('p', {}, h('strong', {}, UNTESTED + '.'), ' Gifts follow our study of the game code, but no real game has received one. Try a small gift on your own account first.')),
    h('h2', {}, 'Give a gift'),
    catalog.rows.length ? giftForm(catalog, players, lacking) : h('p', {}, 'The game data has no gifts, or the main game file is missing. Build the game files first.'),
    h('h2', {}, 'Gifts so far'),
    h('p', { class: 'soft' }, 'Sent means that the game downloaded the gift. Collected means that a later cloud save lists it as claimed. The server cannot see more than that.'),
    table(['Gift', 'Player', 'Sent', 'Collected', ''], list.gifts.map(g => [
      [itemText(g.items), h('small', {}, 'Given ' + when(g.created) + (g.route === 'start' ? ', at the next start' : ', by mailbox') + (g.note ? '. ' + g.note : ''))],
      [playerName(g), h('small', {}, g.support_id)],
      g.sent ? when(g.sent) : g.listed ? 'Offered, not downloaded yet' : 'Waiting for the game',
      g.collected ? h('span', { class: 'good' }, 'Yes, in the save of ' + when(g.collected)) : g.route === 'now' ? 'Unknown, the game does not report it' : !g.sent ? 'No' : g.readable === 0 ? 'Unknown, the save cannot be read' : 'Not yet',
      g.listed ? null : button('Withdraw', act(async () => { await api('gifts/' + g.id + '/withdraw', {}); await refresh(); say('Withdrawn.') })),
    ]), 'You have not given any gifts yet.'),
    pages(list, page => { giftPage = page; refresh() }),
  ]
}

function giftForm(catalog, found, lacking) {
  const person = h('select', { id: 'gift-player' })
  const fill = data => person.replaceChildren(...data.players.filter(p => p.approved && !p.banned).map(p => h('option', { value: p.id }, playerName(p) + ' (' + p.support_id + ')')), h('option', { value: 'all' }, 'Every player who can log in now'))
  fill(found)
  const find = h('input', { type: 'search', id: 'gift-find', placeholder: 'Name or support ID', onchange: async () => { try { fill(await api('players?search=' + encodeURIComponent(find.value))) } catch (error) { say(error.message) } } })
  const own = r => r.name.startsWith('gift_')
  const order = r => own(r) ? 0 : ITEMS[Object.keys(r.items)[0]] ? 1 : 2
  // Coins first, in the order of ITEMS. Bundles come last.
  const names = Object.keys(ITEMS)
  const kind = r => Object.keys(r.items).length > 1 ? names.length + 1 : (names.indexOf(Object.keys(r.items)[0]) + names.length + 1) % (names.length + 1)
  const rows = catalog.rows.toSorted((a, b) => order(a) - order(b) || kind(a) - kind(b) || Object.values(a.items)[0] - Object.values(b.items)[0])
  const gift = h('select', { id: 'gift-row', onchange: explain }, rows.map(r => h('option', { value: r.name }, itemText(r.items) + (own(r) ? '' : ' [' + r.name + ']'))))
  const copies = h('input', { type: 'number', id: 'gift-count', min: 1, max: 10, value: 1, required: true })
  const note = h('input', { id: 'gift-note', maxlength: 200 })
  const needs = h('p', { class: 'help', id: 'gift-needs' })
  function explain() {
    const row = rows.find(r => r.name === gift.value)
    needs.textContent = (row.needs.length ? 'The game holds this gift back until ' + row.needs.map(needText).join(' and ') + '.' : 'The game sets no condition for this gift.')
      + (row.items.lucky_coin && catalog.luckyCoinLimit ? ' Keep the player below ' + number(catalog.luckyCoinLimit) + ' lucky coins in total: from there on the game can take currencies away when it starts.' : '')
  }
  explain()
  const way = (value, title, help) => h('label', { class: 'check top-line' }, h('input', { type: 'radio', name: 'route', value, checked: value === 'start' }), h('span', {}, title, h('span', { class: 'help' }, help)))
  const problem = h('p', { class: 'error', role: 'alert' })
  const form = h('form', { onsubmit: event => {
    event.preventDefault()
    problem.textContent = ''
    const row = rows.find(r => r.name === gift.value), many = Number(copies.value)
    const send = async () => {
      const body = { account: person.value, row: row.name, count: many, route: new FormData(form).get('route'), note: note.value }
      const { queued } = await api('gifts', body)
      giftFor = ''; giftPage = 0
      await refresh()
      say(plural(queued, 'gift is', 'gifts are') + ' waiting for the game.')
    }
    if (person.value === 'all') ask('Give this to every player?', h('p', {}, 'Each player gets ' + (many > 1 ? many + ' times ' : '') + itemText(row.items) + '.'), 'Give to everyone', send)
    else send().catch(error => { problem.textContent = error.message + '.' })
  } },
    h('div', { class: 'field' }, h('label', { for: 'gift-find' }, 'Find a player'), find),
    h('div', { class: 'field' }, h('label', { for: 'gift-player' }, 'Player'), person),
    h('div', { class: 'field' }, h('label', { for: 'gift-row' }, 'Gift'), h('p', { class: 'help' }, 'The game can only receive the amounts that are in its data.' + (lacking.length ? ' Your data has no gift with ' + lacking.join(' or ') + '.' : '')), gift, needs),
    h('div', { class: 'field' }, h('label', { for: 'gift-count' }, 'How many'), h('p', { class: 'help' }, 'Each one is a separate message that the player opens.'), copies),
    h('fieldset', { class: 'field' }, h('legend', {}, 'How to send it'),
      way('start', 'When the game starts next', 'Safer. The game remembers what was claimed, so a gift cannot pay twice. ' + UNTESTED + '.'),
      way('now', 'Mailbox, about a minute while playing', 'Sent once only. If the connection fails at that moment, the gift is lost. ' + UNTESTED + '.')),
    h('div', { class: 'field' }, h('label', { for: 'gift-note' }, 'Note for yourself'), h('p', { class: 'help' }, 'Players do not see it.'), note),
    problem, h('button', { type: 'submit', class: 'main' }, 'Give gift'))
  return form
}

// ---- Settings
const shown = (def, value) => def.type === 'bool' ? (value ? 'on' : 'off') : value === '' ? 'empty' : String(value).replaceAll('_', ' ')
async function viewSettings() {
  const data = await api('settings')
  const defs = new Map(data.settings.map(d => [d.key, d]))
  const bar = h('div', { class: 'savebar', hidden: true })
  const inputs = new Map()
  function update() {
    const n = Object.keys(drafts).length
    bar.hidden = !n
    bar.replaceChildren(h('span', {}, plural(n, 'change', 'changes') + ' not saved'), button('Discard', () => { drafts = {}; refresh() }), button('Save changes', act(save), 'main'))
  }
  function mark(errors) {
    for (const [key, { input, error }] of inputs) {
      error.textContent = errors[key] ? errors[key] + '.' : ''
      if (errors[key]) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
    }
    const first = Object.keys(errors).find(key => inputs.has(key))
    if (first) inputs.get(first).input.focus()
  }
  async function save() {
    mark({})
    try {
      const { changed } = await api('settings', { changes: drafts })
      drafts = {}
      await refresh()
      say(changed.some(key => defs.get(key).appliesTo === 'data') ? 'Saved. Build new game files to use the changed game data.' : 'Saved. The changes work now.')
    } catch (error) { if (error.errors) mark(error.errors); throw error }
  }
  function field(def) {
    const id = 'set-' + def.key, value = Object.hasOwn(drafts, def.key) ? drafts[def.key] : def.value
    const props = { id, 'aria-describedby': id + '-help ' + id + '-error' }
    let input
    if (def.type === 'bool') input = h('input', { ...props, type: 'checkbox', checked: value })
    else if (def.type === 'choice') input = h('select', props, def.choices.map(c => h('option', { value: c, selected: c === value }, shown(def, c))))
    else if (def.type === 'string') input = h('input', { ...props, value, maxlength: def.maxLength, type: def.key === 'arena_season_start' ? 'date' : 'text', autocomplete: 'off' })
    else input = h('input', { ...props, type: 'number', value, min: def.min, max: def.max, step: def.type === 'int' ? 1 : 'any' })
    const read = () => def.type === 'bool' ? input.checked : input.value
    input.addEventListener('input', () => {
      if (String(read()) === String(def.value)) delete drafts[def.key]
      else drafts[def.key] = read()
      update()
    })
    const error = h('p', { class: 'error', id: id + '-error' })
    inputs.set(def.key, { input, error })
    const usual = 'Classic: ' + shown(def, def.default) + (def.min !== undefined ? '. From ' + number(def.min) + ' to ' + number(def.max) : '') + '.'
    const label = h('label', { for: id }, def.label)
    return h('div', { class: 'field' }, def.type === 'bool' ? h('div', { class: 'check' }, input, label) : label,
      h('p', { class: 'help', id: id + '-help' }, def.help + ' ' + usual), def.type === 'bool' ? null : input, error)
  }
  const groups = where => Object.entries(Object.groupBy(data.settings.filter(d => d.appliesTo === where), d => d.group)).map(([name, list]) => [h('h3', {}, name), list.map(field)])
  const content = [
    h('h2', {}, 'Presets'), h('p', { class: 'soft' }, 'A preset sets many rules in one step. You see every change before it is saved.'),
    data.presets.map(preset => h('div', { class: 'field' }, h('p', {}, h('strong', {}, preset.label + '. '), preset.help),
      preset.changes.length ? button('Use ' + preset.label, () => usePreset(preset, defs)) : h('p', { class: 'good' }, 'In use: your rules match this preset.'))),
    h('h2', {}, 'Server settings'), h('p', { class: 'soft' }, 'These work as soon as you save them.'), groups('server'),
    h('h2', {}, 'Game data settings'),
    h('div', { class: 'note' }, h('p', {}, h('strong', {}, 'These need new game files.'), ' Saving alone changes nothing in the game, and this page cannot see which rules your files were built with.'),
      h('ol', {}, h('li', {}, 'Save your changes, then ', h('a', { href: '/admin/api/rules.json', download: 'rules.json' }, 'download rules.json'), ' into the project folder game-files.'),
        h('li', {}, 'In the project folder, run:', h('pre', {}, h('code', {}, 'python -I tools/make_data.py --settings game-files/rules.json'))),
        h('li', {}, 'If the server runs somewhere else, upload the new files as the README describes.')),
      h('p', {}, 'Players get the new files the next time their game starts. The effects have not been tested in the game yet.')),
    groups('data'), bar,
  ]
  update()
  return content
}
function usePreset(preset, defs) {
  const data = preset.changes.some(([key]) => defs.get(key).appliesTo === 'data')
  ask('Use ' + preset.label + '?', [h('p', {}, 'This changes:'),
    h('ul', {}, preset.changes.map(([key, value]) => h('li', {}, defs.get(key).label + ': ' + shown(defs.get(key), defs.get(key).value) + ' to ' + shown(defs.get(key), value)))),
    data && h('p', {}, 'Some of these need new game files afterwards.'), Object.keys(drafts).length ? h('p', {}, 'Your unsaved changes are discarded.') : null],
    'Use ' + preset.label, async () => { await api('preset', { name: preset.name }); drafts = {}; await refresh(); say('The preset is in use.' + (data ? ' Build new game files too.' : '')) })
}

// ---- Arena
let arenaTurn = '', arenaSeason = ''
const turnId = (season, n) => season + '_turn_' + String(n).padStart(2, '0')
async function viewArena() {
  const a = await api('arena?turn=' + encodeURIComponent(arenaTurn))
  const inTurn = (a.turn || '').replace(/_turn_\d+$/, '')
  const season = a.seasons.find(s => s.id === (arenaSeason || inTurn)) || a.seasons[0]
  const pick = turn => { arenaTurn = turn; refresh() }
  const old = a.played.filter(p => !a.seasons.some(s => p.level.startsWith(s.id + '_turn_')))
  const choose = h('select', { id: 'season', onchange: () => { arenaSeason = choose.value; pick(turnId(arenaSeason, 1)) } }, a.seasons.map(s => h('option', { value: s.id, selected: s === season }, s.id + ', from ' + when(s.start))))
  const bots = h('input', { type: 'checkbox', id: 'bots', checked: a.bots_enabled, onchange: async () => {
    try { await api('settings', { changes: { bots_enabled: bots.checked } }); say(bots.checked ? 'Bots are on.' : 'Bots are off.') } catch (error) { bots.checked = !bots.checked; say(error.message) }
  } })
  const number_ = Number((/_turn_(\d+)$/.exec(a.turn || '') || [])[1])
  let rounds = h('p', {}, 'The game files hold no arena season.')
  if (season) {
    const length = Math.floor((season.end - season.start) / season.turns)
    rounds = [
      a.seasons.length > 1 && h('div', { class: 'field' }, h('label', { for: 'season' }, 'Season'), choose),
      h('p', {}, a.current ? 'Round ' + a.current.number + ' of ' + a.current.of + ' runs until ' + when(a.current.end) + '.' : 'No season is running now, so the arena is closed.',
        ' This season: ' + when(season.start) + ' to ' + when(season.end) + '.'),
      h('div', { class: 'rope', role: 'group', 'aria-label': 'Rounds' }, Array.from({ length: season.turns }, (_, i) => {
        const id = turnId(season.id, i + 1), start = season.start + i * length
        const state = a.now >= start + length ? 'over' : a.now >= start ? 'now' : 'next'
        const text = 'Round ' + (i + 1) + ', ' + { over: 'over', now: 'running', next: 'not started' }[state]
        return h('button', { type: 'button', class: state, title: text, 'aria-label': text, 'aria-pressed': String(id === a.turn), onclick: () => pick(id) }, String(i + 1))
      })),
    ]
  }
  return [
    h('div', { class: 'field' }, h('div', { class: 'check' }, bots, h('label', { for: 'bots' }, 'Bots as opponents and on leaderboards')),
      h('p', { class: 'help' }, plural(a.bots, 'bot is', 'bots are') + ' loaded. Leaderboards that exist already keep their bots. Without bots the game shows an empty leaderboard.')),
    h('h2', {}, 'Season'), rounds,
    old.length ? h('p', { class: 'soft' }, 'Scores of earlier data: ', old.map(p => [button(p.level, () => pick(p.level), 'plain'), ' '])) : null,
    a.turn && [
      h('h2', {}, number_ && inTurn === (season || {}).id ? 'Scores in round ' + number_ : 'Scores in ' + a.turn),
      table([{ text: 'Player' }, 'Kind', { text: 'Points', num: true }, 'Last result'], a.scores.map(s => [[playerName(s), s.kind === 'player' ? h('small', {}, s.support_id) : null],
        s.kind === 'bot' ? 'Bot' : s.banned ? 'Player, banned' : 'Player', [number(s.points), s.kind === 'player' && s.points >= a.highest ? h('small', { class: 'bad' }, 'Highest allowed total') : null], when(s.updated)]), 'Nobody has a score in this round.'),
      h('h2', {}, 'Leaderboards'), h('p', { class: 'soft' }, 'Each player has their own leaderboard for a round. It appears after the first result.'),
      table(['Leaderboard of', { text: 'League', num: true }, { text: 'Entries', num: true }, { text: 'Points', num: true }, ''], a.boards.map(b => [
        [playerName(b), h('small', {}, b.support_id)], number(b.league), number(b.members), b.points === null ? 'none' : number(b.points),
        button('Reset', () => ask('Reset the leaderboard of ' + playerName(b) + '?', h('p', {}, 'Their points for this round are deleted, and the next result starts a new leaderboard. There is no undo. How the game shows this before the next result is not tested.'),
          'Reset', async () => { await api('boards/' + b.id + '/reset', {}); await refresh(); say('The leaderboard is reset.') }, { danger: true })),
      ]), 'No leaderboards in this round.'),
    ],
  ]
}

// ---- Log
let logPage = 0
async function viewLog() {
  const data = await api('log?page=' + logPage)
  return [h('p', { class: 'soft' }, 'Everything that was changed on this page, newest first.'),
    table(['Action', 'Time', 'Player', 'Details'], data.entries.map(e => [e.action, when(e.at), e.support_id ? [playerName(e), h('small', {}, e.support_id)] : null, e.detail]), 'Nothing yet.'),
    pages(data, page => { logPage = page; refresh() })]
}

function start() { signIn() }
start()
`
