#!/usr/bin/env node
// Канцелярія Відділу новин: збирає видання «Новинарні» з наказів.
//   node tools/zibraty.js --vydaty <тека>   — записати novynarnia.html і додатки (kolonka-*.html) у теку, наприклад у корінь minvaibvet
//   node tools/zibraty.js --reiestr         — переписати REIESTR.md з наказів
//   node tools/zibraty.js --perevirka       — перевірити накази, переклади й реєстр; вийти з помилкою, якщо щось не так
// Без залежностей: тільки Node 18+.
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const LANGS = ["en", "nl", "pl", "de", "ru", "ar", "zh"];        // мова оригіналу — українська, файл uk.md
const REPO = "rxvkbr/novynarnia";
const PRYIMALNIA = `https://github.com/${REPO}/discussions`;   // Приймальня громадян: GitHub Discussions цього репозиторію
// посилання «обговорити наказ»: нове звернення в рубриці general із заголовком «Наказ № NNN: …»
const obhovoryty = (n) => `${PRYIMALNIA}/new?category=general&title=${encodeURIComponent(`Наказ № ${n.meta.номер}: ${n.title}`)}`;
const POLIA = ["номер", "дата", "дата_показу", "рубрики", "мітка", "хвилин"];   // обов'язкові реквізити наказу

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => esc(s).replace(/"/g, "&quot;");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

// наказ: реквізити між рядками "---", далі "# Заголовок" і абзаци, розділені порожнім рядком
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

function load() {
  const dir = path.join(ROOT, "nakazy");
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!fs.statSync(path.join(dir, name)).isDirectory()) continue;
    const file = `nakazy/${name}/uk.md`;
    const n = parse(read("nakazy", name, "uk.md"), file);
    n.dir = name; n.file = file; n.tr = {};
    for (const L of LANGS) {
      const p = path.join(dir, name, L + ".md");
      if (fs.existsSync(p)) n.tr[L] = body(fs.readFileSync(p, "utf8"), `nakazy/${name}/${L}.md`);
    }
    out.push(n);
  }
  return out;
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
    if (i && n.meta.дата < nakazy[i - 1].meta.дата) errs.push(`${n.file}: дата раніша за дату попереднього наказу`);
    const need = translatable(n.paras).length;
    for (const L of LANGS) {
      const t = n.tr[L];
      if (!t) { warns.push(`${n.file}: немає перекладу ${L}.md (сторінка покаже український текст)`); continue; }
      if (t.paras.length !== need) errs.push(`nakazy/${n.dir}/${L}.md: ${t.paras.length} абзаців, а в оригіналі ${need}`);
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

function vydaty(dir, nakazy, sl) {
  let page = read("shablon", "novynarnia.html");
  const cards = [...nakazy].reverse().map(card).join("\n  ");
  const json = JSON.stringify(dictionary(nakazy, sl)).replace(/<\//g, "<\\/");
  if (!page.includes("<!--НАКАЗИ-->") || !page.includes("<!--СЛОВНИК-->")) throw new Error("shablon/novynarnia.html: бракує місця для наказів або словника");
  page = page.replace("<!--НАКАЗИ-->", () => cards).replace("<!--СЛОВНИК-->", () => json);
  fs.writeFileSync(path.join(dir, "novynarnia.html"), afterDoctype(page, stamp("Сторінка «Новинарня».")));
  const files = ["novynarnia.html"];
  for (const n of nakazy) if (n.meta.додаток) {
    let src = read("dodatky", n.meta.додаток);
    // у додатку посилання на Приймальню дописується в кінцевий блок колонки (div class="end")
    const i = src.lastIndexOf("</div>\n</article>");
    if (i < 0) throw new Error(`dodatky/${n.meta.додаток}: немає кінцевого блоку <div class="end">…</div> перед </article>`);
    src = src.slice(0, i) + `<br><a href="${escAttr(obhovoryty(n))}" target="_blank" rel="noopener">Обговорити наказ № ${n.meta.номер} у Приймальні громадян →</a>` + src.slice(i);
    fs.writeFileSync(path.join(dir, n.meta.додаток), afterDoctype(src, stamp(`Додаток до наказу № ${n.meta.номер}.`)));
    files.push(n.meta.додаток);
  }
  return files;
}

function reiestr(nakazy) {
  let s = "# Реєстр наказів Відділу новин\n\n";
  s += "Ведеться канцелярією автоматично: `node tools/zibraty.js --reiestr`. Вручну не правити.\n\n";
  s += "| № | Дата | Назва | Рубрики | Вид | Переклади |\n|---|---|---|---|---|---|\n";
  for (const n of [...nakazy].reverse()) {
    const kind = n.meta.додаток ? `додаток [${n.meta.додаток}](dodatky/${n.meta.додаток})` : "повний текст";
    const tr = LANGS.filter((L) => n.tr[L]).length;
    s += `| ${n.meta.номер} | ${n.meta.дата} | [${n.title.replace(/\|/g, "\\|")}](nakazy/${n.dir}/uk.md) | ${n.meta.рубрики} | ${kind} | ${tr}/${LANGS.length} |\n`;
  }
  return s + `\nУсього наказів: ${nakazy.length}.\n`;
}

function main() {
  const args = process.argv.slice(2);
  const nakazy = load(), sl = slovnyk();
  const { errs, warns } = check(nakazy, sl);
  for (const w of warns) console.warn("увага: " + w);
  if (errs.length) { for (const e of errs) console.error("помилка: " + e); process.exit(1); }
  if (args[0] === "--vydaty") {
    const dir = path.resolve(args[1] || "vydannia");
    fs.mkdirSync(dir, { recursive: true });
    console.log("видано:", vydaty(dir, nakazy, sl).join(", "));
  } else if (args[0] === "--reiestr") {
    fs.writeFileSync(path.join(ROOT, "REIESTR.md"), reiestr(nakazy));
    console.log("реєстр оновлено:", nakazy.length, "наказів");
  } else if (args[0] === "--perevirka") {
    const p = path.join(ROOT, "REIESTR.md");
    if (!fs.existsSync(p) || fs.readFileSync(p, "utf8") !== reiestr(nakazy)) {
      console.error("помилка: REIESTR.md застарів, запустіть node tools/zibraty.js --reiestr"); process.exit(1);
    }
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "vydannia-"));
    vydaty(tmp, nakazy, sl);
    console.log(`перевірку пройдено: ${nakazy.length} наказів, ${warns.length} зауважень`);
  } else {
    console.log("node tools/zibraty.js --vydaty <тека> | --reiestr | --perevirka"); process.exit(2);
  }
}
main();
