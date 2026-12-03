#!/usr/bin/env node
// KuroCat sound-pack importer (zero dependency).
//
// Imports a folder of key/mouse sound files into public/sounds/<id>/ and updates
// public/sounds/manifest.json. Files are matched by name convention, or you can
// ship your own pack.json with an explicit slot map.
//
// Slot names (must match src/audio.ts TypingSoundSlot):
//   k0..k7, up0..up3, space0, space1, space_up, enter, enter_up, backspace,
//   mouse_down0, mouse_down1, mouse_up0
//
// Usage:
//   node scripts/import-sound-pack.mjs "<folder>" [--id <id>] [--name "<display name>"]
//   node scripts/import-sound-pack.mjs --list
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SOUNDS_DIR = path.join(ROOT, 'public', 'sounds');
const MANIFEST = path.join(SOUNDS_DIR, 'manifest.json');
const AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac']);
const SLOTS = [
  'k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7',
  'up0', 'up1', 'up2', 'up3',
  'space0', 'space1', 'space_up',
  'enter', 'enter_up', 'backspace',
  'mouse_down0', 'mouse_down1', 'mouse_up0',
];
const SLOT_SET = new Set(SLOTS);

function log(msg) { process.stdout.write(msg + '\n'); }
function fail(msg) { process.stderr.write('ERROR: ' + msg + '\n'); process.exit(1); }

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (err) { fail('Cannot parse JSON ' + file + ': ' + err.message); }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function safeId(raw, fallback) {
  const id = String(raw || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (id) return id;
  const ascii = String(fallback || '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return ascii.slice(0, 64) || 'sound-pack';
}

function uniqueId(packs, wanted) {
  let id = wanted;
  let n = 2;
  while (packs.some((p) => p.id === id)) { id = wanted + '-' + n; n += 1; }
  return id;
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST)) return { version: 1, packs: [] };
  const parsed = readJson(MANIFEST);
  if (!parsed || !Array.isArray(parsed.packs)) return { version: 1, packs: [] };
  return parsed;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    log('Usage: node scripts/import-sound-pack.mjs "<folder>" [--id <id>] [--name "<display name>"]');
    log('       node scripts/import-sound-pack.mjs --list');
    process.exit(args.length ? 0 : 1);
  }
  if (args.includes('--list')) {
    const manifest = loadManifest();
    if (!manifest.packs.length) log('(no sound packs imported yet)');
    for (const p of manifest.packs) log('- ' + p.id + '  ' + (p.displayName || '') + '  ' + p.path);
    process.exit(0);
  }
  const opts = { source: '', id: '', name: '' };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--id') { opts.id = args[++i] || ''; continue; }
    if (a === '--name') { opts.name = args[++i] || ''; continue; }
    if (!a.startsWith('-') && !opts.source) { opts.source = a; continue; }
    fail('Unknown argument: ' + a);
  }
  if (!opts.source) fail('Missing source folder');
  return opts;
}

