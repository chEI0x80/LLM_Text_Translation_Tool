/**
 * DLR-003：把 extension/ 打包成可直接載入的壓縮檔 dist/ltt-extension-v<版本>.zip。
 *
 *   npm run package
 *
 * 使用者解壓縮後，在 chrome://extensions 開啟「開發人員模式」，
 * 按「載入未封裝項目」選擇解壓縮後的資料夾即可安裝。
 * 只用 Node 內建模組，不需要另外安裝壓縮工具。
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const extDir = join(root, 'extension');
const { version } = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
const out = join(root, 'dist', `ltt-extension-v${version}.zip`);

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    return d.isDirectory() ? listFiles(p) : [p];
  });
}

/** 寫出 ZIP（每個檔案以 deflate 壓縮，檔名使用 UTF-8） */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const time = dosDateTime(new Date());
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);          // 解壓縮所需版本
    local.writeUInt16LE(0x0800, 6);      // 檔名為 UTF-8
    local.writeUInt16LE(8, 8);           // deflate
    local.writeUInt16LE(time.time, 10);
    local.writeUInt16LE(time.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time.time, 12);
    central.writeUInt16LE(time.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const files = listFiles(extDir)
  .filter((p) => statSync(p).isFile())
  .sort()
  .map((p) => ({ name: relative(extDir, p).split(sep).join('/'), data: readFileSync(p) }));

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(out, zip(files));
console.log(`已建立 ${relative(root, out)}（${files.length} 個檔案）`);
