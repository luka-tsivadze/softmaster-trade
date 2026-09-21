/* ============================================================
   CONFIG & CONSTANTS
   ============================================================ */
const CART_STORAGE_KEY = "scanned_basket_cart";
const EXPIRY_TIME_MS = 5 * 60 * 60 * 1000; // 5 hours

const PROXY_API_URL = "https://us-central1-softmastertrade-c9ca4.cloudfunctions.net/getItem";

const textConfig = {
  eyebrow: "Scanned Basket",
  title: "Your Checkout List",
  priceLabel: "Price",
  codeLabel: "Item code",
  emptyTitle: "Your basket is empty",
  emptyCopy: "Scan a product barcode QR code to add items to your checkout list.",
  fallbacks: {
    name: "Unknown Scanned Item",
    code: "N/A",
    price: "Price on request"
  }
};

/* ============================================================
   DOM REFERENCES
   ============================================================ */
const dom = {
  eyebrow: document.getElementById("catalogue-eyebrow"),
  title: document.getElementById("catalogue-title"),
  itemCountText: document.getElementById("item-count-text"),
  grid: document.getElementById("catalogue-grid"),
  emptyState: document.getElementById("empty-state"),
  emptyTitle: document.getElementById("empty-state-title"),
  emptyCopy: document.getElementById("empty-state-copy"),
  productTemplate: document.getElementById("product-card-template"),
  checkoutBar: document.getElementById("checkout-bar"),
  masterQrBtn: document.getElementById("master-qr-btn"),
  qrModal: document.getElementById("qr-modal"),
  qrContainer: document.getElementById("qrcode-container"),
  closeModalBtn: document.getElementById("close-modal-btn"),
  finishCheckoutBtn: document.getElementById("finish-checkout-btn"),
  totalAmount: document.getElementById("cart-total-amount")
};

const currencyFormatter = new Intl.NumberFormat("ka-GE", {
  style: "currency",
  currency: "GEL",
  minimumFractionDigits: 2
});

let qrcodeInstance = null;

/* ============================================================
   LOCALSTORAGE & EXPIRY MANAGEMENT
   ============================================================ */
function getStoredCartData() {
  const rawData = localStorage.getItem(CART_STORAGE_KEY);
  if (!rawData) return [];

  try {
    const parsed = JSON.parse(rawData);
    const now = Date.now();

    if (parsed.timestamp && (now - parsed.timestamp > EXPIRY_TIME_MS)) {
      localStorage.removeItem(CART_STORAGE_KEY);
      return [];
    }

    return Array.isArray(parsed.cart) ? parsed.cart : [];
  } catch (err) {
    console.error("Failed to parse cart storage data:", err);
    localStorage.removeItem(CART_STORAGE_KEY);
    return [];
  }
}

function saveCartData(cartArray) {
  const payload = {
    timestamp: Date.now(),
    cart: cartArray
  };
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(payload));
}

function clearCartData() {
  localStorage.removeItem(CART_STORAGE_KEY);
}

/* ============================================================
   URL BARCODE PROCESSING
   ============================================================ */
function processUrlScannedItem() {
  const urlParams = new URLSearchParams(window.location.search);
  const scannedCode = urlParams.get("item") || urlParams.get("barcode");

  if (!scannedCode) return;

  let cart = getStoredCartData();
  const existingIndex = cart.findIndex((i) => i.code === scannedCode);

  if (existingIndex > -1) {
    cart[existingIndex].count += 1;
  } else {
    cart.push({ code: scannedCode, count: 1 });
  }

  saveCartData(cart);

  const cleanUrl = window.location.origin + window.location.pathname;
  window.history.replaceState({}, document.title, cleanUrl);
}

/* ============================================================
   HELPERS
   ============================================================ */
