#!/usr/bin/env node
/**
 * Fetch the local assets Victor needs for on-device hand tracking.
 *
 * Two things are installed into `public/`:
 *
 *   models/hand_landmarker.task   the MediaPipe hand model (~7.5 MB)
 *   mediapipe/wasm/*              the MediaPipe vision WASM runtime
 *
 * Both are served from Victor's own origin rather than a CDN. That is required
 * by the application's content security policy, which permits no external
 * origins, and it is what keeps camera frames on the machine.
 *
 * Neither is committed to the repository - model weights do not belong in git.
 * Run this once after cloning, or whenever public/ has been cleaned.
 *
 * The model is published by Google under the Apache 2.0 licence.
 */

import { createWriteStream } from 'node:fs';
import { mkdir, cp, access, stat, readdir } from 'node:fs/promises';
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
  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) {
    throw new Error(`Model download failed: HTTP ${response.status}`);
  }

  await mkdir(dirname(MODEL_DEST), { recursive: true });
  await pipeline(Readable.fromWeb(response.body), createWriteStream(MODEL_DEST));

  const info = await stat(MODEL_DEST);
  console.log(`Model installed: ${MODEL_DEST} (${humanBytes(info.size)})`);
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

    const url = `https://huggingface.co/${WHISPER_REPO}/resolve/main/${file}`;
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Whisper file failed: ${file} (HTTP ${response.status})`);
    }

    await mkdir(dirname(dest), { recursive: true });
    await pipeline(Readable.fromWeb(response.body), createWriteStream(dest));
    const info = await stat(dest);
    console.log(`  ${file} (${humanBytes(info.size)})`);
    downloaded += 1;
  }

  console.log(
    downloaded === 0
      ? 'Speech model already present. Skipping.'
      : `Speech model installed: ${base}`,
  );
}

try {
  await copyWasm();
  await copyOnnxRuntime();
  await copyCmaps();
  await fetchModel();
  console.log('\nDownloading speech model...');
  await fetchWhisper();
  console.log('\nAll assets ready. Served locally - nothing calls out at runtime.');
} catch (error) {
  console.error(`\nCould not install local model assets: ${error.message}`);
  console.error('Hand tracking and speech will report themselves unavailable until this succeeds.');
  process.exitCode = 1;
}
