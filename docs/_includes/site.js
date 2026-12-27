(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const icon = name => {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("class", "icon"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", document.body.dataset.icons + "#" + name); s.append(u); return s;
  };

  // Light and dark
  const theme = document.getElementById("theme"), root = document.documentElement;
  const dark = () => (root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
  const face = () => theme.replaceChildren(icon(dark() ? "sun" : "moon"));
  theme.addEventListener("click", () => { root.dataset.theme = dark() ? "light" : "dark"; try { localStorage.setItem("theme", root.dataset.theme); } catch {} face(); });
  face();

  // Page list on small screens
  const menu = document.getElementById("menu");
  const setMenu = on => { document.body.classList.toggle("menu-open", on); menu.setAttribute("aria-expanded", on); menu.replaceChildren(icon(on ? "x" : "menu")); };
  menu.addEventListener("click", e => { e.stopPropagation(); setMenu(!document.body.classList.contains("menu-open")); });
  document.addEventListener("click", e => { if (document.body.classList.contains("menu-open") && !e.target.closest(".side")) setMenu(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("menu-open")) { setMenu(false); menu.focus(); } });

  // Search: reads the other pages the first time it opens
  const box = document.getElementById("finder"), q = document.getElementById("q"), list = document.getElementById("results");
  let index = null, sel = 0;
  const load = () => index ||= Promise.all($$(".side a").map(async a => {
    const d = new DOMParser().parseFromString(await (await fetch(a.href)).text(), "text/html"), page = a.textContent.trim(), rows = [], art = d.querySelector(".prose");
    let cur = { page, title: page, url: a.href, text: "" }; rows.push(cur);
    for (const n of art ? art.children : []) {
      if (n.matches(".type")) { rows.push({ page, title: n.querySelector("summary code").textContent, url: a.href + "#" + n.id, text: $$("tbody tr, .enum li", n).map(r => r.cells ? [...r.cells].slice(1).map(c => c.textContent).join(" ") : r.lastChild.textContent.trim()).join(", ") }); continue; }
      if (/^H[23]$/.test(n.tagName) && n.id) { cur = { page, title: n.textContent, url: a.href + "#" + n.id, text: "" }; rows.push(cur); continue; }
      if (n.tagName !== "H1") cur.text += " " + [...n.querySelectorAll("td, th, p, li, pre")].concat(n.matches("p, pre") ? n : []).filter(x => !x.closest("script")).map(x => x.textContent).join(" ");
    }
    return rows;
  })).then(r => r.flat());
  const lit = (s, w) => { const f = document.createDocumentFragment(), i = s.toLowerCase().indexOf(w); if (i < 0) f.append(s); else f.append(s.slice(0, i), el("mark", {}, s.slice(i, i + w.length)), s.slice(i + w.length)); return f; };
  const results = async () => {
    const w = q.value.trim().toLowerCase(); let rows;
    try { rows = await load(); } catch { index = null; list.replaceChildren(el("li", { className: "none" }, "Search could not load the pages. Check your connection and try again.")); return; }
    if (w !== q.value.trim().toLowerCase()) return;
    const hits = !w ? rows.filter(r => r.title === r.page) : rows.map(r => { const t = r.title.toLowerCase(), i = r.text.toLowerCase().indexOf(w); return { ...r, i, k: t === w ? 4 : t.startsWith(w) ? 3 : t.includes(w) ? 2 : i >= 0 ? 1 : 0 }; }).filter(r => r.k).sort((a, b) => b.k - a.k);
    sel = 0;
    list.replaceChildren(...hits.slice(0, 30).map((r, n) => {
      const a = el("a", { href: r.url }, el("strong", {}, w ? lit(r.title, w) : r.title));
      if (r.title !== r.page || r.i >= 0) a.append(el("span", {}, r.title !== r.page ? r.page + (r.i >= 0 && w ? ": " : "") : "", w && r.i >= 0 ? lit(r.text.slice(Math.max(0, r.i - 40), r.i + 80).replace(/\s+/g, " ").trim(), w) : ""));
      a.classList.toggle("on", !n); return el("li", {}, a);
    }));
    if (!hits.length) list.append(el("li", { className: "none" }, "Nothing found. Try part of a field name, such as score or league."));
  };
  const openSearch = () => { setMenu(false); if (!box.open) box.showModal(); q.select(); results(); };
  document.getElementById("search").addEventListener("click", openSearch);
  addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); } });
  q.addEventListener("input", results);
  q.addEventListener("keydown", e => {
    const L = $$("a", list); if (!L.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); L[sel].classList.remove("on"); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + L.length) % L.length; L[sel].classList.add("on"); L[sel].scrollIntoView({ block: "nearest" }); }
    if (e.key === "Enter") { e.preventDefault(); L[sel].click(); }
  });
  list.addEventListener("click", e => { if (e.target.closest("a")) box.close(); });
  box.addEventListener("click", e => { if (e.target === box) box.close(); });

  // Callouts, copy buttons and heading links
  $$(".prose blockquote").forEach(b => { const kids = [...b.childNodes]; b.replaceChildren(icon(b.classList.contains("warning") ? "triangle-alert" : b.classList.contains("tip") ? "lightbulb" : "info"), el("div", {}, ...kids)); });
  $$(".prose pre").forEach(p => {
    const host = p.closest(".highlighter-rouge") || p, wrap = el("div", { className: "code" }), b = el("button", { type: "button", className: "tool copy" }, icon("copy"));
    b.setAttribute("aria-label", "Copy"); host.replaceWith(wrap); wrap.append(host, b);
    b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(p.textContent.trimEnd()); b.replaceChildren(icon("check")); b.setAttribute("aria-label", "Copied"); } catch { b.setAttribute("aria-label", "Copy failed"); } setTimeout(() => { b.replaceChildren(icon("copy")); b.setAttribute("aria-label", "Copy"); }, 1600); });
  });

  // Season banners: they swing when the pointer or a gust passes, and settle like cloth.
  const ropes = document.getElementById("ropes");
  if (ropes) {
    const out = document.getElementById("readout");
    const flags = $$(".flag", ropes).map(el => ({ el, a: 0, v: 0 }));
    const day = s => new Date(s + "T00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    let raf = 0;
    const step = () => {
      let busy = false;
      for (const f of flags) {
        f.v += -f.a * .045; f.v *= .955; f.a += f.v;
        if (Math.abs(f.a) + Math.abs(f.v) > .03) busy = true; else f.a = f.v = 0;
        f.el.style.setProperty("--r", f.a.toFixed(2));
      }
      raf = busy ? requestAnimationFrame(step) : 0;
    };
    const push = (f, v) => { if (still.matches) return; f.v = Math.max(-3, Math.min(3, f.v + v)); raf ||= requestAnimationFrame(step); };
    let lastX = null;
    ropes.addEventListener("pointermove", e => {
      const dx = lastX === null ? 0 : e.clientX - lastX; lastX = e.clientX;
      const hit = e.target.closest(".flag");
      flags.forEach((f, i) => { if (f.el === hit) { push(f, -dx * .09); [i - 1, i + 1].forEach(n => flags[n] && push(flags[n], -dx * .03)); } });
    });
    ropes.addEventListener("pointerleave", () => { lastX = null; });
    ropes.addEventListener("click", e => {
      const el = e.target.closest(".flag"); if (!el) return;
      flags.forEach(f => f.el.setAttribute("aria-pressed", f.el === el));
      push(flags.find(f => f.el === el), 2.4);
      const d = el.dataset, b = document.createElement("strong"); b.textContent = "Season " + el.textContent + " ";
      out.replaceChildren(b, d.start ? `${day(d.start)} to ${day(d.end)}, ${d.weeks} weeks.` : "Not scheduled. It needs a server to announce it, and that is the first thing we are building.");
    });
    // One gust, left to right, once every banner is up.
    setTimeout(() => flags.forEach((f, i) => setTimeout(() => push(f, -1.5), (i % 10) * 70)), 3000);
  }

  // Contents list for long pages
  const toc = document.querySelector(".toc"), heads = $$(".prose > h2[id], .prose > h3[id]");
  if (toc && heads.length > 2 && !document.querySelector(".finder")) {
    const links = new Map(heads.map(h => {
      const li = document.createElement("li"), a = document.createElement("a");
      a.href = "#" + h.id; a.textContent = h.textContent; if (h.tagName === "H3") li.className = "l3";
      li.append(a); toc.querySelector("ol").append(li); return [h, a];
    }));
    toc.hidden = false; toc.closest(".shell").classList.add("has-toc");
    heads.forEach(h => { const a = el("a", { className: "anchor", href: "#" + h.id }, icon("link")); a.setAttribute("aria-label", "Link to this section"); h.append(a); });
    const mark = () => { const cur = heads.filter(h => h.getBoundingClientRect().top < 140).pop() || heads[0]; links.forEach((a, h) => a.classList.toggle("on", h === cur)); };
    addEventListener("scroll", mark, { passive: true }); mark();
  }

  // Byte reader
  $$(".bytes").forEach(box => {
    const steps = JSON.parse(box.querySelector("script").textContent), hex = box.querySelector(".hex"), now = box.querySelector(".bytes-now");
    let cur = -1;
    const show = n => {
      cur = (n + steps.length) % steps.length; const s = steps[cur];
      $$("b", hex).forEach(b => b.classList.toggle("on", +b.dataset.s === cur));
      const t = document.createElement("strong"); t.textContent = s.t; now.replaceChildren(t, s.d);
    };
    hex.addEventListener("click", e => { const b = e.target.closest("b"); if (b) show(+b.dataset.s); });
    box.querySelector(".btn").addEventListener("click", () => show(cur + 1));
    show(0);
  });

  // Type reference: search and deep links
  const find = document.getElementById("find");
  if (find) {
    const types = $$(".type"), count = document.getElementById("found");
    const run = () => {
      const q = find.value.trim().toLowerCase(); let n = 0, fields = 0;
      types.forEach(t => {
        const name = t.querySelector("summary").textContent.toLowerCase().includes(q); let inside = 0;
        $$("tr[data-f], .enum li", t).forEach(r => { const h = q.length > 1 && r.textContent.toLowerCase().includes(q); r.classList.toggle("hit", h && r.tagName === "TR"); inside += h; });
        const ok = !q || name || inside; t.hidden = !ok; t.open = q.length > 1 && inside > 0; n += !!ok; fields += inside;
      });
      count.textContent = !q ? `${types.length} types and enums` : n ? `${n} matching types and enums, ${fields} matching fields or values` : "Nothing matches. Try part of a name, such as score or league.";
    };
    find.addEventListener("input", run); run();
    const go = () => { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && t.classList.contains("type")) { if (t.hidden) { find.value = ""; run(); } t.open = true; t.scrollIntoView(); } };
    addEventListener("hashchange", go); go();
  }
})();