function safeText(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function getItemPrice(apiItem) {
  if (!apiItem) return null;
  const rawPrice = apiItem.price ?? apiItem.promoPrice ?? apiItem.custom?.promoPrice;
  const numericPrice = Number(rawPrice);
  return Number.isFinite(numericPrice) ? numericPrice : null;
}

function formatPrice(value) {
  const numericPrice = Number(value);
  return Number.isFinite(numericPrice)
    ? currencyFormatter.format(numericPrice)
    : textConfig.fallbacks.price;
}

/* ============================================================
   API FETCHING (PROXY ROUTE)
   ============================================================ */
/**
 * Fetches item data for all cart items in a single batch call.
 * @param {Array<{code: string, count: number}>} cart
 * @returns {Promise<Object>} Object mapping barcodes to their respective Vusion item data.
 */
async function getItemData(cart) {
  if (!cart || cart.length === 0) return {};

  const codes = [...new Set(cart.map((item) => item.code).filter(Boolean))];
  if (codes.length === 0) return {};

  try {
    const response = await fetch(`${PROXY_API_URL}?code=${encodeURIComponent(codes.join(","))}`);

    if (!response.ok) {
      throw new Error(`Batch request failed with status: ${response.status}`);
    }

    const data = await response.json();

    // Normalize single-item response format into a key-value map { [code]: data }
    if (codes.length === 1) {
      return { [codes[0]]: data };
    }

    return data;
  } catch (error) {
    console.error("Failed to fetch cart item batch:", error);
    return {};
  }
}

/* ============================================================
   RENDERING
   ============================================================ */
function renderHeader() {
  dom.eyebrow.textContent = textConfig.eyebrow;
  dom.title.textContent = textConfig.title;
  dom.emptyTitle.textContent = textConfig.emptyTitle;
  dom.emptyCopy.textContent = textConfig.emptyCopy;
}

function renderEmptyState() {
  dom.grid.classList.add("hidden");
  dom.checkoutBar.classList.add("hidden");
  dom.emptyState.classList.remove("hidden");
}

async function renderCatalogue() {
  const cart = getStoredCartData();

  const totalQuantity = cart.reduce((sum, item) => sum + Number(item.count || 0), 0);
  dom.itemCountText.textContent = `${totalQuantity} ${totalQuantity === 1 ? "item" : "items"}`;

  if (cart.length === 0) {
    renderEmptyState();
    return;
  }

  // PASS CART TO getItemData SO IT FEELS THE BARCODES
  const itemMap = await getItemData(cart);

  dom.grid.replaceChildren();

  // Calculate Grand Total using fallback price resolution
  let totalSum = 0;
  let hasValidPrices = false;

  cart.forEach((cartItem) => {
    const apiItem = itemMap[cartItem.code];
    const resolvedPrice = getItemPrice(apiItem);
    const quantity = Number(cartItem.count || 1);

    if (resolvedPrice !== null) {
      totalSum += resolvedPrice * quantity;
      hasValidPrices = true;
    }
  });

  if (dom.totalAmount) {
    dom.totalAmount.textContent = hasValidPrices 
      ? currencyFormatter.format(totalSum) 
      : textConfig.fallbacks.price;
  }

  dom.emptyState.classList.add("hidden");
  dom.grid.classList.remove("hidden");
  dom.checkoutBar.classList.remove("hidden");

  const cards = document.createDocumentFragment();

  cart.forEach((cartItem) => {
    const apiItem = itemMap[cartItem.code];
    const fragment = dom.productTemplate.content.cloneNode(true);
    
    const itemUrl = apiItem?.qrcode || apiItem?.custom?.qrcode;
    const name = safeText(apiItem?.name, `${textConfig.fallbacks.name} (${cartItem.code})`);
    const resolvedPrice = getItemPrice(apiItem);
    const productCode = safeText(cartItem.code, textConfig.fallbacks.code);

    const nameEl = fragment.querySelector(".product-name");
    
    if (itemUrl) {
      const linkEl = document.createElement("a");
      linkEl.href = itemUrl;
      linkEl.target = "_blank";
      linkEl.rel = "noopener noreferrer";
      linkEl.className = "product-link";
      linkEl.textContent = name;
      nameEl.replaceChildren(linkEl);
    } else {
      nameEl.textContent = name;
    }

    fragment.querySelector(".product-price").textContent = formatPrice(resolvedPrice);
    fragment.querySelector(".product-code").textContent = productCode;
    fragment.querySelector(".code-label").textContent = textConfig.codeLabel;

    const quantityBadge = fragment.querySelector(".quantity-badge");
    if (Number(cartItem.count) > 1) {
      quantityBadge.textContent = `x${cartItem.count}`;
      quantityBadge.classList.remove("hidden");
    }

    cards.appendChild(fragment);
  });

  dom.grid.appendChild(cards);

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

/* ============================================================
   MASTER QR GENERATION & MODAL
   ============================================================ */
function generateMasterQrPayload() {
  const cart = getStoredCartData();
  let payload = "";

  cart.forEach((item) => {
    for (let i = 0; i < Number(item.count || 0); i++) {
      payload += `${item.code}\r`;
    }
  });

  return payload;
}

function showQrModal() {
  const payload = generateMasterQrPayload();
  if (!payload) return;

  dom.qrContainer.replaceChildren();

  qrcodeInstance = new QRCode(dom.qrContainer, {
    text: payload,
    width: 256,
    height: 256,
    colorDark: "#000000",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.M
  });

  dom.qrModal.classList.remove("hidden");
  dom.qrModal.setAttribute("aria-hidden", "false");
}

function hideQrModal() {
  dom.qrModal.classList.add("hidden");
  dom.qrModal.setAttribute("aria-hidden", "true");
}

/* ============================================================
   INIT & EVENT LISTENERS
   ============================================================ */
async function initCatalogue() {
  renderHeader();
  processUrlScannedItem();
  await renderCatalogue();

  dom.masterQrBtn.addEventListener("click", showQrModal);
  dom.closeModalBtn.addEventListener("click", hideQrModal);

  dom.finishCheckoutBtn.addEventListener("click", () => {
    clearCartData();
    hideQrModal();
    renderCatalogue();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await initCatalogue();
});