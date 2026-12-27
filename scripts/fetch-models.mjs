#!/usr/bin/env node
/**
 * Fetch the local assets Victor needs for on-device hand tracking.
 *
 * Installed into `public/`:
 *
 *   models/hand_landmarker.task   the MediaPipe hand model (~7.5 MB)
 *   models/Xenova/whisper-tiny.en hearing speech on this computer (~150 MB)
 *   models/onnx-community/Kokoro* the natural British voice (~165 MB)
 *   mediapipe/wasm/*, onnx/*      what they run on
 *
 * All are served from Victor's own origin rather than a CDN. That is required
 * by the application's content security policy, which permits no external
 * origins, and it is what keeps camera frames on the machine.
 *
 * Neither is committed to the repository - model weights do not belong in git.
 * Run this once after cloning, or whenever public/ has been cleaned.
 *
 * The hand model is published by Google, and the voice by hexgrad, both under
 * the Apache 2.0 licence. What is there already is not fetched again.
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, cp, access, stat, readdir, rename, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_DEST = join(root, 'public', 'models', 'hand_landmarker.task');
const WASM_SRC = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const ORT_SRC = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const ORT_DEST = join(root, 'public', 'onnx');
const WASM_DEST = join(root, 'public', 'mediapipe', 'wasm');
const CMAP_SRC = join(root, 'node_modules', 'pdfjs-dist', 'cmaps');
const CMAP_DEST = join(root, 'public', 'pdfjs', 'cmaps');

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function humanBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * Fetch a file, and only call it by its name once all of it is there.
 *
 * Written straight to its place, one that was interrupted looked finished: it
 * was "already present" every time after, and never worked.
 */
async function download(url, dest, { sha256 } = {}) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${dest.split(/[\\/]/).pop()} could not be downloaded (HTTP ${response.status})`);
  await mkdir(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
    if (sha256 !== undefined) {
      const hash = createHash('sha256');
      await pipeline(createReadStream(part), hash);
      if (hash.digest('hex') !== sha256) throw new Error(`${dest.split(/[\\/]/).pop()} is not the file it should be, so it was not kept`);
    }
    await rename(part, dest);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  return (await stat(dest)).size;
}

/**
 * The ONNX runtime that Whisper executes on.
 *
 * Without this, onnxruntime-web fetches its WASM backend from a jsdelivr CDN
 * at load time, which the content security policy blocks - and the failure
 * surfaces as "no available backend found", which reads like a broken model
 * rather than a blocked network request.
 */
async function copyOnnxRuntime() {
  if (!(await exists(ORT_SRC))) {
    throw new Error(
      'onnxruntime-web not found in node_modules. Run "npm install" before this script.',
    );
  }
  await mkdir(ORT_DEST, { recursive: true });

  const entries = await readdir(ORT_SRC);
  let copied = 0;
  for (const entry of entries) {
    // Only the runtime binaries and their loaders are needed in public/.
    if (!/^ort-wasm.*.(wasm|mjs)$/.test(entry)) continue;
    await cp(join(ORT_SRC, entry), join(ORT_DEST, entry));
    copied += 1;
  }
  console.log(`ONNX runtime installed: ${ORT_DEST} (${copied} files)`);
}

async function fetchModel() {
  if (await exists(MODEL_DEST)) {
    const info = await stat(MODEL_DEST);
    console.log(`Model already present (${humanBytes(info.size)}). Skipping.`);
    return;
  }

  console.log('Downloading hand landmark model...');
  const size = await download(MODEL_URL, MODEL_DEST);
  console.log(`Model installed: ${MODEL_DEST} (${humanBytes(size)})`);
}

/**
 * Character maps for pdf.js.
 *
 * Only needed for documents using predefined CMaps - CJK text, mostly. Without
 * them those PDFs extract as nothing useful, and pdf.js would otherwise fetch
 * them from a CDN, which the content policy refuses. The standard font data is
 * deliberately not copied: it exists to make a PDF look right, and Victor only
 * reads their text.
 */
async function copyCmaps() {
  if (!(await exists(CMAP_SRC))) {
    throw new Error('pdfjs-dist not found in node_modules. Run "npm install" before this script.');
  }
  await mkdir(CMAP_DEST, { recursive: true });
  await cp(CMAP_SRC, CMAP_DEST, { recursive: true });
  console.log(`PDF character maps installed: ${CMAP_DEST}`);
}

async function copyWasm() {
  if (!(await exists(WASM_SRC))) {
    throw new Error(
      'MediaPipe WASM not found in node_modules. Run "npm install" before this script.',
    );
  }
  await mkdir(WASM_DEST, { recursive: true });
  await cp(WASM_SRC, WASM_DEST, { recursive: true });
  console.log(`WASM runtime installed: ${WASM_DEST}`);
}


/**
 * Whisper weights for on-device speech recognition.
 *
 * transformers.js expects a HuggingFace-style layout under localModelPath, so
 * the files keep their original names and folder shape.
 */
const WHISPER_REPO = 'Xenova/whisper-tiny.en';
const WHISPER_FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'preprocessor_config.json',
  'generation_config.json',
  // fp32, not the smaller _quantized export: this onnxruntime cannot consume
  // that older quantisation and fails with "Missing required scale". Larger
  // download, but it is the variant that actually runs.
  'onnx/encoder_model.onnx',
  'onnx/decoder_model_merged.onnx',
];

async function fetchWhisper() {
  const base = join(root, 'public', 'models', WHISPER_REPO);
  let downloaded = 0;

  for (const file of WHISPER_FILES) {
    const dest = join(base, ...file.split('/'));
    if (await exists(dest)) continue;

    const size = await download(`https://huggingface.co/${WHISPER_REPO}/resolve/main/${file}`, dest);
    console.log(`  ${file} (${humanBytes(size)})`);
    downloaded += 1;
  }

  console.log(
    downloaded === 0
      ? 'Speech model already present. Skipping.'
      : `Speech model installed: ${base}`,
  );
}

