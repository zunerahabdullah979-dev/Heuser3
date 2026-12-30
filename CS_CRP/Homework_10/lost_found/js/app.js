/**
 * Enchanted Treasure Vault — Main Application Controller
 * Runs 100% client-side inference + IndexedDB local storage.
 * Final 6 Categories: bottle, bags, upper_wear, wallets, eyeglasses, others.
 */

import {
  ACCEPTED_IMAGE_TYPES,
  ACCESSORIES_CLASS_MAP,
  BOTTLE_CLASS_MAP,
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  FINAL_CATEGORIES,
  MAX_IMAGE_FILE_MB,
  UPPER_WEAR_CLASS_MAP,
} from "./config.js";
import { deleteItemById, getAllItems, saveItem } from "./db.js";
import { MediaPipeBagDetector } from "./detectors/mediapipeDetector.js";
import { YoloOnnxDetector } from "./detectors/yoloOnnxDetector.js";
import {
  clearAlert,
  escapeHtml,
  injectCategoryIcons,
  renderCanvasDetections,
  renderResultsPanel,
  resetResultsPanel,
  setModelStatus,
  showAlert,
} from "./ui.js";

const state = {
  currentImage: null,
  currentObjectUrl: null,
  pendingObjectUrl: null,
  imageSelectionId: 0,
  currentFileName: "",
  loadedDetectors: [],
  accessoriesDetector: null,
  lastDetections: [],
  lastElapsedMs: null,
  modelLoadPromise: null,
  isDetecting: false,
  savedItems: [],
  savedCategoryFilter: "all",
};
const DETECTION_TRACE = new URLSearchParams(window.location.search).has("trace");

const dropZone = document.getElementById("dropZone");
const dropZonePrompt = document.getElementById("dropZonePrompt");
const canvasWrapper = document.getElementById("canvasWrapper");
const imageInput = document.getElementById("imageInput");
const detectBtn = document.getElementById("detectBtn");
const clearBtn = document.getElementById("clearBtn");
const fileMeta = document.getElementById("fileMeta");
const confidenceSlider = document.getElementById("confidenceSlider");
const confidenceValue = document.getElementById("confidenceValue");
const reviewForm = document.getElementById("reviewForm");
const reviewCategory = document.getElementById("reviewCategory");
const reviewStatus = document.getElementById("reviewStatus");
const reviewTitle = document.getElementById("reviewTitle");
const reviewDescription = document.getElementById("reviewDescription");
const saveFeedback = document.getElementById("saveFeedback");
const duplicateWarningBanner = document.getElementById("duplicateWarningBanner");
const duplicateWarningText = document.getElementById("duplicateWarningText");
const detectProgressWrap = document.getElementById("detectProgressWrap");

