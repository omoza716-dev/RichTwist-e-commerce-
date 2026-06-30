// Cart Page Javascript
document.addEventListener('DOMContentLoaded', () => {
  renderCartPage();

  // Listen for storage updates
  window.addEventListener('cartUpdated', renderCartPage);
});

function renderCartPage() {
  const cartListEl = document.getElementById('cart-list');
  const cartSummaryEl = document.getElementById('cart-summary');
  
  if (!cartListEl) return;

  const cart = getCart();

  if (cart.length === 0) {
    cartListEl.innerHTML = `
      <div class="empty-cart-message" style="text-align: center; padding: 3rem; background: white; border-radius: 12px; border: 1px solid var(--gray-200);">
        <h2 style="margin-bottom: 1rem; color: var(--gray-500);">Your cart is empty</h2>
        <p style="margin-bottom: 1.5rem; color: var(--gray-500);">Add some beautiful products to get started!</p>
        <a href="index.html" class="btn btn-primary">Browse Products</a>
      </div>
    `;
    if (cartSummaryEl) {
      cartSummaryEl.style.display = 'none';
    }
    return;
  }

  // If there are items, show summary
  if (cartSummaryEl) {
    cartSummaryEl.style.display = 'block';
  }

  let html = '';
  let subtotal = 0;

  cart.forEach(item => {
    const itemTotal = item.price * item.quantity;
    subtotal += itemTotal;

    html += `
      <div class="cart-item-card" style="display: flex; align-items: center; justify-content: space-between; background: white; border: 1px solid var(--gray-200); border-radius: 12px; padding: 1rem; margin-bottom: 1rem; gap: 1rem;">
        <img src="${encodeURI(item.imagePath)}?v=1" alt="${item.name}" style="width: 80px; height: 80px; object-fit: cover; border-radius: 8px;" onerror="this.onerror=null; this.src='data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'100%\' height=\'100%\' viewBox=\'0 0 200 200\'><rect width=\'100%\' height=\'100%\' fill=\'%23F7FAFC\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-family=\'Inter,sans-serif\' font-size=\'14\' fill=\'%23A0AEC0\'>Image Not Found</text></svg>';">
        <div style="flex: 1;">
          <h4 style="font-size: 1rem; margin-bottom: 0.25rem;">${item.name}</h4>
          <p style="color: var(--gray-500); font-size: 0.85rem; text-transform: capitalize;">Category: ${item.category}</p>
          <div style="font-weight: 700; color: var(--primary); margin-top: 0.25rem;">\u20B9${item.price.toFixed(2)}</div>
        </div>
        <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 0.5rem;">
          <div class="qty-controls" style="width: 110px;">
            <button class="qty-btn" onclick="updateCartQty(${item.productId}, ${item.quantity - 1})">-</button>
            <span class="qty-val">${item.quantity}</span>
            <button class="qty-btn" onclick="updateCartQty(${item.productId}, ${item.quantity + 1})">+</button>
          </div>
          <div style="font-weight: 600; font-size: 0.95rem;">Total: \u20B9${itemTotal.toFixed(2)}</div>
          <button onclick="removeFromCart(${item.productId})" style="background: none; border: none; color: #E53E3E; font-size: 0.8rem; cursor: pointer; text-decoration: underline;">Remove</button>
        </div>
      </div>
    `;
  });

  cartListEl.innerHTML = html;

  // Render totals
  const subtotalEl = document.getElementById('summary-subtotal');
  const shippingEl = document.getElementById('summary-shipping');
  const grandTotalEl = document.getElementById('summary-grand-total');

  if (subtotalEl && shippingEl && grandTotalEl) {
    subtotalEl.textContent = `\u20B9${subtotal.toFixed(2)}`;
    // Free shipping above 500, else 50
    const shipping = subtotal >= 500 ? 0 : 50;
    shippingEl.textContent = shipping === 0 ? 'FREE' : `\u20B9${shipping.toFixed(2)}`;
    const grandTotal = subtotal + shipping;
    grandTotalEl.textContent = `\u20B9${grandTotal.toFixed(2)}`;
  }
}

async function proceedToCheckout() {
  const cart = getCart();
  if (cart.length === 0) {
    showToast('Your cart is empty', 'error');
    return;
  }

  const session = window.currentUserSession;
  if (session && session.loggedIn && session.role === 'customer') {
    window.location.href = 'checkout.html';
  } else {
    window.location.href = 'login.html?redirect=checkout.html';
  }
}

