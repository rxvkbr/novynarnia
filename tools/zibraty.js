#!/usr/bin/env node
// Канцелярія Відділу новин: збирає видання «Новинарні» з офіційних наказів (visnyk/) і публікацій (publikatsii/).
//   node tools/zibraty.js --vydaty <тека>   — записати novynarnia.html і додатки (kolonka-*.html) у теку, наприклад у корінь minvaibvet;
//                                            якщо в теці є index.html з місцями для Газети, оновити й стрічку Газети в ньому
//                                            і полицю «Лонгріди» (колонки, рубрика kolonky), якщо в ньому є місце <!--ЛОНГРІДИ-->
//   node tools/zibraty.js --reiestr         — переписати REIESTR.md з наказів, публікацій і Газети
//   node tools/zibraty.js --perevirka       — перевірити накази, публікації, переклади й реєстр; вийти з помилкою, якщо щось не так
// Без залежностей: тільки Node 18+.
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const LANGS = ["en", "nl", "pl", "de", "ru", "ar", "zh"];        // мова оригіналу — українська, файл uk.md
const REPO = "rxvkbr/novynarnia";
const PRYIMALNIA = `https://github.com/${REPO}/discussions`;   // Приймальня громадян: GitHub Discussions цього репозиторію
// посилання «обговорити»: нове звернення в рубриці general із заголовком «Публікація № NNN: …» або «Наказ № NNN: …»
const obhovoryty = (n) => `${PRYIMALNIA}/new?category=general&title=${encodeURIComponent(`Публікація № ${n.meta.номер}: ${n.title}`)}`;
const obhovorytyAkt = (a) => `${PRYIMALNIA}/new?category=general&title=${encodeURIComponent(`Наказ № ${a.meta.номер}: ${a.title}`)}`;
const POLIA = ["номер", "дата", "дата_показу", "рубрики", "мітка", "хвилин"];   // обов'язкові реквізити публікації
const POLIA_AKTA = ["номер", "дата_показу"];                                   // обов'язкові реквізити офіційного наказу

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => esc(s).replace(/"/g, "&quot;");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

// публікація чи наказ: реквізити між рядками "---", далі "# Заголовок" і абзаци, розділені порожнім рядком
function parse(text, file) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: немає реквізитів між рядками ---`);
  const meta = {};
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue;
    const i = line.indexOf(":");
    if (i < 0) throw new Error(`${file}: незрозумілий рядок реквізитів «${line}»`);
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, ...body(m[2], file) };
}
function body(text, file) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim().replace(/\s*\n\s*/g, " ")).filter(Boolean);
  if (!blocks.length || !blocks[0].startsWith("# ")) throw new Error(`${file}: перший рядок тексту має бути «# Заголовок»`);
  return { title: blocks[0].slice(2).trim(), paras: blocks.slice(1) };
}
const isMore = (p) => p === "<!-- далі -->";
const isSrc = (p) => p.startsWith("Джерела:");
const translatable = (paras) => paras.filter((p) => !isMore(p) && !isSrc(p));