async function init() {
  window.addEventListener("error", (e) => {
    setModelStatus("error", `Initialization error: ${e.message || "Unexpected error"}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    setModelStatus("error", `Runtime error: ${e.reason?.message || e.reason || "Unhandled error"}`);
  });

  injectCategoryIcons();
  bindEvents();
  await refreshSavedItemsFromDB();
  setModelStatus("pending", "Models load when you open the Discovery Chamber.");
}

function bindEvents() {
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.getElementById("startDetectionCta")?.addEventListener("click", () => {
    switchView("detectView");
  });
  document.getElementById("viewVaultFromDashBtn")?.addEventListener("click", () => {
    switchView("savedView");
  });
  document.getElementById("browseImageBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    imageInput.click();
  });
  document.getElementById("cancelReviewBtn")?.addEventListener("click", () => {
    reviewForm.classList.add("hidden");
  });

  dropZone.addEventListener("click", (e) => {
    if (!state.currentImage || e.target === dropZone || e.target.closest("#dropZonePrompt")) {
      imageInput.click();
    }
  });
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      imageInput.click();
    }
  });
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelection(file);
  });
  imageInput.addEventListener("change", () => {
    const file = imageInput.files?.[0];
    if (file) handleFileSelection(file);
  });

  confidenceSlider.addEventListener("input", () => {
    confidenceValue.textContent = `${confidenceSlider.value}%`;
    if (state.currentImage && state.lastElapsedMs !== null) {
      const filtered = filterByThreshold(state.lastDetections);
      renderCanvasDetections(state.currentImage, filtered);
      renderResultsPanel(filtered, state.lastElapsedMs);
      populateReviewForm(filtered);
    }
  });

  clearBtn.addEventListener("click", clearImage);
  detectBtn.addEventListener("click", runDetection);
  reviewForm.addEventListener("submit", handleSaveItem);
  reviewCategory.addEventListener("change", checkDuplicateWarning);
  reviewTitle.addEventListener("input", checkDuplicateWarning);

  document.getElementById("searchInput").addEventListener("input", renderSavedItems);
  document.getElementById("filterStatus").addEventListener("change", renderSavedItems);
  document.getElementById("sortOrder").addEventListener("change", renderSavedItems);
  document.querySelectorAll("#savedCategoryTabs .filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll("#savedCategoryTabs .filter-tab").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.savedCategoryFilter = tab.dataset.cat;
      renderSavedItems();
    });
  });

  document.getElementById("exportJsonBtn").addEventListener("click", exportSavedJson);
  document.getElementById("dashExportBtn").addEventListener("click", exportSavedJson);

  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  document.getElementById("modalCancelBtn")?.addEventListener("click", closeModal);
  document.getElementById("itemModal").addEventListener("click", (e) => {
    if (e.target.id === "itemModal") closeModal();
  });
  document.getElementById("modalEditForm").addEventListener("submit", handleModalSave);
  document.getElementById("modalDeleteBtn").addEventListener("click", handleModalDelete);
}

function switchView(viewId) {
  document.querySelectorAll(".view-section").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== viewId);
  });
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewId);
  });
  if (viewId === "savedView") renderSavedItems();
  if (viewId === "dashboardView") renderDashboard();
  if (viewId === "detectView") void loadModels();
}

function setModelPill(pillId, stateClass, text) {
  const el = document.getElementById(pillId);
  if (!el) return;
  el.className = `model-pill ${stateClass}`;
  el.textContent = text;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
    ),
  ]);
}

function loadModels() {
  if (!state.modelLoadPromise) {
    state.modelLoadPromise = initializeModels().catch((err) => {
      console.error("Model initialization error:", err);
      setModelStatus("error", `Model initialization failed: ${err?.message || "Unexpected error"}`);
      showAlert("Model initialization failed. Check the browser console for details.", true);
      updateDetectButtonState();
    });
  }
  return state.modelLoadPromise;
}

async function initializeModels() {
  setModelStatus("pending", "Loading client-side AI models (ONNX + MediaPipe)…");

  const specs = [
    {
      pillId: "pill-bottle",
      shortName: "Bottle",
      name: "Bottle (YOLO26n ONNX)",
      instance: new YoloOnnxDetector({
        modelPath: "./models/best_bottle_model.onnx",
        numClasses: 3,
        classMap: BOTTLE_CLASS_MAP,
        sourceLabel: "YOLO26n Bottle ONNX",
        minConfidence: 0.50,
      }),
    },
    {
      pillId: "pill-bag",
      shortName: "Bags/General",
      name: "Bags & General (MediaPipe EfficientDet-Lite0)",
      instance: new MediaPipeBagDetector({
        modelPath: "./models/efficientdet_lite0.tflite",
      }),
    },
    {
      pillId: "pill-upper",
      shortName: "Upper_wear",
      name: "Upper_wear (DeepFashion2 ONNX)",
      instance: new YoloOnnxDetector({
        modelPath: "./models/best_upperwear_model.onnx",
        numClasses: 13,
        classMap: UPPER_WEAR_CLASS_MAP,
        sourceLabel: "DeepFashion2 YOLO ONNX",
      }),
    },
    {
      pillId: "pill-acc",
      shortName: "Wallets/Eyeglasses/Bags",
      name: "Wallets/Eyeglasses/Bags (YOLO26n INT8)",
      instance: new YoloOnnxDetector({
        modelPath: "./models/best_accessories_int8.onnx",
        numClasses: 3,
        classMap: ACCESSORIES_CLASS_MAP,
        sourceLabel: "YOLO26n Accessories ONNX",
        inputSize: 416,
        minConfidence: 0.35,
      }),
    },
  ];

  specs.forEach((s) => setModelPill(s.pillId, "pending", `${s.shortName}: Loading…`));

  const results = await Promise.allSettled(
    specs.map(async (s) => {
      try {
        await withTimeout(s.instance.load(), 25000, s.name);
        setModelPill(s.pillId, "ready", `${s.shortName}: Ready`);
        return s;
      } catch (err) {
        setModelPill(s.pillId, "error", `${s.shortName}: Failed`);
        throw err;
      }
    })
  );

  const loaded = [];
  const failed = [];
  results.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      if (res.value.pillId === "pill-acc") {
        state.accessoriesDetector = res.value.instance;
      } else {
        loaded.push(res.value.instance);
      }
    } else {
      console.error(`Failed to load ${specs[idx].name}:`, res.reason);
      failed.push(specs[idx].name);
    }
  });

  state.loadedDetectors = loaded;

  if (failed.length === 0) {
    setModelStatus("ready", "All 4 browser models loaded — ready for local inference.");
  } else if (loaded.length > 0) {
    setModelStatus(
      "pending",
      `Partial load: ${specs.length - failed.length}/${specs.length} models ready. Failed: ${failed.join(", ")}.`
    );
    showAlert(`Some models failed to load: ${failed.join(", ")}.`, false);
  } else {
    setModelStatus("error", "Model loading failed. Check browser console for details.");
    showAlert("All AI models failed to load. Please refresh or check model files.", true);
  }

  updateDetectButtonState();
}

function updateDetectButtonState() {
  detectBtn.disabled =
    !state.currentImage || state.loadedDetectors.length === 0 || state.isDetecting;
}

function filterByThreshold(detections) {
  const threshold = Number(confidenceSlider.value) / 100;
  return detections.filter((d) => d.score >= threshold);
}

function isSupportedImageFile(file) {
  if (file.type && ACCEPTED_IMAGE_TYPES.has(file.type.toLowerCase())) return true;
  if (!file.type && /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name || "")) return true;
  return false;
}

function handleFileSelection(file) {
  clearAlert();
  saveFeedback.textContent = "";

  if (!isSupportedImageFile(file)) {
    showAlert(
      `Unsupported file type (${file.type || file.name || "unknown"}). Please upload a JPG, JPEG, PNG, WebP, GIF, or BMP image.`,
      true
    );
    return;
  }

  const sizeMB = file.size / (1024 * 1024);
  if (sizeMB > MAX_IMAGE_FILE_MB) {
    showAlert(
      `File is too large (${sizeMB.toFixed(1)} MB). Maximum supported size is ${MAX_IMAGE_FILE_MB} MB.`,
      true
    );
    return;
  }

  state.imageSelectionId += 1;
  const selectionId = state.imageSelectionId;
  if (state.currentObjectUrl) URL.revokeObjectURL(state.currentObjectUrl);
  if (state.pendingObjectUrl) URL.revokeObjectURL(state.pendingObjectUrl);
  state.currentObjectUrl = null;

  const objectUrl = URL.createObjectURL(file);
  state.pendingObjectUrl = objectUrl;
  const img = new Image();
  img.decoding = "async";

  img.onload = () => {
    if (selectionId !== state.imageSelectionId) {
      URL.revokeObjectURL(objectUrl);
      return;
    }
    state.pendingObjectUrl = null;
    state.currentImage = img;
    state.currentObjectUrl = objectUrl;
    state.currentFileName = file.name;
    state.lastDetections = [];
    state.lastElapsedMs = null;

    dropZonePrompt.classList.add("hidden");
    canvasWrapper.classList.remove("hidden");
    dropZone.classList.add("has-image");
    reviewForm.classList.add("hidden");

    renderCanvasDetections(img, []);
    resetResultsPanel();

    clearBtn.disabled = false;
    updateDetectButtonState();
    fileMeta.textContent = `${file.name} (${img.naturalWidth}×${img.naturalHeight}, ${sizeMB.toFixed(2)} MB)`;
  };

  img.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    if (selectionId === state.imageSelectionId) {
      state.pendingObjectUrl = null;
      showAlert("Could not decode this image file. It may be corrupted or unsupported.", true);
    }
  };

  img.src = objectUrl;
}

function clearImage() {
  state.imageSelectionId += 1;
  if (state.currentObjectUrl) {
    URL.revokeObjectURL(state.currentObjectUrl);
    state.currentObjectUrl = null;
  }
  if (state.pendingObjectUrl) {
    URL.revokeObjectURL(state.pendingObjectUrl);
    state.pendingObjectUrl = null;
  }
  state.currentImage = null;
  state.currentFileName = "";
  state.lastDetections = [];
  state.lastElapsedMs = null;
  imageInput.value = "";

  canvasWrapper.classList.add("hidden");
  dropZonePrompt.classList.remove("hidden");
  dropZone.classList.remove("has-image");
  reviewForm.classList.add("hidden");
  duplicateWarningBanner.classList.add("hidden");

  clearBtn.disabled = true;
  updateDetectButtonState();
  fileMeta.textContent = "No image selected";

  clearAlert();
  resetResultsPanel();
}

function boxOverlapMetrics(boxA, boxB) {
  const [ax, ay, aw, ah] = boxA;
  const [bx, by, bw, bh] = boxB;
  const x1 = Math.max(ax, bx);
  const y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw);
  const y2 = Math.min(ay + ah, by + bh);
  const interArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const unionArea = aw * ah + bw * bh - interArea;
  const minArea = Math.min(aw * ah, bw * bh);
  return {
    iou: unionArea > 0 ? interArea / unionArea : 0,
    containment: minArea > 0 ? interArea / minArea : 0,
  };
}

function deduplicateByCategory(dets, iouThresh = 0.45) {
  const sorted = [...dets].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const cand of sorted) {
    const dup = kept.some((prev) => {
      if (prev.category !== cand.category) return false;
      const { iou, containment } = boxOverlapMetrics(prev.bbox, cand.bbox);
      return iou >= iouThresh || containment >= 0.70;
    });
    if (!dup) kept.push(cand);
  }
  return kept;
}

async function postprocessDetections(rawDetections, img) {
  let dets = [...rawDetections];

  // Run Accessories (Wallets, Eyeglasses, Bags) detector
  if (state.accessoriesDetector) {
    const accDets = await state.accessoriesDetector.detect(img);
    if (DETECTION_TRACE) {
      console.info("Raw detector predictions", JSON.stringify({ detector: "YOLO26n Accessories ONNX", predictions: accDets }));
    }
    const primaryUpper = dets.filter((d) => d.category === "upper_wear" && d.score >= 0.70);
    const mpBottlesPre = dets.filter((d) => d.category === "bottle" && d.source?.startsWith("MediaPipe"));
    const strongVaseBoxes = dets.filter(
      (d) => d.category === "others" && d.rawLabel === "vase" && d.score >= 0.45
    );

    // 1. Add accessory Bags predictions ONLY when not outscored by Upper_wear or overlapping a MediaPipe Bottle/Vase
    for (const bag of accDets.filter((d) => d.category === "bags" && d.score >= 0.50)) {
      const overlapsStrongerUpper = primaryUpper.some((p) => {
        const { iou, containment } = boxOverlapMetrics(bag.bbox, p.bbox);
        return (iou >= 0.45 || containment >= 0.65) && p.score > bag.score;
      });
      const overlapsMpBottle = mpBottlesPre.some((b) => {
        const { iou, containment } = boxOverlapMetrics(bag.bbox, b.bbox);
        return iou >= 0.45 || containment >= 0.65;
      });
      const overlapsVase = strongVaseBoxes.some((v) => {
        const { iou, containment } = boxOverlapMetrics(bag.bbox, v.bbox);
        return iou >= 0.35 || containment >= 0.55;
      });
      if (!overlapsStrongerUpper && !overlapsMpBottle && !overlapsVase) {
        dets.push(bag);
      }
    }

    // 2. Add Wallets & Eyeglasses detections with conflict guards
    const mpConfirmedBottles = dets.filter(
      (d) => d.category === "bottle" && d.source?.startsWith("MediaPipe")
    );
    const strongPersonBoxes = dets.filter(
      (d) => d.category === "others" && d.rawLabel === "person" && d.score >= 0.75
    );
    const primaryBagOrUpper = dets.filter(
      (d) => (d.category === "bags" || d.category === "upper_wear") && d.score >= 0.65
    );

    for (const acc of accDets) {
      const isWallet = acc.category === "wallets" && acc.score >= 0.55;
      const isEyeglasses = acc.category === "eyeglasses" && acc.score >= 0.42;
      if (!isWallet && !isEyeglasses) continue;

      if (isWallet) {
        const onMpBottle = mpConfirmedBottles.some(
          (b) => boxOverlapMetrics(acc.bbox, b.bbox).iou >= 0.30
        );
        const onPerson = strongPersonBoxes.some(
          (p) => boxOverlapMetrics(acc.bbox, p.bbox).containment >= 0.50
        );
        if (onMpBottle || onPerson) continue;
      }

      if (isEyeglasses) {
        const onVase = strongVaseBoxes.some(
          (v) => boxOverlapMetrics(acc.bbox, v.bbox).iou >= 0.25 || boxOverlapMetrics(acc.bbox, v.bbox).containment >= 0.45
        );
        if (onVase) continue;
      }

      const overlapsBagOrUpper = primaryBagOrUpper.some((p) => {
        const { iou, containment } = boxOverlapMetrics(acc.bbox, p.bbox);
        return (iou >= 0.45 || containment >= 0.70) && acc.score < p.score;
      });
      if (!overlapsBagOrUpper) {
        dets.push(acc);
      }
    }
  }

  // 3. Deduplicate same-category detections (includes overlapping Others like suitcase vs refrigerator)
  dets = deduplicateByCategory(dets);

  // 4. Suppress false-positive Bottle detections overlapping confident non-bottle objects
  const BAG_OR_OBJECT_CONFLICT = new Set([
    "suitcase", "refrigerator", "vase", "person", "chair", "couch", "bed", "laptop", "tv",
  ]);
  const mpBottles = dets.filter((d) => d.category === "bottle" && d.source?.startsWith("MediaPipe"));

  dets = dets.filter((d) => {
    if (d.category !== "bottle") return true;
    const corroboratedByMp = mpBottles.some((mb) => boxOverlapMetrics(d.bbox, mb.bbox).iou >= 0.30);
    if (corroboratedByMp) return true;

    for (const other of dets) {
      if (other === d || other.category === "bottle") continue;
      const { iou, containment } = boxOverlapMetrics(d.bbox, other.bbox);
      // For Bags vs Bottle, require high IoU (>= 0.45) so a small bottle on a backpack isn't suppressed
      if (other.category === "bags" && other.score >= 0.50 && iou >= 0.45) {
        return false;
      }
      const bottleArea = d.bbox[2] * d.bbox[3];
      const otherArea = other.bbox[2] * other.bbox[3];
      const boxAreaSimilarity = Math.min(bottleArea, otherArea) / Math.max(bottleArea, otherArea);
      // The specialized bottle model's metal class can resolve a same-box
      // MediaPipe vase conflict; keep the bottle and remove the vase below.
      const protectedMetalBottle =
        d.rawClassIndex === 1 &&
        d.score >= 0.80 &&
        other.category === "others" &&
        other.rawLabel === "vase" &&
        iou >= 0.55 &&
        containment >= 0.75 &&
        boxAreaSimilarity >= 0.65;
      const isStrongObj =
        other.category === "others" &&
        BAG_OR_OBJECT_CONFLICT.has(other.rawLabel) &&
        other.score >= 0.40 &&
        !protectedMetalBottle;
      // Treat Bottle + Upper_wear as one garment false positive only when the
      // two models describe essentially the same-sized object. Containment
      // alone would also erase a real bottle held in front of clothing.
      const isStrongUpper =
        other.category === "upper_wear" &&
        other.score >= 0.50 &&
        iou >= 0.55 &&
        containment >= 0.75 &&
        boxAreaSimilarity >= 0.65;
      const isWalletConflict = other.category === "wallets" && other.score >= 0.55;
      const isEyeglassesConflict = other.category === "eyeglasses" && other.score >= 0.75;

      if (DETECTION_TRACE) {
        console.info("Bottle conflict candidate", JSON.stringify({
          bottle: d,
          other,
          iou,
          containment,
          isStrongObj,
          isStrongUpper,
          isWalletConflict,
          isEyeglassesConflict,
          boxAreaSimilarity,
          protectedMetalBottle,
          wouldSuppress: (isStrongObj || isWalletConflict || isEyeglassesConflict) && (iou >= 0.30 || containment >= 0.50) || isStrongUpper,
        }));
      }

      if (((isStrongObj || isWalletConflict || isEyeglassesConflict) && (iou >= 0.30 || containment >= 0.50)) || isStrongUpper) {
        return false;
      }
    }
    return true;
  });

  // 5. Suppress Upper_wear FPs overlapping a higher-scoring Bags or Eyeglasses on the exact same object
  const strongBagsOrGlasses = dets.filter(
    (d) => (d.category === "bags" || d.category === "eyeglasses") && d.score >= 0.75
  );
  dets = dets.filter((d) => {
    if (d.category !== "upper_wear") return true;
    for (const s of strongBagsOrGlasses) {
      const { iou, containment } = boxOverlapMetrics(d.bbox, s.bbox);
      if ((iou >= 0.45 || containment >= 0.65) && d.score < s.score) {
        return false;
      }
    }
    return true;
  });

  // 6. Suppress irrelevant MediaPipe Others FPs when supported objects explain them
  const supportedWearOrBag = dets.filter(
    (d) =>
      (d.category === "upper_wear" || d.category === "eyeglasses" || d.category === "bags") &&
      d.score >= 0.42
  );
  const strongBags = dets.filter((d) => d.category === "bags" && d.score >= 0.40);
  const strongBottles = dets.filter((d) => d.category === "bottle" && d.score >= 0.65);
  const strongMetalBottles = dets.filter(
    (d) => d.category === "bottle" && d.rawClassIndex === 1 && d.score >= 0.80
  );
  const strongWallets = dets.filter((d) => d.category === "wallets" && d.score >= 0.60);

  dets = dets.filter((d) => {
    if (d.category === "others" && d.rawLabel === "person") {
      if (supportedWearOrBag.some((s) => {
        const { iou, containment } = boxOverlapMetrics(s.bbox, d.bbox);
        return containment >= 0.45 || iou >= 0.25;
      })) return false;
    }
    if (d.category === "others" && d.rawLabel === "vase") {
      if (strongMetalBottles.some((b) => {
        const { iou, containment } = boxOverlapMetrics(d.bbox, b.bbox);
        const areaSimilarity = Math.min(d.bbox[2] * d.bbox[3], b.bbox[2] * b.bbox[3]) /
          Math.max(d.bbox[2] * d.bbox[3], b.bbox[2] * b.bbox[3]);
        return iou >= 0.55 && containment >= 0.75 && areaSimilarity >= 0.65;
      })) return false;
      if (strongBags.some((b) => {
        const { iou, containment } = boxOverlapMetrics(d.bbox, b.bbox);
        return iou >= 0.30 || containment >= 0.50;
      })) return false;
    }
    if (d.category === "others" && d.rawLabel === "cup") {
      if (strongBottles.some((b) => {
        const { iou, containment } = boxOverlapMetrics(d.bbox, b.bbox);
        return iou >= 0.35 || containment >= 0.55;
      })) return false;
    }
    if (d.category === "others" && (d.rawLabel === "laptop" || d.rawLabel === "book")) {
      if (strongWallets.some((w) => {
        const { iou, containment } = boxOverlapMetrics(d.bbox, w.bbox);
        return iou >= 0.35 || containment >= 0.55;
      })) return false;
    }
    return true;
  });

  return dets.sort((a, b) => b.score - a.score);
}

async function runDetection() {
  if (!state.currentImage) {
    showAlert("Please upload an image first.", false);
    return;
  }
  if (state.loadedDetectors.length === 0) {
    showAlert("No AI models are loaded. Cannot run detection.", true);
    return;
  }

  clearAlert();
  saveFeedback.textContent = "";
  state.isDetecting = true;
  detectBtn.textContent = "Scanning…";
  detectProgressWrap?.classList.remove("hidden");
  updateDetectButtonState();

  // Let the browser paint the busy state before CPU-bound preprocessing starts.
  await new Promise((resolve) => requestAnimationFrame(resolve));

  const t0 = performance.now();
  try {
    const perDetector = [];
    for (const det of state.loadedDetectors) {
      const predictions = await det.detect(state.currentImage);
      perDetector.push(predictions);
      if (DETECTION_TRACE) {
        console.info("Raw detector predictions", JSON.stringify({ detector: det.constructor.name, predictions }));
      }
    }
    const combined = await postprocessDetections(perDetector.flat(), state.currentImage);
    if (DETECTION_TRACE) console.info("Postprocessed predictions", JSON.stringify(combined));
    const elapsed = performance.now() - t0;

    state.lastDetections = combined;
    state.lastElapsedMs = elapsed;

    const filtered = filterByThreshold(combined);
    renderCanvasDetections(state.currentImage, filtered);
    renderResultsPanel(filtered, elapsed);
    populateReviewForm(filtered);
  } catch (err) {
    console.error("Detection error:", err);
    showAlert(`Detection failed: ${err?.message || "Unknown error"}`, true);
  } finally {
    state.isDetecting = false;
    detectBtn.textContent = "✨ Run Detection";
    detectProgressWrap?.classList.add("hidden");
    updateDetectButtonState();
  }
}

function populateReviewForm(filtered) {
  reviewForm.classList.remove("hidden");
  saveFeedback.textContent = "";

  const thumb = document.getElementById("reviewThumbPreview");
  if (thumb && state.currentImage) {
    thumb.src = makeThumbnailDataUrl(state.currentImage, 220);
  }

  const supportedTop = filtered.find((d) => d.category !== "others");
  const chosen = supportedTop || filtered[0] || null;
  const suggestionBadge = document.getElementById("detectedSuggestionBadge");

  if (chosen) {
    reviewCategory.value = FINAL_CATEGORIES.includes(chosen.category) ? chosen.category : "others";
    const displayCat = CATEGORY_LABELS[reviewCategory.value] || reviewCategory.value;
    const labelHint = chosen.rawLabel && chosen.category === "others" ? chosen.rawLabel : displayCat;
    reviewTitle.value = `${labelHint.charAt(0).toUpperCase() + labelHint.slice(1)} item`;
    if (suggestionBadge) {
      suggestionBadge.textContent = `Suggested: ${displayCat} (${Math.round(chosen.score * 100)}%)`;
    }
  } else {
    reviewCategory.value = "others";
    reviewTitle.value = "Other treasure item";
    if (suggestionBadge) suggestionBadge.textContent = "Suggested: Others";
  }

  checkDuplicateWarning();
}

function makeThumbnailDataUrl(img, maxDim = 480) {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.82);
}

function computeSimpleImageSignature(img) {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 8;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, 8, 8);
  const d = ctx.getImageData(0, 0, 8, 8).data;
  let sig = "";
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round((d[i] + d[i + 1] + d[i + 2]) / 3 / 32);
    sig += lum.toString(16);
  }
  return sig;
}

function checkDuplicateWarning() {
  if (!state.currentImage) return;
  const sig = computeSimpleImageSignature(state.currentImage);
  const cat = reviewCategory.value;
  const titleLower = reviewTitle.value.trim().toLowerCase();

  const exactImgMatch = state.savedItems.find((it) => it.imageSignature === sig);
  const similarTitleMatch =
    titleLower.length >= 4
      ? state.savedItems.find(
          (it) => it.category === cat && it.title.toLowerCase().includes(titleLower)
        )
      : null;

  if (exactImgMatch) {
    duplicateWarningBanner.classList.remove("hidden");
    duplicateWarningText.textContent = `Possible duplicate: an identical image is already saved as "${exactImgMatch.title}" (${CATEGORY_LABELS[exactImgMatch.category] || exactImgMatch.category}).`;
  } else if (similarTitleMatch) {
    duplicateWarningBanner.classList.remove("hidden");
    duplicateWarningText.textContent = `Similar item exists in "${CATEGORY_LABELS[cat] || cat}": "${similarTitleMatch.title}".`;
  } else {
    duplicateWarningBanner.classList.add("hidden");
  }
}

async function handleSaveItem(e) {
  e.preventDefault();
  if (!state.currentImage) return;

  const filtered = filterByThreshold(state.lastDetections);
  const top = filtered[0] || null;

  const record = {
    id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: reviewTitle.value.trim() || "Untitled treasure",
    description: reviewDescription.value.trim(),
    category: reviewCategory.value,
    status: reviewStatus.value,
    confidence: top ? Number(top.score.toFixed(4)) : null,
    imageDataUrl: makeThumbnailDataUrl(state.currentImage),
    imageSignature: computeSimpleImageSignature(state.currentImage),
    createdAt: new Date().toISOString(),
  };

  try {
    await saveItem(record);
    await refreshSavedItemsFromDB();
    saveFeedback.textContent = `Saved to "${CATEGORY_LABELS[record.category] || record.category}" (${record.status}).`;
    reviewDescription.value = "";
  } catch (err) {
    console.error("IndexedDB save failed:", err);
    showAlert(`Could not save item to browser storage: ${err.message}`, true);
  }
}

async function refreshSavedItemsFromDB() {
  try {
    const raw = await getAllItems();
    state.savedItems = raw.map((it) => {
      if (it.category === "backpack" || it.category === "handbag") return { ...it, category: "bags" };
      if (it.category === "unclassified") return { ...it, category: "others" };
      return it;
    });
    document.getElementById("navSavedCount").textContent = String(state.savedItems.length);
    updateSavedTabCounts();
    renderSavedItems();
    renderDashboard();
  } catch (err) {
    console.error("IndexedDB load failed:", err);
    showAlert(`Browser storage error: ${err.message}`, true);
  }
}

function updateSavedTabCounts() {
  const allEl = document.getElementById("tab-count-all");
  if (allEl) allEl.textContent = String(state.savedItems.length);
  for (const cat of FINAL_CATEGORIES) {
    const el = document.getElementById(`tab-count-${cat}`);
    if (el) el.textContent = String(state.savedItems.filter((i) => i.category === cat).length);
  }
}

function renderSavedItems() {
  const query = document.getElementById("searchInput").value.trim().toLowerCase();
  const statusFilter = document.getElementById("filterStatus").value;
  const sortOrder = document.getElementById("sortOrder").value;
  const catFilter = state.savedCategoryFilter;

  const items = state.savedItems.filter((it) => {
    if (catFilter !== "all" && it.category !== catFilter) return false;
    if (statusFilter !== "all" && it.status !== statusFilter) return false;
    if (query) {
      const hay = `${it.title} ${it.description} ${it.category}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  items.sort((a, b) =>
    sortOrder === "oldest"
      ? a.createdAt.localeCompare(b.createdAt)
      : b.createdAt.localeCompare(a.createdAt)
  );

  const emptyEl = document.getElementById("savedEmptyState");
  const gridEl = document.getElementById("savedItemsGrid");
  gridEl.innerHTML = "";

  if (items.length === 0) {
    emptyEl.classList.remove("hidden");
    emptyEl.textContent =
      state.savedItems.length === 0
        ? "No treasures in the vault yet. Visit the Discovery Chamber to scan and save an item."
        : "No saved treasures match your current search or filter.";
    gridEl.classList.add("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  gridEl.classList.remove("hidden");

  for (const it of items) {
    const card = document.createElement("article");
    card.className = "item-card";
    const color = CATEGORY_COLORS[it.category] || "#f5d08a";
    const displayCat = CATEGORY_LABELS[it.category] || it.category;
    const confStr = it.confidence !== null ? `${Math.round(it.confidence * 100)}% conf` : "Manual";
    const dateStr = new Date(it.createdAt).toLocaleDateString();

    card.innerHTML = `
      <img class="item-thumb" src="${it.imageDataUrl}" alt="${escapeHtml(it.title)}" />
      <div class="item-card-body">
        <div class="item-card-title">${escapeHtml(it.title)}</div>
        <div class="item-badges">
          <span class="mini-badge" style="border-color:${color};color:${color}">${escapeHtml(displayCat)}</span>
          <span class="mini-badge ${it.status}">${escapeHtml(it.status.toUpperCase())}</span>
        </div>
        <div class="item-card-meta">${dateStr} · ${confStr}</div>
        <div class="item-card-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-view">Details / Edit</button>
          <button type="button" class="btn btn-danger btn-sm btn-del">Delete</button>
        </div>
      </div>
    `;
    card.querySelector(".btn-view").addEventListener("click", () => openModal(it.id));
    card.querySelector(".btn-del").addEventListener("click", () => removeSavedItem(it.id));
    gridEl.appendChild(card);
  }
}

function renderDashboard() {
  const items = state.savedItems;
  document.getElementById("dashTotalCount").textContent = String(items.length);
  document.getElementById("dashLostCount").textContent = String(
    items.filter((i) => i.status === "lost").length
  );
  document.getElementById("dashFoundCount").textContent = String(
    items.filter((i) => i.status === "found").length
  );

  for (const cat of FINAL_CATEGORIES) {
    const el = document.getElementById(`dash-cat-${cat}`);
    if (el) el.textContent = String(items.filter((i) => i.category === cat).length);
  }

  const recentEmpty = document.getElementById("dashRecentEmpty");
  const recentList = document.getElementById("dashRecentList");
  recentList.innerHTML = "";

  if (items.length === 0) {
    recentEmpty.classList.remove("hidden");
    recentList.classList.add("hidden");
    return;
  }

  recentEmpty.classList.add("hidden");
  recentList.classList.remove("hidden");

  const recent = [...items]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  for (const it of recent) {
    const li = document.createElement("li");
    li.className = "detection-item";
    li.style.cursor = "pointer";
    const color = CATEGORY_COLORS[it.category] || "#f5d08a";
    const displayCat = CATEGORY_LABELS[it.category] || it.category;
    li.innerHTML = `
      <div class="detection-left">
        <span class="color-swatch" style="background:${color}"></span>
        <div>
          <strong>${escapeHtml(it.title)}</strong>
          <div class="detection-source">${escapeHtml(displayCat)} · ${escapeHtml(it.status.toUpperCase())} · ${new Date(it.createdAt).toLocaleString()}</div>
        </div>
      </div>
      <span class="btn btn-secondary btn-sm">View</span>
    `;
    li.addEventListener("click", () => openModal(it.id));
    recentList.appendChild(li);
  }
}

function openModal(id) {
  const it = state.savedItems.find((x) => x.id === id);
  if (!it) return;

  document.getElementById("modalItemId").value = it.id;
  document.getElementById("modalImage").src = it.imageDataUrl;
  const confText = it.confidence !== null ? `${(it.confidence * 100).toFixed(1)}%` : "Manual / N/A";
  document.getElementById("modalMeta").textContent = `Added: ${new Date(it.createdAt).toLocaleString()} · Confidence: ${confText}`;
  document.getElementById("modalCategory").value = FINAL_CATEGORIES.includes(it.category) ? it.category : "others";
  document.getElementById("modalStatus").value = it.status;
  document.getElementById("modalTitleInput").value = it.title;
  document.getElementById("modalDescInput").value = it.description || "";
  document.getElementById("itemModal").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("itemModal").classList.add("hidden");
}

async function handleModalSave(e) {
  e.preventDefault();
  const id = document.getElementById("modalItemId").value;
  const existing = state.savedItems.find((x) => x.id === id);
  if (!existing) return;

  const updated = {
    ...existing,
    category: document.getElementById("modalCategory").value,
    status: document.getElementById("modalStatus").value,
    title: document.getElementById("modalTitleInput").value.trim() || existing.title,
    description: document.getElementById("modalDescInput").value.trim(),
    updatedAt: new Date().toISOString(),
  };

  try {
    await saveItem(updated);
    await refreshSavedItemsFromDB();
    closeModal();
  } catch (err) {
    showAlert(`Failed to update item: ${err.message}`, true);
  }
}

async function handleModalDelete() {
  const id = document.getElementById("modalItemId").value;
  await removeSavedItem(id);
  closeModal();
}

async function removeSavedItem(id) {
  try {
    await deleteItemById(id);
    await refreshSavedItemsFromDB();
  } catch (err) {
    showAlert(`Failed to delete item: ${err.message}`, true);
  }
}

function exportSavedJson() {
  const payload = JSON.stringify(state.savedItems, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `enchanted-treasure-vault-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

init();
