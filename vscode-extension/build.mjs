// 專注小偷 VS Code 版的建置：不用裝任何套件，Node 18 以上就能跑。
//   node vscode-extension/build.mjs          把網頁版的遊戲程式複製／轉換進來（按 F5 偵錯前會自動跑）
//   node vscode-extension/build.mjs --vsix   再打包成 focus-thief-<版本>.vsix，可以直接安裝
//
// 為什麼要複製：.vsix 只能包 vscode-extension/ 底下的檔案，碰不到上一層的 src/。
//   media/game/*.js  ← src/game/render.js、maps.js、chatter.js、rest.js、src/audio/music.js（webview 直接用 ES module）
//   out/engine.cjs   ← src/game/engine.js（擴充主程式是 CommonJS，自動把 export 改成 module.exports）
//   out/loot.cjs     ← src/services/loot.js
//   out/maps.cjs、out/shop.cjs、out/achievements.cjs ← 黑市、地圖、成就（擴充主程式管存檔與購買）
//   media/game/item-icons.js ← src/services/item-icons.js（黑市道具圖示）
// 這些都是產生出來的檔案（已在 .gitignore），要改請改網頁版 src/ 的原檔，再重跑這支。
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const EXT = dirname(fileURLToPath(import.meta.url));
const ROOT = join(EXT, '..');

const COPY = [
  ['src/game/render.js', 'media/game/render.js'],
  ['src/game/maps.js', 'media/game/maps.js'],
  ['src/game/chatter.js', 'media/game/chatter.js'],
  ['src/game/rest.js', 'media/game/rest.js'],
  ['src/audio/music.js', 'media/game/music.js'],
  ['src/services/item-icons.js', 'media/game/item-icons.js'],
];
const TO_CJS = [
  ['src/game/engine.js', 'out/engine.cjs'],
  ['src/services/loot.js', 'out/loot.cjs'],
  ['src/game/maps.js', 'out/maps.cjs'],
  ['src/services/shop.js', 'out/shop.cjs'],
  ['src/services/achievements.js', 'out/achievements.cjs'],
];
// 原檔裡的 import 路徑 → 轉出來的 .cjs（只接受這張表裡的，其他 import 一律報錯）
const IMPORTS = {
  '../game/maps.js': './maps.cjs',
  '../game/engine.js': './engine.cjs',
};

// 只處理這個專案自己寫的簡單模組：export const/function 改成 module.exports；
// import { a, b } from '路徑' 只有在 imports 表裡有對應時才改成 require，其他 import 報錯；export { a, b } 直接併進 module.exports
export function toCjs(code, file = '', imports = {}) {
  const names = [];
  let out = code.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?\s*$/gm, (line, list, path) => {
    if (!imports[path]) return line;
    return `const {${list}} = require('${imports[path]}');`;
  });
  if (/^\s*import[\s{*]/m.test(out)) throw new Error(`${file} 有 import，不能直接轉成 CommonJS`);
  out = out.replace(/^export\s*\{([^}]*)\};?\s*$/gm, (_, list) => {
    names.push(...list.split(',').map(n => n.trim()).filter(Boolean));
    return '';
  });
  out = out.replace(/^export\s+(async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, name) => {
    names.push(name);
    return `${kw} ${name}`;
  });
  if (/^export\s/m.test(out)) throw new Error(`${file} 有不支援的 export 寫法（只支援 export const／function／class）`);
  return `'use strict';\n// 由 vscode-extension/build.mjs 從 ${file} 自動產生，不要直接改\n${out}\nmodule.exports = { ${[...new Set(names)].join(', ')} };\n`;
}

function write(rel, content) {
  const full = join(EXT, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

export function build() {
  for (const [from, to] of COPY) {
    write(to, `// 由 vscode-extension/build.mjs 從 ${from} 複製，不要直接改\n${readFileSync(join(ROOT, from), 'utf8')}`);
  }
  for (const [from, to] of TO_CJS) write(to, toCjs(readFileSync(join(ROOT, from), 'utf8'), from, IMPORTS));
}

// ── .vsix（其實就是 zip）：自己寫一個最小的 zip，不用裝 vsce ──
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(entries) {
  // entries: [{ name, data: Buffer }]
  const parts = [];
  const central = [];
  let offset = 0;
  const d = new Date(2026, 11, 5, 12, 0, 0);
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 檔名是 UTF-8
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(useDeflate ? 8 : 0, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBuf, end]);
}

const xml = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

// 要包進 .vsix 的檔案：執行時需要的才放
const PACK = ['package.json', 'README.md', 'extension.js', 'lib', 'out', 'media'];
function listFiles(rel) {
  const full = join(EXT, rel);
  if (statSync(full).isFile()) return [rel];
  return readdirSync(full).sort().flatMap(n => listFiles(join(rel, n)));
}

export function packVsix() {
  const pkg = JSON.parse(readFileSync(join(EXT, 'package.json'), 'utf8'));
  const files = PACK.flatMap(listFiles).map(f => f.split(sep).join('/'));
  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(pkg.name)}" Version="${xml(pkg.version)}" Publisher="${xml(pkg.publisher)}" />
    <DisplayName>${xml(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(pkg.description)}</Description>
    <Tags>${xml((pkg.keywords || []).join(','))}</Tags>
    <Categories>${xml((pkg.categories || []).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(pkg.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free" />
    </Properties>
    <Icon>extension/${xml(pkg.icon)}</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${xml(pkg.icon)}" Addressable="true" />
  </Assets>
</PackageManifest>
`;
  const types = ['.json:application/json', '.vsixmanifest:text/xml', '.md:text/markdown', '.js:application/javascript', '.cjs:application/javascript', '.css:text/css', '.svg:image/svg+xml', '.png:image/png'];
  const contentTypes = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${types.map(t => {
    const [ext, type] = t.split(':');
    return `<Default Extension="${ext}" ContentType="${type}" />`;
  }).join('')}</Types>
`;
  const entries = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: 'extension.vsixmanifest', data: Buffer.from(manifest) },
    ...files.map(f => ({ name: `extension/${f}`, data: readFileSync(join(EXT, f)) })),
  ];
  const out = join(EXT, `${pkg.name}-${pkg.version}.vsix`);
  writeFileSync(out, zip(entries));
  return { out, files };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  build();
  console.log('已更新 media/game/ 與 out/');
  if (process.argv.includes('--vsix')) {
    const { out, files } = packVsix();
    console.log(`已打包 ${relative(process.cwd(), out)}（${files.length} 個檔案）`);
  }
}
