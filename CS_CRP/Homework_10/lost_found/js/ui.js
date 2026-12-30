/**
 * Enchanted Treasure Vault — UI, Category SVG Illustrations & Canvas Helpers
 */

import { CATEGORY_COLORS, CATEGORY_LABELS, FINAL_CATEGORIES } from "./config.js";

const CATEGORY_SVGS = {
  bottle: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 3h6v3l2 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-3V3z"/><path d="M9 6h6"/></svg>`,
  bags: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>`,
  upper_wear: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 4l3-1 3 2 3-2 3 1 3 5-3 2v9H6v-9L3 9l3-5z"/></svg>`,
  wallets: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 11h5v3h-5a1.5 1.5 0 0 1 0-3z"/></svg>`,
  eyeglasses: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="13" r="4"/><circle cx="17" cy="13" r="4"/><path d="M11 13h2M3 12l2-5M21 12l-2-5"/></svg>`,
  others: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9z"/><path d="M4 10l2-5h12l2 5"/><path d="M10 14h4"/></svg>`,
};

export function injectCategoryIcons() {
  document.querySelectorAll(".cat-svg[data-icon]").forEach((el) => {
    const key = el.dataset.icon;
    if (CATEGORY_SVGS[key]) {
      el.innerHTML = CATEGORY_SVGS[key];
      el.style.color = CATEGORY_COLORS[key] || "#f5d08a";
    }
  });
}

export function setModelStatus(state, message) {
  const dot = document.getElementById("modelStatusDot");
  const text = document.getElementById("modelStatusText");
  dot.className = `status-dot ${state}`;
  text.textContent = message;
}

export function showAlert(message, isError = false) {
  const banner = document.getElementById("alertBanner");
  const icon = document.getElementById("alertIcon");
  const msg = document.getElementById("alertMessage");
  banner.classList.remove("hidden", "error");
  if (isError) {
    banner.classList.add("error");
    icon.textContent = "❌";
  } else {
    icon.textContent = "⚠️";
  }
  msg.textContent = message;
}

export function clearAlert() {
  const banner = document.getElementById("alertBanner");
  banner.classList.add("hidden");
  banner.classList.remove("error");
}

export function renderCanvasDetections(imageElement, detections) {
  const canvas = document.getElementById("detectionCanvas");
  const ctx = canvas.getContext("2d");
  const sourceWidth = imageElement.naturalWidth;
  const sourceHeight = imageElement.naturalHeight;
  const displayScale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.round(sourceWidth * displayScale));
  canvas.height = Math.max(1, Math.round(sourceHeight * displayScale));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(imageElement, 0, 0, canvas.width, canvas.height);

  if (!detections || detections.length === 0) return;

  const lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 220));
  const fontSize = Math.max(14, Math.round(Math.min(canvas.width, canvas.height) / 36));
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;

  for (const det of detections) {
    const [sourceX, sourceY, sourceBoxWidth, sourceBoxHeight] = det.bbox;
    const x = sourceX * displayScale;
    const y = sourceY * displayScale;
    const w = sourceBoxWidth * displayScale;
    const h = sourceBoxHeight * displayScale;
    const color = CATEGORY_COLORS[det.category] || "#f5d08a";
    const displayCat = CATEGORY_LABELS[det.category] || det.category;
    const labelText =
      det.category === "others" && det.rawLabel
        ? `${displayCat} (${det.rawLabel})`
        : displayCat;
    const label = `${labelText} ${Math.round(det.score * 100)}%`;

    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x, y, w, h);

    const textWidth = ctx.measureText(label).width;
    const padX = 6;
    const padY = 4;
    const boxH = fontSize + padY * 2;
    const labelY = y - boxH >= 0 ? y - boxH : y;

    ctx.fillStyle = color;
    ctx.fillRect(x, labelY, textWidth + padX * 2, boxH);

    ctx.fillStyle = "#1b0b2e";
    ctx.fillText(label, x + padX, labelY + fontSize + padY / 2 - 2);
  }
}

export function renderResultsPanel(detections, elapsedMs = null) {
  const counts = Object.fromEntries(FINAL_CATEGORIES.map((c) => [c, 0]));
  for (const det of detections) {
    if (det.category in counts) {
      counts[det.category] += 1;
    }
  }
  if (detections.length === 0 && elapsedMs !== null) {
    counts.others = 1;
  }

  for (const cat of FINAL_CATEGORIES) {
    const el = document.getElementById(`count-${cat}`);
    if (el) el.textContent = String(counts[cat]);
  }

  const timeEl = document.getElementById("inferenceTime");
  timeEl.textContent = elapsedMs !== null ? `${elapsedMs.toFixed(0)} ms` : "—";

  const emptyEl = document.getElementById("resultsEmpty");
  const listEl = document.getElementById("detectionsList");
  listEl.innerHTML = "";

  if (detections.length === 0) {
    emptyEl.classList.remove("hidden");
    emptyEl.textContent =
      "No supported item confidently detected — assigned to Others. You can select a specific category below before saving.";
    listEl.classList.add("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  listEl.classList.remove("hidden");

  for (const det of detections) {
    const li = document.createElement("li");
    li.className = "detection-item";
    const color = CATEGORY_COLORS[det.category] || "#f5d08a";
    const displayCat = CATEGORY_LABELS[det.category] || det.category;
    const pct = `${(det.score * 100).toFixed(1)}%`;

    li.innerHTML = `
      <div class="detection-left">
        <span class="color-swatch" style="background:${color}"></span>
        <div>
          <strong>${displayCat}</strong>
          <div class="detection-source">${det.source || "browser-model"}</div>
        </div>
      </div>
      <span class="detection-score">${pct}</span>
    `;
    listEl.appendChild(li);
  }
}

export function resetResultsPanel() {
  for (const cat of FINAL_CATEGORIES) {
    const el = document.getElementById(`count-${cat}`);
    if (el) el.textContent = "0";
  }
  document.getElementById("inferenceTime").textContent = "—";
  const emptyEl = document.getElementById("resultsEmpty");
  emptyEl.classList.remove("hidden");
  emptyEl.innerHTML =
    "Upload an image and click <strong>Run Detection</strong> to inspect lost or found items.";
  const listEl = document.getElementById("detectionsList");
  listEl.innerHTML = "";
  listEl.classList.add("hidden");
}

export function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
