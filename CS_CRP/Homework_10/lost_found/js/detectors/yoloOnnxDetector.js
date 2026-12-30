/**
 * Client-Side YOLO ONNX Detector (via onnxruntime-web)
 * Supports standard YOLO Detect outputs [1, 4 + numClasses, N]
 * and YOLO-Seg outputs [1, 4 + numClasses + 32, N] (bounding boxes only).
 */

const DEFAULT_INPUT_SIZE = 640;
const INTERNAL_CONF_THRESHOLD = 0.15;
const NMS_IOU_THRESHOLD = 0.45;
const PREPROCESS_CACHE = new WeakMap();

let ortConfigured = false;

function ensureOrtConfigured() {
  if (typeof window.ort === "undefined") {
    throw new Error("onnxruntime-web (ort) is not loaded.");
  }
  if (!ortConfigured) {
    window.ort.env.wasm.wasmPaths = new URL("./vendor/ort/", window.location.href).href;
    window.ort.env.wasm.numThreads = 1;
    ortConfigured = true;
  }
}

/**
 * Letterbox an HTMLImageElement onto a 640x640 canvas and return BCHW Float32Array.
 */
function preprocessImage(img, inputSize) {
  let cachedBySize = PREPROCESS_CACHE.get(img);
  if (!cachedBySize) {
    cachedBySize = new Map();
    PREPROCESS_CACHE.set(img, cachedBySize);
  }
  const cached = cachedBySize.get(inputSize);
  if (cached) return cached;

  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  const scale = Math.min(inputSize / srcW, inputSize / srcH);
  const newW = Math.round(srcW * scale);
  const newH = Math.round(srcH * scale);
  const padX = Math.floor((inputSize - newW) / 2);
  const padY = Math.floor((inputSize - newH) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = inputSize;
  canvas.height = inputSize;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "rgb(114, 114, 114)";
  ctx.fillRect(0, 0, inputSize, inputSize);
  ctx.drawImage(img, padX, padY, newW, newH);

  const { data } = ctx.getImageData(0, 0, inputSize, inputSize);
  const planeSize = inputSize * inputSize;
  const floatData = new Float32Array(3 * planeSize);

  for (let i = 0; i < planeSize; i++) {
    const idx = i * 4;
    floatData[i] = data[idx] / 255.0;
    floatData[planeSize + i] = data[idx + 1] / 255.0;
    floatData[2 * planeSize + i] = data[idx + 2] / 255.0;
  }

  const preprocessed = {
    tensor: new window.ort.Tensor("float32", floatData, [1, 3, inputSize, inputSize]),
    scale,
    padX,
    padY,
    srcW,
    srcH,
  };
  cachedBySize.set(inputSize, preprocessed);
  return preprocessed;
}

function computeIoU(boxA, boxB) {
  const [ax, ay, aw, ah] = boxA;
  const [bx, by, bw, bh] = boxB;
  const x1 = Math.max(ax, bx);
  const y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw);
  const y2 = Math.min(ay + ah, by + bh);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  const unionArea = aw * ah + bw * bh - interArea;
  const minArea = Math.min(aw * ah, bw * bh);
  return {
    iou: unionArea > 0 ? interArea / unionArea : 0,
    containment: minArea > 0 ? interArea / minArea : 0,
  };
}

function applyNMS(detections, iouThreshold) {
  const sorted = [...detections].sort((a, b) => b.score - a.score);
  const kept = [];

  for (const cand of sorted) {
    let suppress = false;
    for (const prev of kept) {
      if (prev.category === cand.category) {
        const { iou, containment } = computeIoU(prev.bbox, cand.bbox);
        if (iou > iouThreshold || containment > 0.7) {
          suppress = true;
          break;
        }
      }
    }
    if (!suppress) {
      kept.push(cand);
    }
  }
  return kept;
}

export class YoloOnnxDetector {
  /**
   * @param {object} options
   * @param {string} options.modelPath
   * @param {number} options.numClasses
   * @param {Record<number, string>} options.classMap - maps raw class index to final category
   * @param {string} options.sourceLabel
   */
  constructor({
    modelPath,
    numClasses,
    classMap,
    sourceLabel,
    inputSize = DEFAULT_INPUT_SIZE,
    minConfidence = INTERNAL_CONF_THRESHOLD,
  }) {
    this.modelPath = modelPath;
    this.numClasses = numClasses;
    this.classMap = classMap;
    this.sourceLabel = sourceLabel;
    this.inputSize = inputSize;
    this.minConfidence = minConfidence;
    this.session = null;
  }

  async load() {
    ensureOrtConfigured();
    this.session = await window.ort.InferenceSession.create(this.modelPath, {
      executionProviders: ["wasm"],
    });
  }

  async detect(img) {
    if (!this.session) {
      throw new Error(`${this.sourceLabel} session not loaded.`);
    }

    const { tensor, scale, padX, padY, srcW, srcH } = preprocessImage(img, this.inputSize);
    const inputName = this.session.inputNames[0];
    const results = await this.session.run({ [inputName]: tensor });
    const outputTensor = results[this.session.outputNames[0]];
    const data = outputTensor.data;
    const dims = outputTensor.dims; // [1, channels, numAnchors]

    const numAnchors = dims[2];
    const candidates = [];

    for (let i = 0; i < numAnchors; i++) {
      let bestClass = -1;
      let bestScore = 0;

      for (let c = 0; c < this.numClasses; c++) {
        const score = data[(4 + c) * numAnchors + i];
        if (score > bestScore) {
          bestScore = score;
          bestClass = c;
        }
      }

      if (bestScore < this.minConfidence) continue;
      const mappedCategory = this.classMap[bestClass];
      if (!mappedCategory) continue;

      const cx = data[0 * numAnchors + i];
      const cy = data[1 * numAnchors + i];
      const w = data[2 * numAnchors + i];
      const h = data[3 * numAnchors + i];

      const x1 = Math.max(0, (cx - w / 2 - padX) / scale);
      const y1 = Math.max(0, (cy - h / 2 - padY) / scale);
      const x2 = Math.min(srcW, (cx + w / 2 - padX) / scale);
      const y2 = Math.min(srcH, (cy + h / 2 - padY) / scale);

      const boxW = x2 - x1;
      const boxH = y2 - y1;
      if (boxW <= 1 || boxH <= 1) continue;

      candidates.push({
        category: mappedCategory,
        rawClassIndex: bestClass,
        score: bestScore,
        bbox: [x1, y1, boxW, boxH],
        source: this.sourceLabel,
      });
    }

    return applyNMS(candidates, NMS_IOU_THRESHOLD);
  }
}
