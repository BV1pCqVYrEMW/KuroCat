#!/usr/bin/env node
// KuroCat Live2D asset importer (zero dependency).
// Converts a standard VTube Studio / Cubism 4 model folder into the web-ready
// layout used by KuroCat:
//   public/models/<id>/model3.json  (patched: ASCII file names + Motions + Expressions)
//   public/models/<id>/name-map.json
//   public/models/manifest.json
//
// Usage:
//   node scripts/import-live2d-model.mjs "<source-folder>" [--id <id>] [--name "<display name>"]
//   node scripts/import-live2d-model.mjs --list
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MODELS_DIR = path.join(ROOT, 'public', 'models');
const MANIFEST = path.join(MODELS_DIR, 'manifest.json');

const ASCII_SAFE = /^[A-Za-z0-9._-]+$/;
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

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

function asciiSlug(value, fallback) {
  const s = String(value || '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return s || fallback;
}

function listFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && ext.test(d.name))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST)) return { version: 1, models: [] };
  const parsed = readJson(MANIFEST);
  if (!parsed || !Array.isArray(parsed.models)) return { version: 1, models: [] };
  return parsed;
}

function uniqueId(models, wanted) {
  let id = wanted;
  let n = 2;
  while (models.some((m) => m.id === id)) { id = wanted + '-' + n; n += 1; }
  return id;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    log('Usage: node scripts/import-live2d-model.mjs "<source-folder>" [--id <id>] [--name "<name>"]');
    log('       node scripts/import-live2d-model.mjs --list');
    process.exit(args.length ? 0 : 1);
  }
  if (args.includes('--list')) {
    const manifest = loadManifest();
    if (!manifest.models.length) log('(no models imported yet)');
    for (const m of manifest.models) log('- ' + m.id + '  ' + (m.displayName || '') + '  ' + m.model3);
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

function main() {
  const opts = parseArgs(process.argv);
  const source = path.resolve(opts.source);
  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) fail('Source folder not found: ' + source);

  const modelFiles = fs.readdirSync(source).filter((f) => f.toLowerCase().endsWith('.model3.json'));
  if (!modelFiles.length) fail('No *.model3.json found in ' + source);
  if (modelFiles.length > 1) fail('Multiple *.model3.json found, please pass a single model folder: ' + modelFiles.join(', '));
  const modelFile = modelFiles[0];
  const model3 = readJson(path.join(source, modelFile));
  const refs = model3.FileReferences || {};

  const vtubePath = fs.readdirSync(source).find((f) => f.toLowerCase().endsWith('.vtube.json'));
  const vtube = vtubePath ? readJson(path.join(source, vtubePath)) : null;

  const baseId = asciiSlug(path.basename(source), 'live2d-model');
  const manifest = loadManifest();
  const id = uniqueId(manifest.models, asciiSlug(opts.id || baseId, 'live2d-model'));
  const displayName = opts.name || (vtube && vtube.Name) || path.basename(source);
  const outDir = path.join(MODELS_DIR, id);
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const nameMap = { motions: {}, expressions: {}, textures: {} };
  const copyRef = (rel, newName) => {
    const abs = path.join(source, rel);
    if (!fs.existsSync(abs)) fail('Referenced file missing: ' + rel);
    const dest = path.join(outDir, newName);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(abs, dest);
    return newName;
  };

  // --- moc3 / physics / cdi3 ---
  const newRefs = { ...refs };
  if (refs.Moc) newRefs.Moc = copyRef(refs.Moc, 'model.moc3');
  if (refs.Physics) newRefs.Physics = copyRef(refs.Physics, 'physics3.json');
  if (refs.DisplayInfo) newRefs.DisplayInfo = copyRef(refs.DisplayInfo, 'cdi3.json');

  // --- textures ---
  const textures = Array.isArray(refs.Textures) ? refs.Textures : [];
  newRefs.Textures = textures.map((rel, i) => {
    const ext = path.extname(rel).toLowerCase() || '.png';
    const newName = 'texture-' + String(i).padStart(2, '0') + ext;
    nameMap.textures[newName] = rel;
    return copyRef(rel, newName);
  });
  if (refs.Icon) {
    const lower = refs.Icon.toLowerCase();
    if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.webp')) newRefs.Icon = copyRef(refs.Icon, 'icon' + path.extname(refs.Icon).toLowerCase());
  } else if (fs.existsSync(path.join(source, 'icon.png'))) {
    copyRef('icon.png', 'icon.png');
    newRefs.Icon = 'icon.png';
  }

  // --- motions ---
  let motionFiles = [];
  const motionsDir = path.join(source, 'motions');
  if (fs.existsSync(motionsDir)) {
    motionFiles = listFiles(motionsDir, /\.motion3\.json$/i).map((f) => path.join('motions', f));
  } else {
    motionFiles = listFiles(source, /\.motion3\.json$/i);
  }
  const motions = {};
  motionFiles.forEach((rel, i) => {
    const orig = path.basename(rel).replace(/\.motion3\.json$/i, '');
    const group = asciiSlug(orig, null) === 'idle' || /idle/i.test(orig) ? 'Idle' : 'Motion' + String(i + 1).padStart(2, '0');
    const file = 'motion-' + String(i + 1).padStart(2, '0') + '.json';
    copyRef(rel, file);
    motions[group] = [{ File: file, FadeInTime: 0.5, FadeOutTime: 0.5 }];
    nameMap.motions[group] = orig;
  });
  // Ensure an Idle group exists (prefer the VTS idle animation, otherwise the first motion).
  const idleName = vtube && vtube.FileReferences && vtube.FileReferences.IdleAnimation;
  if (idleName) {
    const abs = path.join(source, idleName);
    if (fs.existsSync(abs)) {
      const file = 'motion-idle.json';
      fs.copyFileSync(abs, path.join(outDir, file));
      motions.Idle = [{ File: file, FadeInTime: 0.8, FadeOutTime: 0.8 }];
      nameMap.motions.Idle = path.basename(idleName).replace(/\.motion3\.json$/i, '');
    }
  }
  if (!motions.Idle && Object.keys(motions).length) {
    const first = Object.keys(motions)[0];
    motions.Idle = motions[first];
  }
  newRefs.Motions = motions;
  if (!Object.keys(motions).length) delete newRefs.Motions;

  // --- expressions ---
  const expFiles = listFiles(source, /\.exp3\.json$/i);
  const expressions = [];
  expFiles.forEach((rel, i) => {
    const orig = rel.replace(/\.exp3\.json$/i, '');
    const file = 'exp-' + String(i + 1).padStart(2, '0') + '.json';
    copyRef(rel, file);
    expressions.push({ Name: orig, File: file });
    nameMap.expressions[orig] = file;
  });
  if (expressions.length) newRefs.Expressions = expressions;

  // --- groups / hit areas are preserved from the original model3 ---
  const patched = {
    Version: model3.Version || 3,
    FileReferences: newRefs,
    Groups: model3.Groups || [],
    HitAreas: model3.HitAreas || [],
    Layout: model3.Layout,
  };
  if (!patched.Layout) delete patched.Layout;
  writeJson(path.join(outDir, 'model3.json'), patched);
  writeJson(path.join(outDir, 'name-map.json'), nameMap);

  manifest.version = 1;
  manifest.models = manifest.models.filter((m) => m.id !== id);
  manifest.models.push({ id, displayName, model3: 'models/' + id + '/model3.json', icon: newRefs.Icon ? 'models/' + id + '/' + newRefs.Icon : '', importedAt: new Date().toISOString(), motionCount: Object.keys(motions).length, expressionCount: expressions.length });
  writeJson(MANIFEST, manifest);

  log('Imported "' + displayName + '" -> public/models/' + id);
  log('  motions:     ' + Object.keys(motions).join(', '));
  log('  expressions: ' + expressions.length);
  log('  textures:    ' + textures.length);
  log('  model3:      public/models/' + id + '/model3.json');
}

main();