// Syllabus Saver app. Plain JavaScript, no build step.
(() => {
  const C = window.SS_CONFIG || {};
  const API = (C.workerUrl || "").replace(/\/$/, "");
  const $ = id => document.getElementById(id);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let mode = "paste", pdfData = null, images = [], books = [], uid = 0;

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = n => n === 0 ? "Free" : "$" + (n < 100 ? n.toFixed(2) : Math.round(n));

  // ---------- ISBN helpers ----------
  const clean = s => String(s || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  function validIsbn(s) {
    s = clean(s);
    if (s.length === 10) { let t = 0; for (let i = 0; i < 10; i++) t += (s[i] === "X" ? 10 : +s[i]) * (10 - i); return t % 11 === 0; }
    if (s.length === 13 && /^97[89]/.test(s)) { let t = 0; for (let i = 0; i < 13; i++) t += +s[i] * (i % 2 ? 3 : 1); return t % 10 === 0; }
    return false;
  }
  function to13(s) {
    s = clean(s);
    if (s.length !== 10) return s;
    const b = "978" + s.slice(0, 9); let t = 0;
    for (let i = 0; i < 12; i++) t += +b[i] * (i % 2 ? 3 : 1);
    return b + ((10 - (t % 10)) % 10);
  }
  function to10(s) {
    s = clean(s);
    if (s.length === 10) return s;
    if (s.length !== 13 || !s.startsWith("978")) return "";
    const b = s.slice(3, 12); let t = 0;
    for (let i = 0; i < 9; i++) t += +b[i] * (10 - i);
    const c = (11 - (t % 11)) % 11;
    return b + (c === 10 ? "X" : c);
  }
  function isbnsIn(text) {
    const found = new Set();
    (text.match(/(?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx]/g) || []).forEach(m => { const c = clean(m); if (validIsbn(c)) found.add(to13(c)); });
    return [...found];
  }

  // ---------- affiliate links ----------
  const wrap = (store, url) => (C.wrap && C.wrap[store]) ? C.wrap[store].replace("{url}", encodeURIComponent(url)) : url;
  const q = b => encodeURIComponent(b.isbn || [b.title, b.authors].filter(Boolean).join(" "));
  const links = {
    // Amazon: a book's Amazon ID is its ISBN-10, so this opens the exact edition (its page lists the cheapest used sellers).
    amazon: b => {
      const tag = C.amazonTag ? "tag=" + encodeURIComponent(C.amazonTag) : "";
      const i10 = b.isbn && to10(b.isbn);
      return i10 ? `https://www.amazon.com/dp/${i10}${tag ? "?" + tag : ""}` : `https://www.amazon.com/s?k=${q(b)}&i=stripbooks${tag ? "&" + tag : ""}`;
    },
    // eBay: _sop=15 sorts by price + shipping, lowest first
    ebay: b => `https://www.ebay.com/sch/i.html?_nkw=${q(b)}&_sop=15${C.ebayCampaignId ? `&mkcid=1&mkrid=711-53200-19255-0&siteid=0&campid=${encodeURIComponent(C.ebayCampaignId)}&toolid=10001&mkevt=1` : ""}`,
    abebooks: b => wrap("abebooks", b.isbn ? `https://www.abebooks.com/servlet/SearchResults?isbn=${b.isbn}&sortby=17` : `https://www.abebooks.com/servlet/SearchResults?kn=${q(b)}&sortby=17`),
    thriftbooks: b => wrap("thriftbooks", `https://www.thriftbooks.com/browse/?b.search=${q(b)}`),
    ecampus: b => b.isbn ? wrap("ecampus", `https://www.ecampus.com/book/bk/${b.isbn}`) : null,
    library: b => b.isbn ? `https://search.worldcat.org/search?q=bn:${b.isbn}` : `https://search.worldcat.org/search?q=${q(b)}`
  };

  // ---------- data sources ----------
  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || "Request failed"); e.status = r.status; e.data = d; throw e; }
    return d;
  }
  const timeout = (p, ms = 9000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

  async function google(params) {
    const u = API ? `${API}/lookup?${params}` : `https://www.googleapis.com/books/v1/volumes?country=US&printType=books&maxResults=5&q=${encodeURIComponent(new URLSearchParams(params).get("isbn") ? "isbn:" + new URLSearchParams(params).get("isbn") : new URLSearchParams(params).get("q"))}`;
    try { return (await timeout(getJSON(u))).items || []; } catch { return []; }
  }
  // Runs at most n jobs at once and makes the rest wait their turn
  const lane = n => { let busy = 0; const wait = []; return async job => {
    if (busy >= n) await new Promise(r => wait.push(r));
    busy++;
    try { return await job(); } finally { busy--; const w = wait.shift(); if (w) w(); }
  }; };
  const olLane = lane(3), priceLane = lane(4), appleLane = lane(2);
  const olJSON = url => olLane(() => timeout(getJSON(url)));
  const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/^(the|a|an) /, "");
  const mainTitle = t => String(t || "").split(/[:(]/)[0].trim();
  const lastName = a => String(a || "").split(/,|;|&|\band\b|\bet al\b/i)[0].trim().split(/\s+/).pop() || "";
  function sameBook(b, title, authors) {
    const name = norm(lastName(b.authors));
    if (name && authors && !norm(authors).includes(name)) return false;
    return !!norm(b.title) && (norm(mainTitle(b.title)) === norm(mainTitle(title)) || norm(b.title) === norm(title));
  }
  const translator = b => ((b.authors || "").match(/\btrans(?:\.|lated|lator)?:?\s+(?:by\s+)?([^,;()]+)/i) || [])[1] || "";
  // Finds the book itself (Open Library calls it a "work"), whichever edition it is
  async function openLibrary(b) {
    const base = "https://openlibrary.org/search.json?fields=key,title,author_name,isbn,cover_i,ebook_access&limit=5&";
    if (b.isbn && !b.guessed) {
      try { const d = (await olJSON(base + "isbn=" + b.isbn)).docs || []; if (d.length) return d[0]; } catch {}
    }
    if (!b.title) return null;
    const name = lastName(b.authors);
    const tr = norm(lastName(translator(b)));
    for (const query of [name && { title: mainTitle(b.title), author: name }, { title: mainTitle(b.title) }].filter(Boolean)) {
      try {
        // When Open Library already matched the author, trust it: it knows other spellings, such as Homer in Greek
        const hits = ((await olJSON(base + new URLSearchParams(query))).docs || []).filter(d => sameBook(b, d.title, query.author ? "" : (d.author_name || []).join(" ")));
        const hit = tr && hits.find(d => norm((d.author_name || []).join(" ")).includes(tr)) || hits[0];
        if (hit) return hit;
      } catch {}
    }
    return null;
  }
  // Every English print edition of the book, most likely to be on sale first
  async function editions(b, work) {
    if (!work || !work.key) return [];
    const ok = x => /^(978[01]|979[8])\d{9}$/.test(x);
    let list = [];
    try { list = (await olJSON(`https://openlibrary.org${work.key}/editions.json?limit=200`)).entries || []; } catch {}
    const num = (b.edition || "").match(/\d+/);
    const out = [];
    list.forEach(e => {
      const isbn = [...(e.isbn_13 || []), ...(e.isbn_10 || []).map(to13)].map(clean).find(ok);
      const langs = (e.languages || []).map(l => l.key);
      const fmtName = String(e.physical_format || "");
      if (!isbn || (langs.length && !langs.includes("/languages/eng")) || /audio|cassette|\bcd\b|mp3|e-?book|electronic|kindle|large print/i.test(fmtName)) return;
      const year = +((String(e.publish_date || "").match(/\b(1[89]|20)\d\d\b/) || [])[0] || 0);
      const pub = (e.publishers || []).join(" ");
      const edText = `${e.edition_name || ""} ${e.title || ""} ${e.subtitle || ""}`;
      const same = !!num && new RegExp(`\\b${num[0]}(st|nd|rd|th)?\\b`, "i").test(edText);
      const other = !!num && !same && /\d/.test(e.edition_name || "");
      const score = (same ? 10 : 0) + (pub && norm(b.note).includes(norm(pub)) ? 4 : 0) + ((e.covers || []).length ? 2 : 0) + (/paper/i.test(fmtName) ? 2 : 0) + (e.number_of_pages ? 1 : 0) + (year >= 1990 ? 1 : 0) - (/independently|createspace|lulu|kessinger|print on demand/i.test(pub) ? 5 : 0);
      out.push({ isbn, year, same, other, score });
    });
    if (!out.length) (work.isbn || []).map(to13).filter(ok).forEach(isbn => out.push({ isbn, year: 0, same: false, score: 0 }));
    // The same ISBN can be listed twice with reprint dates, so keep its first year
    out.forEach(e => { const ys = out.filter(x => x.isbn === e.isbn && x.year).map(x => x.year); if (ys.length) e.year = Math.min(...ys); });
    const seen = new Set();
    return out.sort((x, y) => y.score - x.score || y.year - x.year).filter(e => !seen.has(e.isbn) && seen.add(e.isbn));
  }
  async function livePrices(params) {
    if (!API) return [];
    const ask = () => priceLane(() => timeout(getJSON(`${API}/prices?${new URLSearchParams(params)}`, { cache: "no-store" }), 25000));
    for (let tries = 0; tries < 3; tries++) {
      try { const d = await ask(); if ((d.offers || []).length || !d.failed) return d.offers || []; } catch {}
      await new Promise(r => setTimeout(r, 1200 * (tries + 1)));
    }
    return [];
  }
  // Apple Books ebook prices. Asked from the student's own browser because Apple allows about 20 lookups a minute per person.
  async function appleBooks(b) {
    if (!b.title) return [];
    const u = "https://itunes.apple.com/search?" + new URLSearchParams({ term: `${mainTitle(b.title)} ${lastName(b.authors)}`.trim(), media: "ebook", country: "US", limit: "15" });
    try {
      return ((await appleLane(() => timeout(getJSON(u), 6000))).results || [])
        .filter(r => r.price > 0 && r.trackViewUrl && r.currency === "USD" && sameBook(b, r.trackName, r.artistName) && !/\b(summary|study guide|sparknotes|cliffsnotes|workbook|analysis)\b/i.test(r.trackName))
        .sort((x, y) => x.price - y.price);
    } catch { return []; }
  }

  // ---------- build each book's options ----------
  async function enrich(b) {
    if (b.isbn) b.isbn = to13(b.isbn);
    const byIsbn = b.isbn && !b.guessed ? google("isbn=" + b.isbn) : Promise.resolve([]);
    if (!b.title) {
      const v = ((await byIsbn)[0] || {}).volumeInfo;
      if (v) { b.title = v.title + (v.subtitle ? ": " + v.subtitle : ""); b.authors = b.authors || (v.authors || []).join(", "); }
    }
    const [g0, old] = await Promise.all([byIsbn, openLibrary(b)]);
    if (old && !b.title) { b.title = old.title; b.authors = b.authors || (old.author_name || []).slice(0, 3).join(", "); }
    const edNum = ((b.edition || "").match(/\d+/) || [])[0] || "";
    const [gTitle, eds] = await Promise.all([
      b.title ? google(new URLSearchParams({ q: `intitle:${mainTitle(b.title)}${lastName(b.authors) ? " inauthor:" + lastName(b.authors) : ""}` }).toString()) : [],
      editions(b, old)
    ]);
    const says = v => !edNum || new RegExp(`\\b${edNum}(st|nd|rd|th)?\\b`, "i").test(`${v.title || ""} ${v.subtitle || ""}`);
    const gSame = gTitle.filter(i => i.volumeInfo && sameBook(b, i.volumeInfo.title, (i.volumeInfo.authors || []).join(" ")));

    // Which editions are right for the class? If the syllabus gave an ISBN or an edition, only that one. Otherwise any.
    const printed = b.isbn && !b.guessed ? b.isbn : "";
    const anyEdition = /any edition|older editions? (is |are )?(ok|fine)/i.test(b.note || "") || (!printed && !edNum && !translator(b));
    if (!printed) {
      const fromGoogle = gSame.filter(i => says(i.volumeInfo)).map(i => ((i.volumeInfo.industryIdentifiers || []).find(x => x.type === "ISBN_13") || {}).identifier).filter(Boolean);
      fromGoogle.forEach(isbn => { if (!eds.some(e => e.isbn === isbn)) eds.push({ isbn, year: 0, same: !!edNum, score: 0 }); });
    }
    const right = [...new Set([printed, ...eds.filter(e => anyEdition || (!printed && e.same)).map(e => e.isbn)].filter(Boolean))].slice(0, 12);
    // For a numbered textbook, leave out editions much older than the newest one
    const newest = Math.max(0, ...eds.map(e => e.year));
    const others = eds.filter(e => !right.includes(e.isbn) && !(edNum && e.year && e.year < newest - 12)).map(e => e.isbn).slice(0, 20);
    const live = await livePrices({ isbn: right.join(","), alt: anyEdition ? "" : others.join(","), title: b.title || "", author: b.authors || "", edition: edNum });
    if (!printed) {
      // Point the store links at an edition that is really on sale
      const sold = live.find(o => o.isbn && !o.alt && o.kind !== "ebook") || live.find(o => o.isbn && !o.alt);
      b.isbn = (sold && sold.isbn) || right[0] || "";
      b.guessed = !!b.isbn;
    }
    b.ask = { title: b.title || "", author: b.authors || "", edition: anyEdition ? "" : b.edition || "", isbns: [...new Set([printed, b.isbn, ...right].filter(Boolean))].slice(0, 4) };
    const yearOf = isbn => (eds.find(e => e.isbn === isbn) || {}).year || 0;
    const g = [...g0, ...gSame.filter(i => says(i.volumeInfo))];
    const opts = [];
    const vi = g[0] && g[0].volumeInfo;
    if (vi) {
      if (!b.title) b.title = vi.title + (vi.subtitle ? ": " + vi.subtitle : "");
      if (!b.authors && vi.authors) b.authors = vi.authors.join(", ");
      b.cover = b.cover || (vi.imageLinks && (vi.imageLinks.thumbnail || vi.imageLinks.smallThumbnail) || "").replace("http:", "https:");
    }
    if (old) {
      if (!b.authors && old.author_name) b.authors = old.author_name.slice(0, 3).join(", ");
      if (!b.cover && old.cover_i) b.cover = `https://covers.openlibrary.org/b/id/${old.cover_i}-M.jpg`;
    }

    // 1. Free
    if (b.openstax_slug) opts.push({ kind: "free", k: "Free open textbook", v: b.openstaxIsSame ? "Read it free on OpenStax" : "OpenStax covers this course. Ask your professor if it works", price: 0, url: `https://openstax.org/details/books/${b.openstax_slug}`, exact: !!b.openstaxIsSame });
    g.forEach(i => {
      const a = i.accessInfo || {}, s = i.saleInfo || {};
      if (s.saleability === "FREE" || a.accessViewStatus === "FULL_PUBLIC_DOMAIN") opts.push({ kind: "free", k: "Free ebook", v: "Read free on Google Books", price: 0, url: a.webReaderLink || i.volumeInfo.previewLink, exact: true });
    });
    const freeSeen = opts.filter(o => o.v === "Read free on Google Books").slice(1);
    freeSeen.forEach(o => opts.splice(opts.indexOf(o), 1));
    if (old && old.ebook_access === "public") opts.push({ kind: "free", k: "Free ebook", v: "Read free on Open Library", price: 0, url: `https://openlibrary.org${old.key}`, exact: true });
    if (old && old.ebook_access === "borrowable") opts.push({ kind: "borrow", k: "Borrow the ebook", v: "Open Library", price: 0, sub: "free, for 2 weeks", url: `https://openlibrary.org${old.key}` });

    // 2. Library
    opts.push({ kind: "library", k: "Borrow the print copy", v: "A library near you", price: 0, sub: "free, if it's on the shelf", url: links.library(b) });

    // 3. Live prices: rent, used, new, ebook
    const KIND = { rent: "Rent", used: "Buy used", new: "Buy new", ebook: "Ebook" };
    live.forEach(o => {
      const rental = o.kind === "ebook" && /rental/i.test(o.label || "");
      const detail = rental ? (o.label.match(/\d+\s*days/i) || ["limited time"])[0] : /^(used|new|ebook)$/i.test(o.label || "") ? "" : (o.label || "").replace(/^(Used|New|Rent),?\s*/i, "");
      const year = o.isbn && o.isbn !== printed ? yearOf(o.isbn) : 0;
      const known = printed || (eds.find(e => e.isbn === o.isbn) || {}).other;
      const ed = o.alt ? (known ? `Different edition${year ? ` (${year})` : ""}. Ask your professor first` : `${year ? `${year} copy. ` : ""}Check it's the right edition`) : year ? `${year} edition` : "";
      opts.push({ kind: o.kind, k: rental ? "Rent the ebook" : KIND[o.kind] || o.label, v: [o.store, detail].filter(Boolean).join(" · "), price: o.total, ed, alt: !!o.alt, short: !!o.short,
        sub: o.short ? "under a semester" : o.shipping ? "with shipping" : o.kind === "ebook" ? "instant" : "free shipping", url: o.url });
    });
    if (!opts.some(o => o.kind === "ebook" && !o.alt)) {
      const picky = edNum || translator(b);
      const found = await appleBooks(b), a = found.find(r => edNum && says({ title: r.trackName })) || found[0];
      const sure = a && (!picky || (edNum && says({ title: a.trackName })));
      if (a) opts.push({ kind: "ebook", k: "Ebook", v: "Apple Books", price: a.price, sub: "instant", ed: sure ? "" : "Check it's the right edition", alt: !sure, url: a.trackViewUrl });
    }
    const forSale = i => i.saleInfo && i.saleInfo.saleability === "FOR_SALE" && i.saleInfo.retailPrice;
    const cheapest = list => list.filter(forSale).sort((x, y) => x.saleInfo.retailPrice.amount - y.saleInfo.retailPrice.amount)[0];
    const play = cheapest(g), playAlt = !play && !opts.some(o => o.kind === "ebook") && cheapest(gSame);
    if (play || playAlt) { const s = (play || playAlt).saleInfo; opts.push({ kind: "ebook", k: "Ebook", v: "Google Play Books", price: s.retailPrice.amount, sub: "instant", ed: playAlt ? "Check it's the right edition" : "", alt: !!playAlt, url: s.buyLink }); }

    // 4. Stores without a public price feed: small links to compare
    b.more = [
      { v: "Amazon", url: links.amazon(b) },
      { v: "AbeBooks", url: links.abebooks(b) },
      // ThriftBooks search jumps to its own default edition, so only offer it when any edition is fine
      ...(anyEdition ? [{ v: "ThriftBooks", url: links.thriftbooks(b) }] : []),
      ...(links.ecampus(b) ? [{ v: "eCampus", url: links.ecampus(b) }] : []),
      ...(live.some(o => o.store === "eBay") ? [] : [{ v: "eBay", url: links.ebay(b) }])
    ];
    b.opts = opts;
    b.done = true;
    return b;
  }

  // ---------- wider web search ----------
  // Runs after the quick prices are on screen, because reading other stores' pages takes a while
  const DEEP = API && (C.deepSearch || /[?&]deep=1\b/.test(location.search));
  const deepLane = lane(4);
  async function deepen(b) {
    if (!DEEP || !b.title || !b.ask) return b;
    try {
      const d = await deepLane(() => timeout(getJSON(`${API}/deep`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b.ask) }), 90000));
      const KIND = { rent: "Rent", used: "Buy used", new: "Buy new", ebook: "Ebook" };
      const best = {};
      (d.offers || []).forEach(o => {
        const alt = o.match !== "yes", key = `${o.store}:${o.kind}`;
        if (b.opts.some(x => x.v.split(" · ")[0] === o.store && x.kind === o.kind)) return;
        if (best[key] && best[key].alt <= alt) return;
        const days = o.kind === "rent" && +((o.label.match(/(\d+)\s*day/i) || [])[1] || 0);
        best[key] = { kind: o.kind, k: KIND[o.kind], v: o.store + (o.label ? ` · ${o.label}` : ""), price: o.total, alt, short: !!days && days < 105, web: true,
          noShip: o.shipping === null && o.kind !== "ebook", ed: alt ? (o.match === "no" ? "Different edition. Ask your professor first" : "Check it's the right edition") : "",
          sub: o.kind === "ebook" ? "instant" : o.shipping === null ? "plus any shipping" : o.shipping ? "with shipping" : "free shipping", url: withTag(o.store, o.url) };
      });
      b.opts.push(...Object.values(best));
      const got = new Set(b.opts.map(x => x.v.split(" · ")[0]));
      b.more = b.more.filter(m => !got.has(m.v));
    } catch {}
    return b;
  }
  function withTag(store, url) {
    if (store === "Amazon" && C.amazonTag) return url + (url.includes("?") ? "&" : "?") + "tag=" + encodeURIComponent(C.amazonTag);
    if (store === "eBay" && C.ebayCampaignId) return url + (url.includes("?") ? "&" : "?") + `mkcid=1&mkrid=711-53200-19255-0&siteid=0&campid=${encodeURIComponent(C.ebayCampaignId)}&toolid=10001&mkevt=1`;
    return wrap(store.toLowerCase(), url);
  }
  // Quick prices first, then the wider search
  async function lookUp(b) {
    await enrich(b);
    b.searching = !!DEEP; rerender(b);
    if (DEEP) { await deepen(b); b.searching = false; rerender(b); }
  }

  // ---------- choosing what to show ----------
  // Format the student wants: "print", "online" or "any". Saved on this device.
  let fmt = "any";
  try { fmt = localStorage.getItem("ss:fmt") || "any"; } catch {}
  const isBorrow = o => o.kind === "library" || o.kind === "borrow" || o.k === "Borrow free";
  const formatOf = o => (o.kind === "library" ? "print" : o.kind === "free" || o.kind === "ebook" || o.kind === "borrow" || o.k === "Borrow free" ? "online" : "print");
  // Buying (or a free copy you keep) comes first; borrowing is a side option because you have to give it back.
  function view(b) {
    const fits = o => fmt === "any" || formatOf(o) === fmt;
    const all = b.opts || [];
    const keep = all.filter(o => !isBorrow(o) && fits(o));
    const rank = o => (o.kind === "free" && o.exact ? 0 : o.kind === "free" ? 2 : (o.alt ? 1.5 : 1) + (o.short ? 0.4 : 0));
    const cost = o => o.price + (o.noShip ? 3.99 : 0); // shipping isn't known, so allow a typical amount
    keep.sort((a, z) => rank(a) - rank(z) || cost(a) - cost(z));
    b.buy = keep;
    b.borrow = all.filter(o => isBorrow(o) && fits(o));
    b.hidden = all.filter(o => !fits(o)).length;
    b.otherFormat = all.filter(o => !isBorrow(o) && !fits(o) && !(o.kind === "free" && !o.exact)).sort((x, y) => x.price - y.price)[0] || null;
    b.best = keep.find(o => rank(o) < 2) || keep[0] || null;
    return b;
  }

  const reserve = b => /reserve/i.test(b.note || "");

  // ---------- rendering ----------
  function card(b) {
    view(b);
    const initials = esc((b.title || "?").replace(/^(the|a|an)\s+/i, "").slice(0, 2));
    const pills = [
      b.status && b.status !== "required" ? `<span class="pill">${esc(b.status)}</span>` : `<span class="pill">Required</span>`,
      b.opts && b.opts.some(o => o.kind === "free") ? `<span class="pill free">Free option</span>` : "",
      b.access_code ? `<span class="pill warn">Access code needed</span>` : ""
    ].join("");
    const meta = [b.authors, b.edition && `${b.edition.replace(/\s*ed(ition)?\.?$/i, "")} edition`, b.isbn && `ISBN ${b.isbn}`].filter(Boolean).map(esc).join(" · ");
    const best = !b.done ? `<div class="best"><span class="what">Checking prices…</span></div>`
      : b.best ? `<div class="best"><b>${b.best.alt ? "Best price, check edition" : "Best pick"}</b><span class="what">${b.best.price > 0 ? esc(b.best.k) + " · " : ""}${esc(b.best.v)}</span><span class="price">${b.best.price === 0 ? "Free" : money(b.best.price)}</span></div>`
      : `<div class="found"><div class="fhead"><span class="tick">✓</span><b>We found this book</b></div><ul class="facts">${[
          b.isbn ? `${b.guessed ? "Best-match" : "Exact"} edition, ISBN ${esc(b.isbn)}` : "Matched by title. Add the ISBN for an exact match",
          `Ready to compare at ${(b.more || []).length} trusted stores`,
          reserve(b) ? "On reserve at your campus library" : "",
          b.otherFormat ? `No ${fmt === "print" ? "physical" : "online"} copy priced today. ${fmt === "print" ? "Online" : "Physical"} copy: ${money(b.otherFormat.price)} at ${esc(b.otherFormat.v.replace(/^Read (it )?free on /, "").split(" · ")[0])}` : b.hidden ? `${b.hidden} more ${b.hidden === 1 ? "option" : "options"} under "Either"` : ""
        ].filter(Boolean).map(f => `<li>${f}</li>`).join("")}</ul></div>`;
    const row = o => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener sponsored"><span><span class="k">${esc(o.k)}</span><span class="v">${esc(o.v)}</span>${o.ed ? `<span class="ed${o.alt ? " alt" : ""}">${esc(o.ed)}</span>` : ""}</span><span class="p ${o.price === 0 ? "free" : ""}">${o.price === 0 ? "Free" : money(o.price)}${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</span></a></li>`;
    const opts = b.buy.map(row).join("");
    const borrow = b.borrow.length ? `<details class="borrow"${!b.best && reserve(b) ? " open" : ""}><summary>Or borrow it free <span>(you give it back)</span></summary><ul class="opts">${b.borrow.map(row).join("")}</ul></details>` : "";
    const more = !(b.more || []).length ? "" : b.best
      ? `<div class="more"><span>Also compare:</span>${b.more.map(m => `<a href="${esc(m.url)}" target="_blank" rel="noopener sponsored">${esc(m.v)}</a>`).join("")}</div>`
      : `<div class="stores"><span class="sl">Check today's price at:</span>${b.more.map(m => `<a href="${esc(m.url)}" target="_blank" rel="noopener sponsored">${esc(m.v)} <span aria-hidden="true">→</span></a>`).join("")}</div>`;
    const fix = b.done ? `<div class="isbnfix">${b.guessed ? "We matched this edition ourselves, so double-check it. " : ""}${b.isbn ? "Wrong book or edition? " : "No ISBN found. "}<button type="button" data-fix="${b.id}">${b.isbn ? "Change ISBN" : "Add ISBN"}</button><span data-fixbox="${b.id}"></span></div>` : "";
    return `<article class="book" id="b${b.id}"><div class="cover">${b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy" onerror="this.remove()">` : ""}${b.cover ? "" : initials}</div><div><h3>${esc(b.title || "Book " + b.isbn)}</h3><div class="meta">${meta}</div><div class="pills">${pills}</div>${b.note ? `<div class="note">${esc(b.note)}</div>` : ""}${best}${opts ? `<ul class="opts">${opts}</ul>` : ""}${b.searching ? `<div class="hunt" role="status">Searching more stores…</div>` : ""}${more}${borrow}${fix}</div></article>`;
  }

  function renderAll(courses) {
    const list = $("list");
    list.innerHTML = courses.map(c => (c.name ? `<h2 class="course">${esc(c.name)}</h2>` : "") + c.books.map(card).join("")).join("");
    requestAnimationFrame(() => list.querySelectorAll(".book").forEach((el, i) => setTimeout(() => el.classList.add("in"), reduce ? 0 : i * 120)));
    summary();
  }
  function rerender(b) {
    const el = $("b" + b.id); if (!el) return;
    el.outerHTML = card(b);
    const n = $("b" + b.id); n.classList.add("in");
    summary();
  }
  function countUp(el, to, fmt) {
    if (reduce) { el.textContent = fmt(to); return; }
    const from = parseFloat(el.dataset.v || "0"), t0 = performance.now();
    el.dataset.v = to;
    const tick = t => { const p = Math.min(1, (t - t0) / 700), e = 1 - (1 - p) ** 3; el.textContent = fmt(from + (to - from) * e); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  function summary() {
    books.forEach(view);
    const req = books.filter(b => b.status !== "optional");
    countUp($("nBooks"), books.length, n => Math.round(n));
    countUp($("nFree"), books.filter(b => b.opts && b.opts.some(o => o.kind === "free")).length, n => Math.round(n));
    let total = 0, unknown = false;
    req.forEach(b => { if (b.best && typeof b.best.price === "number") total += b.best.price; else unknown = true; });
    const anyPrice = books.some(b => b.best);
    $("lowLabel").textContent = anyPrice ? "lowest prices we found" : "stores to compare per book";
    if (anyPrice || !books.every(b => b.done)) countUp($("lowTotal"), total, n => "$" + Math.round(n) + (unknown && books.every(b => b.done) ? "+" : ""));
    else countUp($("lowTotal"), Math.max(0, ...books.map(b => (b.more || []).length)), n => Math.round(n));
  }

  // ---------- main flow ----------
  const msgs = ["Reading your syllabus…", "Finding every required book…", "Checking for free copies…", "Comparing prices…"];
  let msgTimer;
  function loading(on) {
    $("loading").classList.toggle("on", on); $("go").disabled = on;
    clearInterval(msgTimer);
    if (on) { let i = 0; $("loadMsg").textContent = msgs[0]; msgTimer = setInterval(() => { i = Math.min(i + 1, msgs.length - 1); $("loadMsg").textContent = msgs[i]; }, 1600); }
  }
  function showErr(m) { $("err").textContent = m; $("err").hidden = !m; }

  async function extract() {
    const text = $("text").value;
    if (API) {
      try {
        return await getJSON(`${API}/extract`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mode === "file" ? (pdfData ? { pdf: pdfData } : { images }) : { text }) });
      } catch (e) {
        if (e.status !== 503 || mode === "file") throw e;
      }
    }
    if (mode === "file") throw new Error("Reading files is switching on soon. For now, copy the syllabus text and paste it here.");
    const isbns = isbnsIn(text);
    if (!isbns.length) throw new Error("Our AI reader is switching on soon. For now we can only find books by ISBN, so paste text that includes the ISBNs, or add books one by one below.");
    return { books: isbns.map(isbn => ({ isbn, title: "", authors: "", edition: "", status: "required", access_code: false, openstax_slug: "", note: "" })) };
  }

  async function run() {
    showErr("");
    if (mode === "paste" && $("text").value.trim().length < 10) return showErr("Paste your syllabus first, or tap “Try a sample”.");
    if (mode === "file" && !pdfData && !images.length) return showErr("Choose a PDF, photo or screenshot first.");
    loading(true); $("results").hidden = true;
    try {
      const data = await extract();
      books = (data.books || []).map(b => ({ ...b, id: ++uid, openstaxIsSame: !!b.openstax_exact || /openstax/i.test((b.authors || "") + " " + (b.title || "")) }));
      if (!books.length) throw new Error("We couldn't find any books in that. Try pasting the “Required texts” or “Course materials” section.");
      loading(false);
      $("results").hidden = false;
      const groups = [];
      books.forEach(b => { let g = groups.find(x => x.name === (b.course || "")); if (!g) groups.push(g = { name: b.course || "", books: [] }); g.books.push(b); });
      renderAll(groups);
      $("results").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      await Promise.all(books.map(lookUp));
      summary(); save();
    } catch (e) {
      loading(false);
      showErr(e.message || "Something went wrong. Please try again.");
    }
  }

  async function addBook(value) {
    value = value.trim(); if (!value) return;
    const isbn = validIsbn(value) ? to13(value) : "";
    const b = { id: ++uid, course: "", isbn, title: isbn ? "" : value, authors: "", edition: "", status: "required", access_code: false, openstax_slug: "", note: "" };
    books.push(b);
    $("list").insertAdjacentHTML("beforeend", card(b));
    $("b" + b.id).classList.add("in");
    await lookUp(b); save();
  }

  // ---------- events ----------
  document.querySelectorAll("[data-tab]").forEach(t => t.addEventListener("click", () => {
    mode = t.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === t));
    document.querySelectorAll("[data-panel]").forEach(p => p.hidden = p.dataset.panel !== mode);
    showErr("");
  }));
  async function shrink(file) {
    // Phone photos are huge. Resize to a size the AI reads well and that uploads fast.
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }
  async function takeFiles(list) {
    const files = [...(list || [])];
    if (!files.length) return;
    pdfData = null; images = []; $("thumbs") && $("thumbs").remove();
    const pdf = files.find(f => f.type === "application/pdf");
    if (pdf) {
      if (pdf.size > 10 * 1024 * 1024) return showErr("That PDF is over 10 MB. Paste the text instead.");
      const r = new FileReader();
      r.onload = () => { pdfData = String(r.result).split(",")[1]; $("dropLabel").textContent = "✓ " + pdf.name; showErr(""); };
      r.readAsDataURL(pdf);
      return;
    }
    const pics = files.filter(f => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, 6);
    if (!pics.length) return showErr("That isn't a PDF or a picture. Try one of those, or paste the text.");
    $("dropLabel").textContent = "Getting your pictures ready…";
    try {
      const urls = await Promise.all(pics.map(shrink));
      images = urls.map(u => ({ media_type: "image/jpeg", data: u.split(",")[1] }));
      $("dropLabel").textContent = `✓ ${images.length} picture${images.length > 1 ? "s" : ""} ready`;
      $("drop").insertAdjacentHTML("beforeend", `<div class="thumbs" id="thumbs">${urls.map(u => `<img src="${u}" alt="">`).join("")}</div>`);
      showErr("");
    } catch {
      $("dropLabel").textContent = "Drop your syllabus here";
      showErr("We couldn't open that picture. Try a screenshot, or a JPG or PNG photo.");
    }
  }
  $("file").addEventListener("change", e => takeFiles(e.target.files));
  const drop = $("drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => takeFiles(e.dataTransfer.files));
  document.addEventListener("paste", e => {
    const f = [...(e.clipboardData && e.clipboardData.files || [])];
    if (f.length && f.some(x => x.type.startsWith("image/"))) { document.querySelector('[data-tab="file"]').click(); takeFiles(f); }
  });

  // ---------- save, copy, share, email ----------
  const KEY = "ss:last";
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), books: books.filter(b => b.done) })); } catch {}
  }
  function listText() {
    const lines = ["My books (found with Syllabus Saver):", ""];
    books.forEach(b => {
      lines.push(`• ${b.title || "ISBN " + b.isbn}${b.edition ? ` (${b.edition.replace(/\s*ed(ition)?\.?$/i, "")} ed.)` : ""}${b.isbn ? ` ISBN ${b.isbn}` : ""}`);
      if (b.best) lines.push(`  Best pick: ${b.best.v}${typeof b.best.price === "number" ? ` (${b.best.price === 0 ? "free" : money(b.best.price)})` : ""} ${b.best.url}`);
    });
    lines.push("", "Find yours: " + new URL("./", location.href).href);
    return lines.join("\n");
  }
  function profMail() {
    const withEd = books.filter(b => b.status !== "optional" && b.title);
    const names = withEd.map(b => `- ${b.title}${b.edition ? `, ${b.edition.replace(/\s*ed(ition)?\.?$/i, "")} edition` : ""}`).join("\n");
    const body = `Hi Professor,\n\nI'm getting ready for your class and want to keep my book costs down. Would an older edition of these be OK, or do I need the exact edition listed?\n\n${names}\n\nThank you!`;
    return `mailto:?subject=${encodeURIComponent("Question about the required books")}&body=${encodeURIComponent(body)}`;
  }
  function flash(el, msg) { const t = el.textContent; el.textContent = msg; el.classList.add("ok"); setTimeout(() => { el.textContent = t; el.classList.remove("ok"); }, 1800); }
  const fmtBtns = document.querySelectorAll("[data-fmt]");
  const markFmt = () => fmtBtns.forEach(x => x.setAttribute("aria-checked", String(x.dataset.fmt === fmt)));
  markFmt();
  fmtBtns.forEach(btn => btn.addEventListener("click", () => {
    fmt = btn.dataset.fmt;
    try { localStorage.setItem("ss:fmt", fmt); } catch {}
    markFmt();
    books.forEach(b => { if ($("b" + b.id)) rerender(b); });
  }));
  $("copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(listText()); flash($("copy"), "Copied ✓"); }
    catch { showErr("Couldn't copy here. Try a different browser."); }
  });
  if (navigator.share) {
    $("share").hidden = false;
    $("share").addEventListener("click", () => navigator.share({ title: "My textbook list", text: listText() }).catch(() => {}));
  }
  $("prof").addEventListener("click", e => { e.currentTarget.href = profMail(); });
  $("again").addEventListener("click", () => {
    $("results").hidden = true; books = []; $("list").innerHTML = "";
    $("text").value = ""; pdfData = null; images = []; $("thumbs") && $("thumbs").remove(); $("dropLabel").textContent = "Drop your syllabus here";
    $("input").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  });
  try {
    const last = JSON.parse(localStorage.getItem(KEY) || "null");
    if (last && last.books && last.books.length && Date.now() - last.at < 60 * 864e5) {
      const n = last.books.length;
      $("backMsg").textContent = `Welcome back. Your last list had ${n} book${n > 1 ? "s" : ""}.`;
      $("back").hidden = false;
      $("restore").addEventListener("click", () => {
        // Prices change daily, so look them up again instead of showing old ones
        books = last.books.map(b => ({ ...b, id: ++uid, done: false, opts: [], more: [], best: null }));
        const groups = [];
        books.forEach(b => { let g = groups.find(x => x.name === (b.course || "")); if (!g) groups.push(g = { name: b.course || "", books: [] }); g.books.push(b); });
        $("back").hidden = true; $("results").hidden = false;
        renderAll(groups);
        $("results").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        Promise.all(books.map(lookUp)).then(() => { summary(); save(); });
      });
    }
  } catch {}
  $("go").addEventListener("click", run);
  $("addForm").addEventListener("submit", e => { e.preventDefault(); addBook($("addInput").value); $("addInput").value = ""; });
  $("list").addEventListener("click", e => {
    const id = e.target.dataset && e.target.dataset.fix; if (!id) return;
    const box = document.querySelector(`[data-fixbox="${id}"]`);
    box.innerHTML = ` <input aria-label="New ISBN" inputmode="numeric" style="min-height:36px;border:2px solid var(--line);border-radius:8px;padding:0 8px;font:inherit;background:var(--card);color:var(--ink);width:170px" placeholder="ISBN from the syllabus">`;
    const inp = box.querySelector("input"); inp.focus();
    inp.addEventListener("keydown", async ev => {
      if (ev.key !== "Enter") return;
      if (!validIsbn(inp.value)) { inp.style.borderColor = "var(--acc)"; return; }
      const b = books.find(x => x.id == id);
      Object.assign(b, { isbn: to13(inp.value), title: "", authors: "", cover: "", guessed: false, done: false, opts: [], best: null });
      rerender(b); await lookUp(b); save();
    });
  });
  $("sample").addEventListener("click", () => {
    document.querySelector('[data-tab="paste"]').click();
    $("text").value = `ECON 101: Principles of Economics, Spring 2027
Prof. R. Alvarez, MWF 10:00-10:50

Required text: Principles of Economics 3e, by Greenlaw, Shapiro and MacDonald (OpenStax). Free online.

ENG 210: The American Novel
Required books (any edition is fine):
- F. Scott Fitzgerald, The Great Gatsby (Scribner) ISBN 9780743273565
- Toni Morrison, Beloved (Vintage)

BIO 150: Introductory Biology
Required: Campbell Biology, 12th edition, Urry et al. ISBN 978-0-13-518874-3
You will also need a Mastering Biology access code for weekly homework.
Recommended: a lab notebook.`;
    $("text").focus();
  });
  if (location.hash === "#sample") $("sample").click();
})();
