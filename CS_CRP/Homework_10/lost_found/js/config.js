/**
 * Lost & Found Vision — Configuration & Category Mappings
 * Final 6 Categories: bottle, bags, upper_wear, wallets, eyeglasses, others
 */

export const FINAL_CATEGORIES = [
  "bottle",
  "bags",
  "upper_wear",
  "wallets",
  "eyeglasses",
  "others",
];

export const CATEGORY_LABELS = {
  bottle: "Bottle",
  bags: "Bags",
  upper_wear: "Upper_wear",
  wallets: "Wallets",
  eyeglasses: "Eyeglasses",
  others: "Others",
};

export const CATEGORY_COLORS = {
  bottle: "#06b6d4",
  bags: "#8b5cf6",
  upper_wear: "#f59e0b",
  wallets: "#10b981",
  eyeglasses: "#3b82f6",
  others: "#14b8a6",
};

export const ACCEPTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/bmp",
]);

export const MAX_IMAGE_FILE_MB = 25;

/**
 * Bottle ONNX class map (YOLO26n trained on Waste Beverage Bottles v4):
 * 0: glass-bottle, 1: metal-bottle, 2: plastic-bottle -> "bottle"
 */
export const BOTTLE_CLASS_MAP = {
  0: "bottle",
  1: "bottle",
  2: "bottle",
};

/**
 * Upper-wear ONNX class map (YOLO26n-seg DeepFashion2):
 * 0: short_sleeve_top, 1: long_sleeve_top, 2: short_sleeve_outwear,
 * 3: long_sleeve_outwear, 4: vest -> "upper_wear"
 * Excludes: 5 (sling), 6 (shorts), 7 (trousers), 8 (skirt), 9-12 (dresses).
 */
export const UPPER_WEAR_CLASS_MAP = {
  0: "upper_wear",
  1: "upper_wear",
  2: "upper_wear",
  3: "upper_wear",
  4: "upper_wear",
};

/**
 * Accessories ONNX class map (YOLO26n INT8):
 * 0: wallets, 1: eyeglasses, 2: bags
 */
export const ACCESSORIES_CLASS_MAP = {
  0: "wallets",
  1: "eyeglasses",
  2: "bags",
};