/**
 * The natural British voice, for when ElevenLabs cannot.
 *
 * One version of it and no other, by its fingerprint: what is run here is what
 * was tried, whatever is put in its place later.
 */
const VOICE_REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const VOICE_VERSION = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const VOICE_FILES = {
  'config.json': 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f',
  'tokenizer.json': '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
  'tokenizer_config.json': 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
  'voices/bm_george.bin': 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
  'onnx/model_fp16.onnx': 'ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a',
};

async function fetchVoice() {
  let downloaded = 0;
  for (const [file, sha256] of Object.entries(VOICE_FILES)) {
    const dest = join(root, 'public', 'models', VOICE_REPO, ...file.split('/'));
    if (await exists(dest)) continue;
    if (file.endsWith('.onnx')) console.log('  The voice itself is 156 MB, so this one takes a while...');
    const size = await download(`https://huggingface.co/${VOICE_REPO}/resolve/${VOICE_VERSION}/${file}`, dest, { sha256 });
    console.log(`  ${file} (${humanBytes(size)})`);
    downloaded += 1;
  }
  console.log(downloaded === 0 ? 'British voice already present. Skipping.' : 'British voice installed.');
}

/*
  With --voice, only what George needs. Run before every start, so it says
  nothing when all is there, and never stops Victor from starting.
*/
const voiceOnly = process.argv.includes('--voice');
async function runtimeIfMissing() {
  if (!(await exists(join(ORT_DEST, 'ort-wasm-simd-threaded.wasm')))) await copyOnnxRuntime();
}
async function voiceIfMissing() {
  const missing = await Promise.all(Object.keys(VOICE_FILES).map(async (file) => !(await exists(join(root, 'public', 'models', VOICE_REPO, ...file.split('/'))))));
  if (!missing.includes(true)) return;
  console.log("Fetching Victor's British voice, once. It is 156 MB, so this can take a few minutes...");
  await fetchVoice();
}

// Each by itself: one that cannot be reached is no reason to go without the rest.
const missing = [];
for (const [name, install] of voiceOnly ? [['the speech runtime', runtimeIfMissing], ['the British voice', voiceIfMissing]] : [
  ['the hand tracking runtime', copyWasm],
  ['the speech runtime', copyOnnxRuntime],
  ['PDF character maps', copyCmaps],
  ['the hand model', fetchModel],
  ['the speech recogniser', fetchWhisper],
  ['the British voice', fetchVoice],
]) {
  try {
    await install();
  } catch (error) {
    missing.push(name);
    console.error(`\nCould not install ${name}: ${error.message}${error.cause?.message ? ` (${error.cause.message})` : ''}\n`);
  }
}
if (voiceOnly) {
  if (missing.length > 0) console.error('Victor starts without it, and tries again next time.\n');
} else if (missing.length === 0) {
  console.log('\nAll assets ready. Served locally - nothing calls out at runtime.');
} else {
  console.error(`Not installed: ${missing.join(', ')}. The rest is ready. Run this again to try once more.`);
  process.exitCode = 1;
}