function listAudio(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && AUDIO_EXT.has(path.extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
}

// Name-convention auto mapping used when the folder has no pack.json.
function autoMap(files) {
  const slots = {};
  const used = new Set();
  const take = (slot, file) => {
    if (!slot || used.has(slot) || slots[slot]) return false;
    if (Object.values(slots).includes(file)) return false;
    slots[slot] = file;
    used.add(slot);
    return true;
  };
  const lower = (f) => f.toLowerCase();
  // 1) explicit slot file names win (e.g. mouse_down1.wav, backspace.wav, space1.wav)
  for (const f of files) {
    const stem = lower(f).replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '_');
    const direct = SLOTS.find((slot) => slot === stem || slot.replace(/_/g, '') === stem.replace(/_/g, ''));
    if (direct) take(direct, f);
  }
  const remaining = () => files.filter((f) => !Object.values(slots).includes(f));
  // 2) mouse / click files
  for (const f of remaining()) {
    const l = lower(f);
    if (!/mouse|click|鼠标|点击/.test(l)) continue;
    const isUp = /up|release|抬起|松开/.test(l);
    const isRight = /right|middle|右|中/.test(l);
    if (isUp) take('mouse_up0', f);
    else take(isRight ? 'mouse_down1' : 'mouse_down0', f);
  }
  // 3) named special keys
  const specials = [
    ['space_up', /space.*up|空格.*(抬|松)/],
    ['space0', /space|空格/],
    ['enter_up', /enter[_ -]?up|return[_ -]?up|回车.*(抬|松)/],
    ['enter', /enter|return|回车/],
    ['backspace', /backspace|\bbs\b|退格/],
  ];
  for (const [slot, re] of specials) {
    const hit = remaining().find((f) => re.test(lower(f)));
    if (hit) take(slot, hit);
  }
  // 4) fill the remaining generic slots in order
  let down = 0; let up = 0; let space = 0;
  for (const f of remaining()) {
    const l = lower(f);
    if (/space|空格/.test(l)) {
      take(space % 2 === 0 ? 'space0' : 'space1', f);
      space += 1;
      continue;
    }
    if (/up|release|抬起|松开/.test(l) && up < 4) {
      take('up' + up, f);
      up += 1;
      continue;
    }
    if (down < 8) {
      take('k' + down, f);
      down += 1;
      continue;
    }
    if (up < 4) { take('up' + up, f); up += 1; }
  }
  return slots;
}
function main() {
  const opts = parseArgs(process.argv);
  const source = path.resolve(opts.source);
  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) fail('Source folder not found: ' + source);

  const hasPack = fs.existsSync(path.join(source, 'pack.json'));
  const manifest = loadManifest();
  const id = uniqueId(manifest.packs, safeId(opts.id, path.basename(source)));
  const outDir = path.join(SOUNDS_DIR, id);
  if (fs.existsSync(outDir)) { fs.rmSync(outDir, { recursive: true, force: true }); manifest.packs = manifest.packs.filter((p) => p.id !== id); }
  fs.mkdirSync(outDir, { recursive: true });

  let slots = {};
  let displayName = opts.name || path.basename(source);
  let globalGain = 1;
  let globalRate = 1;

  if (hasPack) {
    const pack = readJson(path.join(source, 'pack.json'));
    displayName = opts.name || pack.displayName || displayName;
    globalGain = typeof pack.gain === 'number' ? pack.gain : 1;
    globalRate = typeof pack.rate === 'number' ? pack.rate : 1;
    const declared = pack.slots && typeof pack.slots === 'object' ? pack.slots : {};
    for (const [slot, value] of Object.entries(declared)) {
      if (!SLOT_SET.has(slot)) { log('  skip unknown slot: ' + slot); continue; }
      const file = typeof value === 'string' ? value : value && typeof value === 'object' ? value.file : '';
      if (!file) { log('  skip slot without file: ' + slot); continue; }
      const rel = path.relative(source, path.resolve(source, file));
      if (rel.startsWith('..') || path.isAbsolute(rel)) { log('  reject path traversal for slot ' + slot + ': ' + file); continue; }
      const abs = path.join(source, rel);
      if (!fs.existsSync(abs)) { log('  missing file for slot ' + slot + ': ' + file); continue; }
      const ext = path.extname(rel).toLowerCase();
      const destName = 'slot-' + slot + ext;
      fs.copyFileSync(abs, path.join(outDir, destName));
      const entry = { file: destName };
      if (typeof value === 'object') {
        if (typeof value.gain === 'number') entry.gain = value.gain;
        if (typeof value.rate === 'number') entry.rate = value.rate;
      }
      slots[slot] = entry;
    }
  } else {
    const files = listAudio(source);
    if (!files.length) fail('No audio files (.mp3/.wav/.ogg/.m4a/.flac) found in ' + source);
    const mapped = autoMap(files);
    for (const [slot, file] of Object.entries(mapped)) {
      if (!SLOT_SET.has(slot)) continue;
      const ext = path.extname(file).toLowerCase();
      const destName = 'slot-' + slot + ext;
      fs.copyFileSync(path.join(source, file), path.join(outDir, destName));
      slots[slot] = { file: destName };
    }
  }

  if (!Object.keys(slots).length) fail('No usable slot mapped; nothing imported');

  const pack = {
    version: 1,
    id,
    displayName,
    gain: globalGain,
    rate: globalRate,
    slots,
  };
  writeJson(path.join(outDir, 'pack.json'), pack);

  manifest.version = 1;
  manifest.packs = manifest.packs.filter((p) => p.id !== id);
  manifest.packs.push({ id, displayName, path: 'sounds/' + id + '/pack.json', slotCount: Object.keys(slots).length });
  writeJson(MANIFEST, manifest);

  const missing = SLOTS.filter((s) => !slots[s]);
  log('Imported sound pack "' + displayName + '" -> public/sounds/' + id);
  log('  slots: ' + Object.keys(slots).length + '/' + SLOTS.length);
  log('  mapped: ' + Object.keys(slots).join(', '));
  if (missing.length) log('  fallback to built-in: ' + missing.join(', '));
  log('  pack.json: public/sounds/' + id + '/pack.json');
}

main();
