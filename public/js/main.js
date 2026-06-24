// Global App Configuration & State Management
window.storeConfig = null;
window.csrfToken = null;
window.currentUserSession = null;
window.appInitPromise = null;

// API Fetch Helper that handles CSRF tokens, JSON content-type, and transparent token retries
async function apiFetch(url, options = {}) {
  if (!window.csrfToken && url !== '/api/config') {
    await fetchConfig();
  }

  options.headers = options.headers || {};
  
  if (options.method && options.method.toUpperCase() !== 'GET') {
    if (window.csrfToken) {
      options.headers['x-csrf-token'] = window.csrfToken;
    }
  }

  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  let response = await fetch(url, options);
  
  // If 403 CSRF error, attempt to fetch a fresh token and retry the request once without reloading
  if (response.status === 403 && !options._retry) {
    const errData = await response.clone().json().catch(() => ({}));
    if (errData.error && (errData.error.includes('CSRF') || errData.error.includes('expired') || errData.error.includes('reload'))) {
      console.warn('CSRF token expired or invalid. Refreshing token and retrying...');
      await fetchConfig();
      if (window.csrfToken) {
        options.headers['x-csrf-token'] = window.csrfToken;
      }
      options._retry = true;
      response = await fetch(url, options);
    }
  }

  return response;
}

// Fetch Config from Backend (Caching non-sensitive store metadata in sessionStorage)
async function fetchConfig() {
  try {
    // 1. Immediately apply cached non-sensitive configuration to prevent flickering/layout shift
    const cachedConfig = sessionStorage.getItem('richtwist_store_config');
    if (cachedConfig) {
      const data = JSON.parse(cachedConfig);
      window.storeConfig = data;
      applyBranding(data);
    }

    const res = await fetch('/api/config');
    const data = await res.json();
    
    // Store only non-sensitive branding info in sessionStorage
    const nonSensitiveConfig = {
      storeName: data.storeName,
      logoUrl: data.logoUrl
    };
    sessionStorage.setItem('richtwist_store_config', JSON.stringify(nonSensitiveConfig));
    
    // Config and CSRF token are stored in memory
    window.storeConfig = data;
    window.csrfToken = data.csrfToken;
    applyBranding(data);
  } catch (error) {
    console.error('Error fetching configuration:', error);
  }
}

// Apply Richtwist Branding & Dynamic Logo
function applyBranding(config) {
  if (!config) return;

  document.querySelectorAll('.brand-name').forEach(el => {
    el.textContent = config.storeName;
  });

  document.querySelectorAll('.logo-img').forEach(el => {
    if (config.logoUrl) {
      el.src = config.logoUrl;
      el.alt = config.storeName;
      el.style.display = 'block';
    } else {
      el.style.display = 'none';
    }
  });

  if (config.logoUrl) {
    let favicon = document.getElementById('favicon');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.id = 'favicon';
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }
    favicon.href = config.logoUrl;
  }

  const suffix = ` | ${config.storeName}`;
  if (document.title && !document.title.endsWith(suffix)) {
    document.title = document.title + suffix;
  }
}

