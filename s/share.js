// iTeam share page. The link is …/s/#<id>.<key>. The key never leaves this browser: everything is unlocked and locked
// here (AES-256-GCM), and the server only stores locked files. See relay/share.go in the app's repository.
(() => {
  "use strict";
  const local = location.hostname === "localhost";
  const RELAY = (local && new URLSearchParams(location.search).get("relay")) || "https://relay.iteamchat.in";
  const $ = (id) => document.getElementById(id);
  const main = $("main"), enc = new TextEncoder(), dec = new TextDecoder();

  /** el("p", {class:"soft"}, "text", child…) — text is always text, never markup. */
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, "");
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c);
    return e;
  }
  const show = (...kids) => { main.replaceChildren(...kids.flat().filter(Boolean)); };
  const head = (h, p) => { $("h1").textContent = h; $("lead").textContent = p || ""; $("lead").hidden = !p; };
  const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : n + " B";
  const day = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const clock = (d) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

  // ---- get the app
  const ua = navigator.userAgent;
  const phone = /android/i.test(ua) ? "android" : /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : /windows/i.test(ua) ? "win" : "";
  const stores = [
    ["ios", "iPhone and iPad", "App Store", "https://apps.apple.com/app/iteam-chat/id6836669739"],
    ["android", "Android", "Beta download", "https://iteamchat.in/get.html"],
    ["win", "Windows PC", "Download", "https://iteamchat.in/get.html"],
  ].sort((a, b) => (b[0] === phone) - (a[0] === phone));
  $("stores").append(...stores.map(([id, name, how, url]) => el("a", { href: url, target: "_blank", rel: "noopener", class: id === phone ? "first" : null }, name, el("span", {}, how))));

  // ---- the link
  const m = /^#(s[a-z0-9]{19})\.([A-Za-z0-9_-]{43})$/.exec(location.hash);
  const id = m && m[1], keyText = m && m[2];
  let key, access, info, page, skew = 0, sent = null;

  const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const makeAccess = async (pin) => hex(await crypto.subtle.digest("SHA-256", enc.encode(`iteam-share|${keyText}|${pin}`)));
  async function open(buf, name) {
    const b = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: enc.encode(name) }, key, b.subarray(12));
  }
  async function seal(plain, name) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(name) }, key, plain));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return out;
  }

  class Stop extends Error { constructor(code, body) { super(body.error || String(code)); this.code = code; this.body = body; } }
  /** One request, with progress for files (0…1). */
  function call(method, path, body, progress) {
    return new Promise((ok, no) => {
      const x = new XMLHttpRequest();
      x.open(method, RELAY + "/v1/share/" + id + path);
      x.responseType = "arraybuffer";
      if (access) x.setRequestHeader("X-Share-Access", access);
      const tell = (e) => { if (progress && e.lengthComputable) progress(e.loaded / e.total); };
      if (body) x.upload.onprogress = tell; else x.onprogress = tell;
      x.onerror = () => no(new Stop(0, { error: "offline" }));
      x.onload = () => {
        if (x.status >= 200 && x.status < 300) return ok(x.response);
        let b = {}; try { b = JSON.parse(dec.decode(x.response)); } catch { /* not JSON */ }
        no(new Stop(x.status, b));
      };
      x.send(body || null);
    });
  }

  function closed() {
    page = null; $("time").hidden = true; $("get").hidden = false;
    document.title = "This link has closed";
    head("This link has closed", "Its time is over, or the sender closed it. Ask the person who sent it for a new link.");
    show();
  }
  function trouble(e, again) {
    if (e instanceof Stop && e.code === 410) return closed();
    const text = e instanceof Stop && e.code === 0 ? "No connection. Check your internet and try again."
      : e instanceof Stop && (e.code === 429 || e.code >= 500) ? "The server is busy. Try again in a minute."
      : "This could not be opened. Copy the whole link from the message and try again.";
    head("Not opened yet"); show(el("p", { class: "err" }, text), again && el("button", { class: "big", type: "button", onclick: again }, "Try again"));
  }

  function tick() {
    if (!info || !page || sent) return;
    const left = info.expires - (Date.now() + skew);
    if (left <= 0) return closed();
    const h = Math.floor(left / 3600000), min = Math.floor(left / 60000) % 60;
    $("time").textContent = h >= 48 ? `Closes in ${Math.floor(h / 24)} days` : h >= 1 ? `Closes in ${h} h ${min} min` : `Closes in ${Math.max(1, min)} min`;
    $("time").classList.remove("ok"); $("time").hidden = false;
  }
  setInterval(tick, 15000);
  document.addEventListener("visibilitychange", tick);

  async function start() {
    if (!m || !window.crypto || !crypto.subtle) {
      $("get").hidden = false;
      head(location.hash ? "This link is not complete" : "iTeam Chat", location.hash ? "Copy the whole link from the message and open it again." : "Links that people share from iTeam open here.");
      return show();
    }
    head("Opening…"); show();
    try {
      key = await crypto.subtle.importKey("raw", unb64(keyText), "AES-GCM", false, ["encrypt", "decrypt"]);
      info = JSON.parse(dec.decode(await call("GET", "")));
      skew = info.now - Date.now();
      if (info.state !== "open") return closed();
      if (info.pin) return askPin();
      access = await makeAccess("");
      await load();
    } catch (e) { trouble(e, start); }
  }

  function askPin(problem) {
    head("Enter the PIN", "The sender gave you a 4-digit PIN for this link.");
    const inp = el("input", { type: "tel", id: "pin", inputmode: "numeric", autocomplete: "off", maxlength: "4", required: true });
    const go = async () => {
      const pin = inp.value.replace(/\D/g, "");
      if (pin.length !== 4) return askPin("The PIN has 4 digits.");
      access = await makeAccess(pin);
      try { await load(); } catch (e) {
        if (e instanceof Stop && e.code === 403) return askPin("That PIN is not right. Check it with the sender.");
        trouble(e, start);
      }
    };
    show(problem && el("p", { class: "err", role: "alert" }, problem),
      el("form", { class: "list pin", onsubmit: (e) => { e.preventDefault(); go(); } }, el("label", { class: "l", for: "pin" }, "PIN"), inp, el("button", { class: "big", type: "submit" }, "Open")));
    inp.focus();
  }

  async function load() {
    page = JSON.parse(dec.decode(await open(await call("GET", "/f/page"), "page")));
    $("get").hidden = false;
    draw(); tick();
  }

  const forWhom = () => (page.to ? `For ${page.to}. ` : "") + "You don't need an account.";

  function draw() {
    sent = null;
    const caseLink = page.kind === "case" && page.ask && page.ask.length;
    head(caseLink ? `${page.from} asks for an update on this case` : page.kind === "case" ? `${page.from} shared a case with you` : `${page.from} sent you ${(page.files || []).length > 1 ? "documents" : "a document"}`, forWhom());
    document.title = page.title || "Shared with you on iTeam Chat";
    show(
      page.kind === "case" ? el("section", { class: "list" }, el("h2", {}, page.title), facts(page.lines)) : null,
      page.note ? el("p", { class: "note" }, page.note) : null,
      (page.files || []).length ? el("section", { class: "list" }, page.files.map(docCard), el("p", { class: "small" }, `After ${endText()} this link stops and the files are removed from the server.`)) : null,
      page.ask && page.ask.length ? answerForm() : null);
  }
  const endText = () => { const d = new Date(info.expires - skew); return `${clock(d)} on ${day(d)}`; };
  const facts = (lines) => lines && lines.length ? el("dl", { class: "facts" }, lines.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))) : null;

  function docCard(f) {
    const btn = el("button", { class: "big", type: "button" }, "Download"), box = el("div", { class: "doc" }, el("div", {}, el("h2", {}, f.name), el("p", { class: "soft" }, size(f.size))), btn);
    let url = null;
    const save = () => { const a = el("a", { href: url, download: f.name }); document.body.append(a); a.click(); a.remove(); };
    btn.addEventListener("click", async () => {
      if (url) return save();
      btn.disabled = true; btn.textContent = "Downloading…";
      try {
        const plain = await open(await call("GET", "/f/" + f.n, null, (p) => { btn.textContent = `Downloading ${Math.round(p * 100)}%`; }), f.n);
        const type = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(f.type) ? f.type : "application/octet-stream";
        url = URL.createObjectURL(new Blob([plain], { type }));
        if (type.startsWith("image/")) box.prepend(el("img", { src: url, alt: f.name }));
        else if (type === "application/pdf") box.append(el("a", { class: "line", href: url, target: "_blank", rel: "noopener", style: "text-decoration:none" }, "Open it here"));
        save(); btn.textContent = "Download again";
      } catch (e) {
        if (e instanceof Stop && e.code === 410) return closed();
        btn.textContent = "Not downloaded. Try again";
      }
      btn.disabled = false;
    });
    return box;
  }

  // ---- the answer
  const rid = (() => {
    const make = () => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => "abcdefghijklmnopqrstuvwxyz012345"[b & 31]).join("");
    try { const k = "iteam.share." + id; const had = sessionStorage.getItem(k); if (had) return had; const n = make(); sessionStorage.setItem(k, n); return n; } catch { return make(); }
  })();
  const kept = { by: "", what: "", next: "", time: "", note: "", files: [] };

  function answerForm() {
    const ask = new Set(page.ask), form = el("form", { class: "list", style: "gap:20px", novalidate: true });
    if (!kept.by) kept.by = page.to || "";
    const field = (name, label, node) => { node.id = "a-" + name; node.value = kept[name]; node.addEventListener("input", () => { kept[name] = node.value; }); return el("div", {}, el("label", { class: "l", for: node.id }, label), node); };
    const err = el("p", { class: "err", role: "alert", hidden: true });
    const list = el("div", { class: "list" });
    const files = () => list.replaceChildren(...kept.files.map((f, i) => el("div", { class: "file" }, el("b", {}, f.name), el("span", { class: "soft" }, size(f.size)), el("button", { type: "button", "aria-label": "Remove " + f.name, onclick: () => { kept.files.splice(i, 1); files(); } }, "Remove"))));
    const pick = el("input", { type: "file", multiple: true, hidden: true, onchange: () => { kept.files = kept.files.concat([...pick.files]).slice(0, 10); pick.value = ""; files(); } });
    const send = el("button", { class: "big", type: "submit" }, page.kind === "case" ? "Send update" : "Send");
    if (ask.has("what")) form.append(el("fieldset", {}, el("legend", {}, "What happened?"), el("div", { class: "chips" }, (page.choices || []).map((c) => el("label", {}, el("input", { type: "radio", name: "what", value: c, checked: kept.what === c, onchange: () => { kept.what = c; } }), el("span", {}, c))))));
    if (ask.has("next")) form.append(el("div", { class: "two" }, field("next", "Next date", el("input", { type: "date" })), field("time", "Time", el("input", { type: "time" }))));
    if (page.kind !== "case") form.append(el("h2", {}, "Send something back"));
    form.append(field("note", ask.has("what") ? "Details" : "Message", el("textarea", { rows: "3", maxlength: "4000" })));
    if (ask.has("files")) { files(); form.append(el("div", { class: "list" }, el("span", { style: "font-weight:700" }, "Papers"), list, pick, el("button", { class: "line", type: "button", onclick: () => pick.click() }, "Add a photo or file"))); }
    form.append(field("by", "Your name", el("input", { type: "text", autocomplete: "name", maxlength: "80" })), err, send,
      el("p", { class: "small" }, `Only ${page.from} receives this, and checks it before it is added.`));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); err.hidden = true;
      const stop = (t) => { err.textContent = t; err.hidden = false; err.scrollIntoView({ block: "center" }); };
      if (!kept.by.trim()) return stop("Write your name, so the sender knows who answered.");
      if (!kept.what && !kept.next && !kept.note.trim() && !kept.files.length) return stop("There is nothing to send yet. Choose what happened, write a message or add a file.");
      send.disabled = true;
      try {
        const total = kept.files.reduce((n, f) => n + f.size, 0) || 1; let done = 0; const refs = [];
        for (let i = 0; i < kept.files.length; i++) {
          const f = kept.files[i], n = "f" + i;
          send.textContent = "Sending…";
          await call("PUT", `/r/${rid}/${n}`, await seal(await f.arrayBuffer(), `${rid}.${n}`), (p) => { send.textContent = `Sending ${Math.min(99, Math.round((done + p * f.size) / total * 100))}%`; });
          done += f.size; refs.push({ n, name: f.name.slice(0, 160), size: f.size, type: f.type || "application/octet-stream" });
        }
        const a = { v: 1, by: kept.by.trim(), what: kept.what, next: kept.next, time: kept.time, note: kept.note.trim(), files: refs, at: Date.now() + skew };
        await call("PUT", `/r/${rid}/page`, await seal(enc.encode(JSON.stringify(a)), `${rid}.page`));
        done2(a);
      } catch (x) {
        send.disabled = false; send.textContent = page.kind === "case" ? "Send update" : "Send";
        if (x instanceof Stop && x.code === 410) return closed();
        stop(x instanceof Stop && x.code === 413 ? `These files are too big for this link. Together they can be up to ${size(x.body.maxBytes || 0)}.` : "Not sent. Check your internet and try again. Nothing you wrote is lost.");
      }
    });
    return form;
  }

  function done2(a) {
    sent = a;
    const d = a.next ? new Date(a.next + "T00:00") : null;
    $("time").textContent = "Sent at " + clock(new Date()); $("time").classList.add("ok"); $("time").hidden = false;
    head(`${page.from} has your ${page.kind === "case" ? "update" : "answer"}`, page.title);
    show(el("section", { class: "list" }, facts([["What happened", a.what], ["Next date", d ? day(d) + (a.time ? ", " + clock(new Date(a.next + "T" + a.time)) : "") : ""], ["Details", a.note], ["Papers", a.files.map((f) => f.name).join("\n")]].filter((x) => x[1])),
      el("button", { class: "line", type: "button", onclick: () => { draw(); tick(); } }, "Change what I sent"), el("p", { class: "small" }, `You can change it until ${endText()}.`)));
    scrollTo(0, 0);
  }

  addEventListener("hashchange", () => location.reload());
  start();
})();
