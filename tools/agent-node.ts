import { readFileSync } from 'node:fs'
import { loadRanker } from '../agent/ranker'
/** Exactly the WASM CPU backend used in the browser, including the quantized model. */
export const localEvidenceModel = () =>
  loadRanker({
    model: readFileSync('weights/reader.onnx'),
    vocab: readFileSync('weights/vocab.txt'),
    wasm: readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'),
  })
