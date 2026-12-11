#!/usr/bin/env node
// Сборка игры в один самодостаточный HTML-файл.
//
//   node tools/build-html.mjs [выходной файл]      (по умолчанию dist/city-routes.html)
//
// Стили, иконка и все ES-модули встраиваются в страницу, поэтому готовый файл
// открывается двойным щелчком (file://), без локального сервера и без интернета.
// Сторонние зависимости не нужны: модули игры используют только именованные
// импорты/экспорты, и сборщик превращает каждый модуль в замыкание, выполняя их
// в порядке зависимостей (как это делает браузер).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = resolve(ROOT, 'src/main.js');
const OUT = resolve(ROOT, process.argv[2] || 'dist/city-routes.html');

const IDENT = '[A-Za-z_$][\\w$]*';
const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2\s*;?[ \t]*$/gm;
const EXPORT_DECL_RE = new RegExp(`^export\\s+(?:(?:async\\s+)?function\\s*\\*?\\s*(${IDENT})|class\\s+(${IDENT})|(?:const|let|var)\\s+(${IDENT}))`, 'gm');
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\}\s*;?[ \t]*$/gm;

const rel = (file) => relative(ROOT, file).split('\\').join('/');

function fail(message) {
  console.error(`build-html: ${message}`);
  process.exit(1);
}

/** Разбирает «a, b as c» в пары [внешнее имя, локальное имя]. */
function specifiers(list, file) {
  return list.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(new RegExp(`^(${IDENT})(?:\\s+as\\s+(${IDENT}))?$`));
    if (!m) fail(`${rel(file)}: не удалось разобрать «${s}»`);
    return [m[1], m[2] || m[1]];
  });
}

// --- Обход графа модулей в порядке зависимостей ----------------------------------

const modules = new Map(); // путь → { id, code, imports, exports }
const order = [];
const visiting = new Set();

function load(file, from) {
  if (modules.has(file)) return modules.get(file);
  if (visiting.has(file)) fail(`циклический импорт: ${rel(from)} → ${rel(file)}`);
  visiting.add(file);
  let code;
  try {
    code = readFileSync(file, 'utf8');
  } catch {
    fail(`не найден модуль ${rel(file)}${from ? ` (импорт из ${rel(from)})` : ''}`);
  }

  const imports = [];
  code = code.replace(IMPORT_RE, (_, list, __, spec) => {
    if (!spec.startsWith('.')) fail(`${rel(file)}: внешний импорт «${spec}» не поддерживается`);
    imports.push({ file: resolve(dirname(file), spec), names: specifiers(list, file) });
    return '';
  });

  const exports = [];
  for (const m of code.matchAll(EXPORT_DECL_RE)) exports.push(m[1] || m[2] || m[3]);
  code = code.replace(/^export\s+(?=(?:async\s+)?function|class|const|let|var)/gm, '');
  code = code.replace(EXPORT_LIST_RE, (_, list) => {
    for (const [local, exported] of specifiers(list, file)) exports.push(exported === local ? local : `${exported}: ${local}`);
    return '';
  });

  const leftover = code.match(/^\s*(import|export)\b[^\n]*/m);
  if (leftover) fail(`${rel(file)}: неподдерживаемая конструкция «${leftover[0].trim()}»`);
  if (/\bimport\s*\(|\bimport\.meta\b/.test(code)) fail(`${rel(file)}: динамический import / import.meta не поддерживаются`);

  for (const imp of imports) load(imp.file, file);
  visiting.delete(file);
  const mod = { id: order.length, file, code, imports, exports };
  modules.set(file, mod);
  order.push(mod);
  return mod;
}

load(ENTRY, null);

// Проверяем, что каждое импортируемое имя действительно экспортируется.
for (const mod of order) {
  for (const imp of mod.imports) {
    const dep = modules.get(imp.file);
    const names = new Set(dep.exports.map((e) => e.split(':')[0].trim()));
    for (const [name] of imp.names) {
      if (!names.has(name)) fail(`${rel(mod.file)}: «${name}» не экспортируется из ${rel(dep.file)}`);
    }
  }
}

const bundle = [
  '(function () {',
  "'use strict';",
  'const __mod = [];',
  ...order.map((mod) => {
    const head = mod.imports.map((imp) => {
      const dep = modules.get(imp.file);
      const names = imp.names.map(([name, local]) => (name === local ? name : `${name}: ${local}`)).join(', ');
      return `const { ${names} } = __mod[${dep.id}];`;
    }).join('\n');
    return [
      `// ==== ${rel(mod.file)} ====`,
      `__mod[${mod.id}] = (function () {`,
      head,
      mod.code.trim(),
      `return { ${mod.exports.join(', ')} };`,
      '})();',
    ].join('\n');
  }),
  '})();',
].join('\n\n');

// --- Сборка страницы ---------------------------------------------------------------

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
let html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const css = readFileSync(resolve(ROOT, 'style.css'), 'utf8');
const iconSvg = readFileSync(resolve(ROOT, 'assets/images/icon.svg'), 'utf8');

function swap(pattern, replacement, what) {
  let hit = false;
  // Замена функцией: в коде много «$», которые строковая замена приняла бы за шаблоны.
  html = html.replace(pattern, () => {
    hit = true;
    return replacement;
  });
  if (!hit) fail(`в index.html не найдено: ${what}`);
}

const safe = (text, tag) => text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);

swap(/<link rel="stylesheet" href="style\.css">/, `<style>\n${safe(css, 'style')}\n</style>`, 'подключение style.css');
swap(/<link rel="icon" href="assets\/images\/icon\.svg"[^>]*>/,
  `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(iconSvg.trim())}" type="image/svg+xml">`, 'иконка');
swap(/[ \t]*<link rel="manifest"[^>]*>\n/, '', 'manifest');
swap(/[ \t]*<script>\s*\/\/ Игра использует ES-модули[\s\S]*?<\/script>\n/, '', 'проверка запуска через сервер');
swap(/<script type="module" src="src\/main\.js"><\/script>/,
  `<script>\n${safe(bundle, 'script').replace(/<!--/g, '<\\!--')}\n</script>`, 'подключение src/main.js');
swap(/<html lang="ru">/, `<html lang="ru">\n<!-- CITY ROUTES ${pkg.version}: однофайловая сборка (node tools/build-html.mjs). Откройте этот файл в браузере. -->`, 'тег html');

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);
console.log(`build-html: ${order.length} модулей → ${rel(OUT)} (${(Buffer.byteLength(html) / 1024).toFixed(0)} КБ)`);