// TOAST NOTIFICATIONS
function showToast(message, type = 'success') {
  console.log(`[TOAST LOG] Message: ${message}, Type: ${type}`);
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  
  let icon = '\u2713'; // checkmark
  if (type === 'error') icon = '\u2717'; // cross
  if (type === 'info') icon = '\u2139'; // info icon

  toast.innerHTML = `<span>${icon}</span> <div>${message}</div>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideIn 0.3s ease reverse forwards';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// LOCAL STORAGE CART UTILITIES WITH SAFE FALLBACKS
const CART_KEY = 'richtwist_cart';
let inMemoryCart = [];

function getCart() {
  try {
    const cartJson = localStorage.getItem(CART_KEY);
    return cartJson ? JSON.parse(cartJson) : [];
  } catch (e) {
    console.warn('LocalStorage unavailable. Using session memory cart.', e);
    return inMemoryCart;
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch (e) {
    console.warn('LocalStorage saving failed. Saving in session memory.', e);
    inMemoryCart = cart;
  }
  updateNavbarCartCount();
  window.dispatchEvent(new Event('cartUpdated'));
}

function addToCart(product, quantity = 1) {
  console.log('addToCart invoked with product:', product, 'quantity:', quantity);
  const cart = getCart();
  const existing = cart.find(item => item.productId === product.id);

  if (existing) {
    existing.quantity += quantity;
    if (existing.quantity > product.stock) {
      existing.quantity = product.stock;
      showToast(`Only ${product.stock} items available in stock`, 'error');
      return false;
    }
  } else {
    if (product.stock < quantity) {
      showToast(`Only ${product.stock} items available in stock`, 'error');
      return false;
    }
    cart.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      imagePath: product.image_path,
      category: product.category,
      stock: product.stock,
      quantity: quantity
    });
  }

  saveCart(cart);
  showToast(`Added ${product.name} to cart \u2713`);
  console.log('Cart saved successfully. New cart contents:', getCart());
  return true;
}

function removeFromCart(productId) {
  let cart = getCart();
  const item = cart.find(i => i.productId === productId);
  cart = cart.filter(i => i.productId !== productId);
  saveCart(cart);
  if (item) {
    showToast(`Removed ${item.name} from cart`);
  }
}

function updateCartQty(productId, qty) {
  console.log('updateCartQty invoked with ID:', productId, 'new quantity:', qty);
  const cart = getCart();
  const item = cart.find(i => i.productId === productId);
  if (!item) return;

  item.quantity = qty;
  if (item.quantity <= 0) {
    removeFromCart(productId);
  } else if (item.quantity > item.stock) {
    item.quantity = item.stock;
    showToast(`Only ${item.stock} items available in stock`, 'error');
    saveCart(cart);
  } else {
    saveCart(cart);
  }
}

function getCartCount() {
  return getCart().reduce((sum, item) => sum + item.quantity, 0);
}

// Clear Cart
function clearCart() {
  try {
    localStorage.removeItem(CART_KEY);
  } catch (e) {
    inMemoryCart = [];
  }
  updateNavbarCartCount();
  window.dispatchEvent(new Event('cartUpdated'));
}

function updateNavbarCartCount() {
  const badge = document.querySelector('.navbar .badge');
  if (badge) {
    const count = getCartCount();
    badge.textContent = count;
    badge.style.display = count > 0 ? 'flex' : 'none';
  }
}

// Update Navbar Account link based on session data
function updateNavbarSessionUI(session) {
  const accountBtn = document.querySelector('.nav-btn-account');
  if (!accountBtn) return;

  if (session && session.loggedIn) {
    accountBtn.style.color = 'var(--primary)';
    
    // Detect if the current page is nested in /admin/
    const isAdminPath = window.location.pathname.includes('/admin/');
    const dashboardLink = isAdminPath ? 'dashboard.html' : 'admin/dashboard.html';
    const accountLink = isAdminPath ? '../account.html' : 'account.html';

    if (session.role === 'customer') {
      accountBtn.title = `Profile (${session.user.name})`;
      accountBtn.href = accountLink;
    } else if (session.role === 'admin') {
      accountBtn.title = 'Admin Dashboard';
      accountBtn.href = dashboardLink;
    }
  } else {
    accountBtn.style.color = '';
    const isAdminPath = window.location.pathname.includes('/admin/');
    accountBtn.title = 'My Account / Login';
    accountBtn.href = isAdminPath ? '../login.html' : 'login.html';
  }
}

// Function to manually refresh/bust the session cache (called on login/register/logout)
async function refreshSessionCache() {
  window.appInitPromise = (async () => {
    try {
      const res = await apiFetch('/api/auth/session');
      const session = await res.json();
      window.currentUserSession = session;
      updateNavbarSessionUI(session);
      return session;
    } catch (err) {
      console.error('Session check error:', err);
      window.currentUserSession = { loggedIn: false };
      updateNavbarSessionUI(window.currentUserSession);
      return window.currentUserSession;
    }
  })();
  return window.appInitPromise;
}

// INITIALIZE APP ON LOAD (Invoked exactly once on page load)
window.appInitPromise = (async () => {
  await fetchConfig();
  updateNavbarCartCount();

  try {
    const res = await apiFetch('/api/auth/session');
    const session = await res.json();
    window.currentUserSession = session;
    updateNavbarSessionUI(session);
    return session;
  } catch (err) {
    console.error('Session check error:', err);
    window.currentUserSession = { loggedIn: false };
    updateNavbarSessionUI(window.currentUserSession);
    return window.currentUserSession;
  }
})();

// Explicitly bind utility functions to window object
window.getCart = getCart;
window.saveCart = saveCart;
window.addToCart = addToCart;
window.updateCartQty = updateCartQty;
window.getCartCount = getCartCount;
window.clearCart = clearCart;
window.showToast = showToast;
window.apiFetch = apiFetch;
window.refreshSessionCache = refreshSessionCache;