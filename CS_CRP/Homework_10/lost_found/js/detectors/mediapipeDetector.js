/**
 * Client-Side Bags, Bottle & General Object (Others) Detector
 * Uses MediaPipe Tasks ObjectDetector with EfficientDet-Lite0 (COCO 80 classes).
 * - "backpack" & "handbag" -> "bags"
 * - "bottle" (>= 0.40) -> "bottle"
 * - Other COCO classes at >= 0.40 confidence -> "others" with raw COCO label hint
 */

import { FilesetResolver, ObjectDetector } from "../../vendor/mediapipe/vision_bundle.mjs";

const SUPPORTED_BAG_CLASSES = new Set(["backpack", "handbag"]);
const INTERNAL_CONF_THRESHOLD = 0.15;
const BOTTLE_MIN_CONFIDENCE = 0.40;
const OTHERS_MIN_CONFIDENCE = 0.40;

export class MediaPipeBagDetector {
  constructor({ modelPath = "./models/efficientdet_lite0.tflite" } = {}) {
    this.modelPath = modelPath;
    this.detector = null;
  }

  async load() {
    const vision = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
    this.detector = await ObjectDetector.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: this.modelPath,
      },
      scoreThreshold: INTERNAL_CONF_THRESHOLD,
      maxResults: 20,
      runningMode: "IMAGE",
    });
  }

  async detect(img) {
    if (!this.detector) {
      throw new Error("MediaPipe ObjectDetector is not loaded.");
    }

    const result = this.detector.detect(img);
    const detections = [];

    for (const det of result.detections || []) {
      const topCat = det.categories?.[0];
      if (!topCat) continue;

      const label = (topCat.categoryName || "").toLowerCase().trim();
      const box = det.boundingBox;
      if (!box || box.width <= 1 || box.height <= 1) continue;

      if (SUPPORTED_BAG_CLASSES.has(label)) {
        detections.push({
          category: "bags",
          rawLabel: label,
          score: topCat.score,
          bbox: [box.originX, box.originY, box.width, box.height],
          source: `MediaPipe EfficientDet-Lite0 (${label})`,
        });
      } else if (label === "bottle" && topCat.score >= BOTTLE_MIN_CONFIDENCE) {
        detections.push({
          category: "bottle",
          rawLabel: "bottle",
          score: topCat.score,
          bbox: [box.originX, box.originY, box.width, box.height],
          source: "MediaPipe EfficientDet-Lite0 (bottle)",
        });
      } else if (label !== "bottle" && topCat.score >= OTHERS_MIN_CONFIDENCE) {
        detections.push({
          category: "others",
          rawLabel: label,
          score: topCat.score,
          bbox: [box.originX, box.originY, box.width, box.height],
          source: `MediaPipe EfficientDet-Lite0 (Others: ${label})`,
        });
      }
    }

    return detections;
  }
}
