# Voice input

An acorn plugin that turns dictation in the agent composer into text on the Node, with no cloud
service. It's the speech engine half of acorn's voice input. Acorn's composer owns the mic, the
button, the shortcut, and the insert, and posts each recording to this plugin. For more information,
see [speech engines](https://github.com/getacorn/acorn/blob/main/docs/agent-tools/speech-engines.md) and [the composer](https://github.com/getacorn/acorn/blob/main/docs/managed-agents/composer.md).

Plugin ID `voice`, plugin API major 5. It needs an acorn with `permissions.node.dataFolder` and
`contributions.speechEngines`.

## What it does

- **Settings > Machines > Voice input** shows the model, its size, and its licence. Nothing
  downloads until you press **Download** and confirm the size. A download shows progress and can be
  cancelled. **Delete** removes the model.
- It downloads two things into its data folder: sherpa-onnx's Node addon for this platform, from
  npm, and Parakeet TDT 0.6B v2 int8 from Hugging Face. Each file's checksum is pinned in
  `src/node/catalog.ts`, and a file that doesn't match is thrown away.
- The engine is one Node process, `dist/helper.js`, that loads the model once and keeps it. The
  composer's status read starts it, so the first dictation doesn't wait for the load. A crash restarts
  it once. A second shows **Try again**.
- The dictionary replaces words the model gets wrong, such as "Tori" for "Tauri". Whole words only,
  ignoring case.
- Audio and text are never logged, audited, or written to disk. A download and a delete are in the
  owner's audit trail.

## Permissions

| Permission | Why |
| --- | --- |
| `dataFolder` | The engine, about 34 MB, and the model, about 661 MB |
| `exec` | Starting the engine process, and `tar` to unpack the engine package |
| `net` | `registry.npmjs.org` for the engine, and `huggingface.co` plus the file hosts it redirects to for the model |

The engine process runs with the worker's permission flags, which Node passes on, plus
`--allow-addons`, because sherpa-onnx is a native addon. A native addon runs outside Node's permission
model, so `exec` is the grant that matters here.

## The data folder

```text
engine/2.0.1/package/        sherpa-onnx-<platform>-<arch>, as npm publishes it
models/parakeet-tdt-0.6b-v2-int8/
settings.json                the dictionary
```

## Speed

Measured on an M2 Pro on November 19, 2026, with the model loaded, 4 threads, on clips from macOS
`say`: about 160 ms for a 6 s clip and 356 ms for a 12 s clip. The model loads in under a second
once the files are in the disk cache, and in about 3 seconds cold.

## Build and install

```sh
pnpm install
pnpm check          # tsc, vitest, and the build
```

The build writes `dist/`. In acorn, open **Settings > Plugins > Installed**, choose **Install…**, and
pick the `dist` folder. While you work on it, turn on development mode on its **Permissions** tab.

`acorn-plugin-sdk` and `acorn-plugin-types` aren't on npm, so `packs/` holds packed copies of
both, at SDK 1.3.0. To move to a newer SDK, pack both from an Acorn checkout with
`pnpm --filter acorn-plugin-sdk pack` and `pnpm --filter acorn-plugin-types pack`, replace the files in
`packs/`, and update the file names in `package.json` and `pnpm-workspace.yaml`. Then run `pnpm install`.

`src/node/engine.test.ts` runs the real helper, addon, and model when they're in
`~/.cache/acorn-voice-spike`, and skips otherwise.

## Not done yet

- One model, English only. A multilingual model, such as Parakeet v3, would add a language choice.
- Windows has no engine package in the catalog.
- Downloads don't show in the Node's list of running work (`ctx.runs`).
- The Hugging Face file hosts in `net` were the ones seen from New Zealand on November 19, 2026.
  Another region may redirect elsewhere, which acorn's network check would refuse.
