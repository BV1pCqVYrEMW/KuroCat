# Live2D patch set for KuroCat

These patches add a generic **Live2D (VTube Studio / Cubism 4)** renderer to
KuroCat. They are applied on top of upstream `qianyiai/KuroCat` by
`.github/workflows/live2d-build.yml` so the fork keeps working after upstream
updates.

## What the patch adds

- `src/live2dPet.ts` / `src/live2dTypes.ts` - pixi.js + pixi-live2d-display
  overlay engine (lazy-loaded; idle motion, physics, eye blink, expressions).
- `scripts/import-live2d-model.mjs` - imports a standard VTube Studio / Cubism 4
  model folder (model3.json + moc3 + textures + motion3 + exp3 + physics3) into
  `public/models/<id>/`, ASCII-renames files, and regenerates
  `public/models/manifest.json`.
- `public/models/` + `public/vendor/live2dcubismcore.min.js` - bundled model
  assets and the Cubism 4 Core runtime.
- `src/main.ts`, `src/menuMain.ts`, `index.html`, `menu.html`, `src/pet.css`,
  `src-tauri/src/config.rs`, `locales/*` - the third render mode
  (`live2d`), model picker, status-to-expression/motion mapping.

## Status mapping

| Agent status | Expression | Motion |
| --- | --- | --- |
| thinking | 呆呆眼 / 问号 | - |
| working | 星星眼 | chui pao pao |
| waiting | 感叹号 / 号 + 流汗 | - |
| error | 晕晕 / 流汗 | 喷水 |
| done | 开心 / 星星心 / 心跳 | 自拍简单 |
| idle | - | Idle loop |

Mapping is keyword-based on the original file names, so other VTS models work
without code changes as long as they ship similarly named expressions/motions;
unknown names simply fall back to the idle loop.

## Importing another model

```powershell
npm run live2d:import -- "D:\path\to\MyVtsModel"
```

The importer prints the detected motions/expressions and updates
`public/models/manifest.json`; the new model appears in the app menu
(render mode Live2D -> model picker).

## Updating after an upstream release

1. Generate a fresh patch: `git diff --binary <upstream-base>..<branch> -- . > patches/live2d/0001-live2d.patch`
2. Run the workflow with `mode=upstream_patch`, `upstream_ref=<new tag>`.
3. If `git apply` conflicts, rebase the branch, regenerate the patch, retry.

## Licensing

- `public/vendor/live2dcubismcore.min.js`: Live2D Cubism SDK (see vendor NOTICE).
- Model assets: third-party work, free sharing; resale and plagiarism are
  prohibited. Do not publish these assets or the resulting installer publicly.

## Custom key / mouse sound packs (added in this fork)

`scripts/import-sound-pack.mjs` turns a folder of audio files into a
`public/sounds/<id>/pack.json` sound pack and updates
`public/sounds/manifest.json`. The app menu (right-click -> 音效 -> 键鼠音效包)
then lets you switch packs at runtime; missing slots fall back to the built-in
typing/mouse sounds.

```powershell
npm run sound:import -- "D:\path\to\mySounds" --id my-pack --name "我的键盘音"
npm run sound:import -- --list
```

Slot names (21): `k0..k7`, `up0..up3`, `space0`, `space1`, `space_up`,
`enter`, `enter_up`, `backspace`, `mouse_down0`, `mouse_down1`, `mouse_up0`.

Without a `pack.json`, files are matched by name convention: files literally
named after a slot win (`backspace.wav`, `mouse_down1.mp3`), then keywords
(`mouse`/`click`, `space`, `enter`, `backspace`), then the remaining files fill
`k0..k7` / `up0..up3` in natural order. With a `pack.json` you can map slots
explicitly and give per-slot `gain`/`rate` multipliers:

```json
{
  "version": 1,
  "slots": {
    "k0": "my-k0.wav",
    "mouse_down0": { "file": "click.wav", "gain": 0.8, "rate": 1.05 }
  }
}
```

The selected pack is stored as `soundPack` in
`%APPDATA%\kuro-cat-pet\settings.json`; an empty value means built-in sounds.
Audio formats supported by WebView2 (mp3/wav/ogg/m4a/flac) work; files that fail
to decode are skipped per slot without breaking the app.
