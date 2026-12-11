'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { crc32 } = require('node:zlib');

const root = path.resolve(__dirname, '..');
const version = '1.1.0';
const [tag, ...extraArgs] = process.argv.slice(2);
if (extraArgs.length || (tag !== undefined && tag !== `v${version}`)) {
  console.error(`Usage: node scripts/release.cjs [v${version}]`);
  process.exit(1);
}
const releaseName = `offcut-replay-${version}.zip`;
const runtimeFiles = [
  'README.md',
  'index.html',
  'studio.css',
  'studio.js',
  'cutsheet.js',
  'engine.js',
  'zones.js',
  'diagram.css',
  'diagram.js',
  'photo.css',
  'photo.js',
  'perspective.js',
  'reference.js',
  'library.css',
  'library.js',
  'batch.js',
  'batch-ui.js',
  'batch.css',
  'batch-worker.js',
];

function assetFiles(relativeDirectory) {
  const entries = fs.readdirSync(path.join(root, relativeDirectory), { withFileTypes: true });
  const names = [];
  for (const entry of entries) {
    const relativeName = path.posix.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) names.push(...assetFiles(relativeName));
    else if (entry.isFile()) names.push(relativeName);
  }
  return names;
}

// ZIP's stored method keeps the package portable and needs no compressor.
// Fixed timestamps and sorted names make identical inputs byte-for-byte reproducible.
function createZip(names) {
  const entries = [];
  const directory = [];
  let offset = 0;
  for (const name of names) {
    const encodedName = Buffer.from(name, 'utf8');
    const data = fs.readFileSync(path.join(root, name));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // Local file header.
    local.writeUInt16LE(20, 4);         // ZIP specification version 2.0.
    local.writeUInt16LE(0x0800, 6);     // UTF-8 names.
    local.writeUInt16LE(0x0021, 12);    // DOS date: January 1, 1980.
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(encodedName.length, 26);
    entries.push(local, encodedName, data);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0); // Central directory record.
    record.writeUInt16LE(20, 4);
    local.copy(record, 6, 4, 28);       // Copy matching file metadata.
    record.writeUInt32LE(offset, 42);
    directory.push(record, encodedName);
    offset += local.length + encodedName.length + data.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // End of the central directory.
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, index, end]);
}

const names = [...runtimeFiles, ...assetFiles('assets')].sort();
const zip = createZip(names);
const dist = path.join(root, 'dist');
const output = path.join(dist, releaseName);
const temporary = path.join(dist, releaseName + '.' + randomUUID() + '.tmp');
fs.mkdirSync(dist, { recursive: true });
try {
  fs.writeFileSync(temporary, zip, { flag: 'wx' });
  fs.renameSync(temporary, output);
} finally {
  fs.rmSync(temporary, { force: true });
}
console.log('Built ' + path.relative(root, output) + ' (' + names.length + ' files, ' + zip.length + ' bytes)');
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `archive=${releaseName}\n`);
}