// Публікації (колонки й статті) лежать у publikatsii/, офіційні накази — у visnyk/. Тека nakazy/ лишилася
// лише з заглушками за старими адресами, канцелярія її не читає.
function load(teka = "publikatsii") {
  const dir = path.join(ROOT, teka);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!fs.statSync(path.join(dir, name)).isDirectory()) continue;
    const file = `${teka}/${name}/uk.md`;
    const n = parse(read(teka, name, "uk.md"), file);
    n.dir = name; n.file = file; n.teka = teka; n.tr = {};
    for (const L of LANGS) {
      const p = path.join(dir, name, L + ".md");
      if (fs.existsSync(p)) n.tr[L] = body(fs.readFileSync(p, "utf8"), `${teka}/${name}/${L}.md`);
    }
    out.push(n);
  }
  return out;
}
const loadAkty = () => load("visnyk");
// Газета: короткі повідомлення стрічки «Терміново» й «Вісника» на головній сторінці застосунку (index.html).
// Кожне лежить у hazeta/NNN-…/: stattia.html (розмітка як у застосунку), pasport.json (номер і блок), pereklad.json (рядки сімома мовами).
const BLOKY = { terminovo: "ГАЗЕТА:ТЕРМІНОВО", visnyk: "ГАЗЕТА:ВІСНИК" };
function loadHazeta() {
  const dir = path.join(ROOT, "hazeta");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().filter((n) => fs.statSync(path.join(dir, n)).isDirectory()).map((name) => {
    const h = { dir: name, file: `hazeta/${name}` };
    h.pasport = JSON.parse(read("hazeta", name, "pasport.json"));
    h.html = read("hazeta", name, "stattia.html").trim();
    h.pereklad = JSON.parse(read("hazeta", name, "pereklad.json"));
    const t = h.html.match(/<span class="tag">([\s\S]*?)<\/span>/), z = h.html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
    const plainText = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
    h.mitka = t ? plainText(t[1]) : ""; h.title = z ? plainText(z[1]) : "";
    return h;
  });
}
function checkHazeta(hz) {
  const errs = [], warns = [];
  hz.forEach((h, i) => {
    const want = String(i + 1).padStart(3, "0");
    if (h.pasport.номер !== want) errs.push(`${h.file}: номер ${h.pasport.номер}, а за реєстром має бути ${want}`);
    if (!h.dir.startsWith(want + "-")) errs.push(`${h.file}: тека має починатися з номера ${want}-`);
    if (!BLOKY[h.pasport.блок]) errs.push(`${h.file}: блок має бути ${Object.keys(BLOKY).join(" або ")}`);
    if (!/^<article[\s>][\s\S]*<\/article>$/.test(h.html) || (h.html.match(/<article[\s>]/g) || []).length !== 1) errs.push(`${h.file}/stattia.html: має містити рівно одну статтю <article>…</article>`);
    if (!h.title) errs.push(`${h.file}/stattia.html: немає заголовка <h3>`);
    for (const f of ["попередні_редакції", "вилучені_рядки"]) {
      const v = h.pasport[f];
      if (v !== undefined && (!Array.isArray(v) || !v.every((x) => /^[0-9a-f]{64}$/.test(x)))) errs.push(`${h.file}/pasport.json: «${f}» — список відбитків SHA-256`);
    }
    for (const L of LANGS) if (!h.pereklad[L]) warns.push(`${h.file}/pereklad.json: немає мови ${L}`);
  });
  return { errs, warns };
}
const norm = (s) => s.replace(/\s+/g, " ").trim();
// Відбиток тексту (SHA-256 від тексту зі зведеними пробілами). Попередні редакції й вилучені рядки зберігаються
// в pasport.json лише відбитками: так канцелярія впізнає старий текст у застосунку, а сам він тут не лишається.
const vidbytok = (s) => require("crypto").createHash("sha256").update(norm(s), "utf8").digest("hex");
const articles = (s) => s.match(/<article[\s>][\s\S]*?<\/article>/g) || [];
// Запобіжник: якщо в застосунку з'явився текст, якого немає тут (його додали або виправили просто в minvaibvet),
// видання зупиняється, щоб не стерти його. Такий текст спершу треба перенести сюди.
function guard(where, current, fresh, label, known = new Set()) {
  const have = new Set(fresh.map(norm));
  const lost = current.filter((a) => !have.has(norm(a)) && !known.has(vidbytok(a)));
  if (lost.length) {
    const names = lost.map((a) => "«" + label(a) + "»").join(", ");
    throw new Error(`${where}: є тексти, яких немає в ${REPO}: ${names}. Перенесіть їх у репозиторій Відділу новин, і наступне видання їх збереже (або запустіть з --syloiu, щоб стерти).`);
  }
}
const h2text = (a) => ((a.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/) || [, "без заголовка"])[1]).replace(/<[^>]+>/g, "").trim().slice(0, 80);
function vydatyHazeta(file, hz, force) {
  let page = fs.readFileSync(file, "utf8"), changed = false;
  for (const [blok, mark] of Object.entries(BLOKY)) {
    const re = new RegExp(`(<!--${mark}-->)([\\s\\S]*?)(\\n([ \\t]*)<!--/${mark}-->)`);
    const m = page.match(re);
    if (!m) throw new Error(`index.html: немає місця <!--${mark}--> … <!--/${mark}-->`);
    const ind = m[4];
    const fresh = hz.filter((h) => h.pasport.блок === blok).reverse().map((h) => h.html);
    const known = new Set(hz.flatMap((h) => h.pasport["попередні_редакції"] || []));
    if (!force) guard(`index.html, ${mark}`, articles(m[2]), fresh, h2text, known);
    const body = fresh.map((a) => "\n" + ind + a).join("");
    if (body !== m[2]) { page = page.replace(re, (all, a, b, c) => a + body + c); changed = true; }
  }
  // словник сторінки: дописати рядки Газети, яких у ньому ще немає; наявні переклади не чіпати
  const open = '<script type="application/json" id="i18n">', i = page.indexOf(open), j = page.indexOf("</script>", i);
  if (i < 0) throw new Error("index.html: немає словника i18n");
  const raw = page.slice(i + open.length, j), d = JSON.parse(raw);
  let added = 0;
  // рядки попередніх редакцій прибрати зі словника, щоб старий текст не лишався й там
  const gone = new Set(hz.flatMap((h) => h.pasport["вилучені_рядки"] || []));
  if (gone.size) for (const L of Object.keys(d)) for (const k of Object.keys(d[L])) if (gone.has(vidbytok(k))) { delete d[L][k]; added++; }
  for (const h of hz) for (const L of Object.keys(h.pereklad)) {
    d[L] = d[L] || {};
    for (const [k, v] of Object.entries(h.pereklad[L])) if (!(k in d[L])) { d[L][k] = v; added++; }
  }
  if (added) { page = page.slice(0, i + open.length) + JSON.stringify(d).replace(/<\//g, "<\\/") + page.slice(j); changed = true; }
  if (changed) fs.writeFileSync(file, page);
  return changed;
}

// Полиця «Лонгріди» на головній: усі публікації з рубрикою kolonky, нові зліва. Картка веде на додаток (kolonka-….html),
// а якщо додатка немає, то на сам наказ у «Новинарні» (novynarnia.html#якір: сторінка показує його самого, повністю). Під заголовком перший абзац наказу.
const LR = "ЛОНГРІДИ";
const isKolonka = (n) => n.meta.рубрики.split(/\s+/).includes("kolonky");
const lrHref = (n) => n.meta.додаток || (n.meta.якір ? `novynarnia.html#${n.meta.якір}` : "novynarnia.html");
const lrGo = (n) => n.meta.посилання || "Читати колонку →";
const lrFirst = (n) => translatable(n.paras)[0] || "";
function lrCard(n) {
  const href = escAttr(lrHref(n));
  return `<article class="lr"><span class="tag">Колонка</span><h3><a href="${href}">${esc(n.title)}</a></h3><p>${esc(plain(lrFirst(n)))}</p><a class="lr-go mono" href="${href}">${esc(lrGo(n))}</a></article>`;
}
function vydatyLongridy(file, nakazy, sl, force) {
  let page = fs.readFileSync(file, "utf8");
  const re = new RegExp(`(<!--${LR}-->)([\\s\\S]*?)(\\n([ \\t]*)<!--/${LR}-->)`);
  const m = page.match(re);
  if (!m) return false;                                // у застосунку ще немає місця для полиці: нічого не робимо
  const kol = nakazy.filter(isKolonka).reverse();
  const fresh = kol.map(lrCard);
  if (!force) guard(`index.html, ${LR}`, articles(m[2]), fresh, h2text);
  let changed = false;
  const body = fresh.map((a) => "\n" + m[4] + a).join("");
  if (body !== m[2]) { page = page.replace(re, (all, a, b, c) => a + body + c); changed = true; }
  // лічильник біля заголовка полиці
  page = page.replace(/(<span class="lr-n[^"]*"[^>]*>)(\d+)(<\/span>)/, (all, a, n, c) => { if (n !== String(kol.length)) changed = true; return a + kol.length + c; });
  // словник: дописати рядки полиці, яких ще немає; наявні переклади не чіпати
  const open = '<script type="application/json" id="i18n">', i = page.indexOf(open), j = page.indexOf("</script>", i);
  if (i < 0) throw new Error("index.html: немає словника i18n");
  const d = JSON.parse(page.slice(i + open.length, j));
  let added = 0;
  for (const L of LANGS) {
    d[L] = d[L] || {};
    const put = (k, v) => { if (k && v && !(k in d[L])) { d[L][k] = v; added++; } };
    for (const n of kol) {
      const t = n.tr[L];
      if (t) { put(n.title, t.title); put(plain(lrFirst(n)), plain(translatable(t.paras)[0] || "")); }
      put(lrGo(n), sl[L][lrGo(n)]);
    }
    put("Колонка", sl[L]["Колонка"]);
  }
  if (added) { page = page.slice(0, i + open.length) + JSON.stringify(d).replace(/<\//g, "<\\/") + page.slice(j); changed = true; }
  if (changed) fs.writeFileSync(file, page);
  return changed;
}

// Офіційні накази: одна нумерація з № 000, без пропусків. Наказ може мати реквізити «дата» (РРРР-ММ-ДД, для порядку),
// «раніше» (як його звали в Газеті) і «уточнює» (номер наказу, який він уточнює). Усі рядки показу мають бути в словнику.
const aktRyadky = (a) => [a.meta.дата_показу, a.meta.раніше && `раніше ${a.meta.раніше}`, a.meta.уточнює && `уточнює № ${a.meta.уточнює}`].filter(Boolean);
function checkAkty(akty, sl) {
  const errs = [], warns = [];
  let last = "";
  akty.forEach((a, i) => {
    for (const k of POLIA_AKTA) if (!a.meta[k]) errs.push(`${a.file}: бракує реквізиту «${k}»`);
    const want = String(i).padStart(3, "0");
    if (a.meta.номер !== want) errs.push(`${a.file}: номер ${a.meta.номер}, а за реєстром має бути ${want} (з № 000, без пропусків і повторів)`);
    if (!a.dir.startsWith(want + "-")) errs.push(`${a.file}: тека має починатися з номера ${want}-`);
    if (a.meta.дата) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a.meta.дата)) errs.push(`${a.file}: дата у вигляді РРРР-ММ-ДД`);
      else { if (a.meta.дата < last) errs.push(`${a.file}: дата раніша за дату попереднього наказу`); last = a.meta.дата; }
    }
    if (a.meta.уточнює && !(/^\d{3}$/.test(a.meta.уточнює) && a.meta.уточнює < want)) errs.push(`${a.file}: «уточнює» — номер одного з попередніх наказів`);
    const need = translatable(a.paras).length;
    for (const L of LANGS) {
      const t = a.tr[L];
      if (!t) { warns.push(`${a.file}: немає перекладу ${L}.md (сторінка покаже український текст)`); continue; }
      if (t.paras.length !== need) errs.push(`${a.teka}/${a.dir}/${L}.md: ${t.paras.length} абзаців, а в оригіналі ${need}`);
    }
    for (const s of aktRyadky(a)) for (const L of LANGS) if (!(s in sl[L])) warns.push(`slovnyk/${L}.json: немає перекладу «${s}» (з ${a.file})`);
  });
  return { errs, warns };
}
const slovnyk = () => Object.fromEntries(LANGS.map((L) => [L, JSON.parse(read("slovnyk", L + ".json"))]));

function check(nakazy, sl) {
  const errs = [], warns = [];
  nakazy.forEach((n, i) => {
    for (const k of POLIA) if (!n.meta[k]) errs.push(`${n.file}: бракує реквізиту «${k}»`);
    const want = String(i + 1).padStart(3, "0");
    if (n.meta.номер !== want) errs.push(`${n.file}: номер ${n.meta.номер}, а за реєстром має бути ${want} (без пропусків і повторів)`);
    if (!n.dir.startsWith(want + "-")) errs.push(`${n.file}: тека має починатися з номера ${want}-`);
    if (n.meta.дата && !/^\d{4}-\d{2}-\d{2}$/.test(n.meta.дата)) errs.push(`${n.file}: дата у вигляді РРРР-ММ-ДД`);
    if (n.meta.хвилин && !/^\d+$/.test(n.meta.хвилин)) errs.push(`${n.file}: хвилин — ціле число`);
    if (n.meta.додаток) {
      if (!/^kolonka-[a-z0-9-]+\.html$/.test(n.meta.додаток)) errs.push(`${n.file}: додаток має зватися kolonka-….html`);
      else if (!fs.existsSync(path.join(ROOT, "dodatky", n.meta.додаток))) errs.push(`${n.file}: немає файлу dodatky/${n.meta.додаток}`);
      if (!n.meta.посилання) errs.push(`${n.file}: для додатка потрібен реквізит «посилання» (текст кнопки)`);
    }
    if (i && n.meta.дата < nakazy[i - 1].meta.дата) errs.push(`${n.file}: дата раніша за дату попередньої публікації`);
    const need = translatable(n.paras).length;
    for (const L of LANGS) {
      const t = n.tr[L];
      if (!t) { warns.push(`${n.file}: немає перекладу ${L}.md (сторінка покаже український текст)`); continue; }
      if (t.paras.length !== need) errs.push(`${n.teka}/${n.dir}/${L}.md: ${t.paras.length} абзаців, а в оригіналі ${need}`);
    }
    for (const s of [n.meta.мітка, n.meta.дата_показу, n.meta.посилання, "Обговорити в Приймальні →"].filter(Boolean))
      for (const L of LANGS) if (!(s in sl[L])) warns.push(`slovnyk/${L}.json: немає перекладу «${s}» (з ${n.file})`);
  });
  return { errs, warns };
}

// Зовнішні посилання відкриваються в новому вікні, внутрішні (index.html#…) лишаються в застосунку.
const inline = (s) => esc(s).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => `<a href="${u.replace(/"/g, "&quot;")}"${/^https?:/.test(u) ? ' target="_blank" rel="noopener"' : ""}>${t}</a>`);
// Вавилон перекладає текстові вузли, тож ключ словника для абзацу — його текст без розмітки посилань.
const plain = (p) => p.replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1");
function card(n) {
  const m = n.meta, dod = m.додаток;
  const mov = m.мови_показ || (dod ? "текст українською" : "8 мов");
  let h = `<article class="nw"${m.якір ? ` id="${escAttr(m.якір)}"` : ""} data-rubryky="${escAttr(m.рубрики)}">`;
  h += `<div class="nw-meta"><span class="tag">${esc(m.мітка)}</span><span>${esc(m.дата_показу)}</span><span>≈${esc(m.хвилин)} хв</span><span>${esc(mov)}</span></div>`;
  h += `<h2>${dod ? `<a href="${dod}">${esc(n.title)}</a>` : esc(n.title)}</h2>`;
  let open = false;
  for (const p of n.paras) {
    if (isMore(p)) { h += "<details><summary>Читати повністю ↓</summary>"; open = true; }
    else h += isSrc(p) ? `<p class="src">${inline(p)}</p>` : `<p>${inline(p)}</p>`;
  }
  if (open) h += "</details>";
  if (dod) h += `<a class="go" href="${dod}">${esc(m.посилання)}</a>`;
  h += `<a class="obg" href="${escAttr(obhovoryty(n))}" target="_blank" rel="noopener">Обговорити в Приймальні →</a>`;
  return h + "</article>";
}
function aktCard(a) {
  const m = a.meta;
  let h = `<article class="akt" id="nakaz-${m.номер}"><div class="akt-meta"><span class="no">№ ${esc(m.номер)}</span><span>${esc(m.дата_показу)}</span>`;
  if (m.раніше) h += `<span>${esc(`раніше ${m.раніше}`)}</span>`;
  if (m.уточнює) h += `<a href="#nakaz-${m.уточнює}">${esc(`уточнює № ${m.уточнює}`)}</a>`;
  h += `</div><h3>${esc(a.title)}</h3>`;
  for (const p of a.paras) h += `<p>${inline(p)}</p>`;
  h += `<a class="obg" href="${escAttr(obhovorytyAkt(a))}" target="_blank" rel="noopener">Обговорити в Приймальні →</a>`;
  return h + "</article>";
}
function dictionary(nakazy, sl) {
  const d = {};
  for (const L of LANGS) {
    d[L] = {};
    for (const n of [...nakazy].reverse()) {
      const t = n.tr[L];
      if (!t) continue;
      d[L][n.title] = t.title;
      translatable(n.paras).forEach((p, i) => { d[L][plain(p)] = plain(t.paras[i]); });
    }
    Object.assign(d[L], sl[L]);
  }
  return d;
}
const stamp = (what) => `<!-- ${what} Згенеровано з ${REPO} (Відділ новин, департамент «Діджитал влада»). Правки робіть там, тут їх перепише наступне видання. -->`;
const afterDoctype = (html, c) => html.replace(/^(<!DOCTYPE html>\n)/i, `$1${c}\n`);

function vydaty(dir, nakazy, sl, hz = [], force = false, akty = []) {
  let page = read("shablon", "novynarnia.html");
  const cards = [...nakazy].reverse().map(card).join("\n  ");
  const aktyHtml = [...akty].reverse().map(aktCard).join("\n    ");
  const old = path.join(dir, "novynarnia.html");
  if (!force && fs.existsSync(old)) {
    const noObg = (a) => a.replace(/<a class="obg"[^>]*>[\s\S]*?<\/a>/g, "");
    const fresh = [...[...nakazy].reverse().map(card), ...[...akty].reverse().map(aktCard)].map(noObg);
    guard("novynarnia.html", articles(fs.readFileSync(old, "utf8")).map(noObg), fresh, h2text);
  }
  const json = JSON.stringify(dictionary([...akty, ...nakazy], sl)).replace(/<\//g, "<\\/");
  if (!page.includes("<!--НАКАЗИ-->") || !page.includes("<!--СЛОВНИК-->")) throw new Error("shablon/novynarnia.html: бракує місця для публікацій або словника");
  if (!page.includes("<!--ОФІЦІЙНІ НАКАЗИ-->")) throw new Error("shablon/novynarnia.html: бракує місця <!--ОФІЦІЙНІ НАКАЗИ-->");
  page = page.replace("<!--ОФІЦІЙНІ НАКАЗИ-->", () => aktyHtml).replace("<!--НАКАЗИ-->", () => cards).replace("<!--СЛОВНИК-->", () => json);
  fs.writeFileSync(path.join(dir, "novynarnia.html"), afterDoctype(page, stamp("Сторінка «Новинарня».")));
  const files = ["novynarnia.html"];
  for (const n of nakazy) if (n.meta.додаток) {
    let src = read("dodatky", n.meta.додаток);
    // у додатку посилання на Приймальню дописується в кінцевий блок колонки (div class="end")
    const i = src.lastIndexOf("</div>\n</article>");
    if (i < 0) throw new Error(`dodatky/${n.meta.додаток}: немає кінцевого блоку <div class="end">…</div> перед </article>`);
    src = src.slice(0, i) + `<br><a href="${escAttr(obhovoryty(n))}" target="_blank" rel="noopener">Обговорити публікацію № ${n.meta.номер} у Приймальні громадян →</a>` + src.slice(i);
    fs.writeFileSync(path.join(dir, n.meta.додаток), afterDoctype(src, stamp(`Додаток до публікації № ${n.meta.номер}.`)));
    files.push(n.meta.додаток);
  }
  const index = path.join(dir, "index.html");
  if (fs.existsSync(index)) {
    const h = hz.length ? vydatyHazeta(index, hz, force) : false;
    const l = vydatyLongridy(index, nakazy, sl, force);
    if (h || l) files.push("index.html");
  }
  return files;
}

function reiestr(nakazy, akty = []) {
  let s = "# Реєстр Відділу новин\n\n";
  s += "Ведеться канцелярією автоматично: `node tools/zibraty.js --reiestr`. Вручну не правити.\n\n";
  s += "## Офіційні накази\n\nОфіційні акти Мінвайбвету в одній нумерації з № 000. Нові зверху.\n\n";
  s += "| № | Дата | Назва | Примітка | Переклади |\n|---|---|---|---|---|\n";
  for (const a of [...akty].reverse()) {
    const pr = [a.meta.раніше && `раніше ${a.meta.раніше}`, a.meta.уточнює && `уточнює № ${a.meta.уточнює}`].filter(Boolean).join("; ");
    s += `| ${a.meta.номер} | ${a.meta.дата_показу} | [${a.title.replace(/\|/g, "\\|")}](visnyk/${a.dir}/uk.md) | ${pr.replace(/\|/g, "\\|")} | ${LANGS.filter((L) => a.tr[L]).length}/${LANGS.length} |\n`;
  }
  s += `\nУсього офіційних наказів: ${akty.length}.\n\n`;
  s += "## Публікації\n\nКолонки й статті «Новинарні». Нові зверху.\n\n";
  s += "| № | Дата | Назва | Рубрики | Вид | Переклади |\n|---|---|---|---|---|---|\n";
  for (const n of [...nakazy].reverse()) {
    const kind = n.meta.додаток ? `додаток [${n.meta.додаток}](dodatky/${n.meta.додаток})` : "повний текст";
    const tr = LANGS.filter((L) => n.tr[L]).length;
    s += `| ${n.meta.номер} | ${n.meta.дата} | [${n.title.replace(/\|/g, "\\|")}](publikatsii/${n.dir}/uk.md) | ${n.meta.рубрики} | ${kind} | ${tr}/${LANGS.length} |\n`;
  }
  s += `\nУсього публікацій: ${nakazy.length}.\n`;
  return s;
}
function reiestrHazeta(hz) {
  if (!hz.length) return "";
  let s = "\n## Газета\n\nКороткі повідомлення стрічки на головній сторінці застосунку: блок «Терміново» і «Вісник Мінвайбвету». Нові зверху.\n\n";
  s += "| № | Блок | Рубрика | Заголовок |\n|---|---|---|---|\n";
  const B = { terminovo: "Терміново", visnyk: "Вісник" };
  for (const h of [...hz].reverse()) s += `| ${h.pasport.номер} | ${B[h.pasport.блок] || h.pasport.блок} | ${h.mitka.replace(/\|/g, "\\|")} | [${h.title.replace(/\|/g, "\\|")}](hazeta/${h.dir}/stattia.html) |\n`;
  return s + `\nУсього повідомлень Газети: ${hz.length}.\n`;
}

function main() {
  const args = process.argv.slice(2);
  const nakazy = load(), akty = loadAkty(), sl = slovnyk(), hz = loadHazeta(), force = args.includes("--syloiu");
  const c1 = check(nakazy, sl), c2 = checkHazeta(hz), c3 = checkAkty(akty, sl);
  const errs = [...c3.errs, ...c1.errs, ...c2.errs], warns = [...c3.warns, ...c1.warns, ...c2.warns];
  for (const w of warns) console.warn("увага: " + w);
  if (errs.length) { for (const e of errs) console.error("помилка: " + e); process.exit(1); }
  if (args[0] === "--vydaty") {
    const dir = path.resolve(args[1] || "vydannia");
    fs.mkdirSync(dir, { recursive: true });
    console.log("видано:", vydaty(dir, nakazy, sl, hz, force, akty).join(", "));
  } else if (args[0] === "--reiestr") {
    fs.writeFileSync(path.join(ROOT, "REIESTR.md"), reiestr(nakazy, akty) + reiestrHazeta(hz));
    console.log(`реєстр оновлено: ${akty.length} офіційних наказів, ${nakazy.length} публікацій`);
  } else if (args[0] === "--perevirka") {
    const p = path.join(ROOT, "REIESTR.md");
    if (!fs.existsSync(p) || fs.readFileSync(p, "utf8") !== reiestr(nakazy, akty) + reiestrHazeta(hz)) {
      console.error("помилка: REIESTR.md застарів, запустіть node tools/zibraty.js --reiestr"); process.exit(1);
    }
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "vydannia-"));
    vydaty(tmp, nakazy, sl, [], false, akty);
    console.log(`перевірку пройдено: ${akty.length} офіційних наказів, ${nakazy.length} публікацій, ${hz.length} повідомлень Газети, ${warns.length} зауважень`);
  } else {
    console.log("node tools/zibraty.js --vydaty <тека> [--syloiu] | --reiestr | --perevirka"); process.exit(2);
  }
}
try { main(); } catch (e) { console.error("помилка: " + e.message); process.exit(1); }
