(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const still = matchMedia("(prefers-reduced-motion: reduce)");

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
      const d = el.dataset, b = document.createElement("strong"); b.textContent = "Season " + el.textContent;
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
    toc.hidden = false;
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
      count.textContent = !q ? `${types.length} types` : n ? `${n} types, ${fields} matching fields or values` : "Nothing matches. Try part of a name, such as score or league.";
    };
    find.addEventListener("input", run); run();
    const go = () => { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && t.classList.contains("type")) { if (t.hidden) { find.value = ""; run(); } t.open = true; t.scrollIntoView(); } };
    addEventListener("hashchange", go); go();
  }
})();
