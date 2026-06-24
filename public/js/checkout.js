// Checkout Wizard Javascript
let currentStep = 1;
let userSession = null;
let orderOtp = null;

document.addEventListener('DOMContentLoaded', async () => {
  // Check user session via cached appInitPromise
  const data = await window.appInitPromise;
  if (data && data.loggedIn && data.role === 'customer') {
    userSession = data.user;
    prefillCustomerInfo(data.user);
  } else {
    window.location.href = 'login.html?redirect=checkout.html';
    return;
  }

  renderReviewStep();
  setupStepNavigation();
});

function prefillCustomerInfo(customer) {
  document.getElementById('checkout-name').value = customer.name || '';
  const phoneInput = document.getElementById('checkout-phone');
  phoneInput.value = customer.phone || '';
  phoneInput.readOnly = true;
  phoneInput.style.backgroundColor = 'var(--gray-100)';
  phoneInput.style.cursor = 'not-allowed';
  document.getElementById('checkout-email').value = customer.email || '';
}

function setupStepNavigation() {
  const step1Form = document.getElementById('checkout-step1-form');
  
  if (step1Form) {
    step1Form.addEventListener('submit', (e) => {
      e.preventDefault();
      
      // Validation checks
      const name = document.getElementById('checkout-name').value.trim();
      const phone = document.getElementById('checkout-phone').value.trim();
      const address1 = document.getElementById('checkout-address1').value.trim();
      const city = document.getElementById('checkout-city').value.trim();
      const state = document.getElementById('checkout-state').value.trim();
      const pin = document.getElementById('checkout-pin').value.trim();

      if (!name || !phone || !address1 || !city || !state || !pin) {
        showToast('Please fill out all required fields', 'error');
        return;
      }

      if (phone.length !== 10 || !/^\d+$/.test(phone)) {
        showToast('Mobile number must be exactly 10 digits', 'error');
        return;
      }

      

      goToStep(2);
    });
  }
}

function goToStep(step) {
  document.querySelectorAll('.checkout-step-panel').forEach(panel => {
    panel.style.display = 'none';
  });

  const targetPanel = document.getElementById(`checkout-step-${step}`);
  if (targetPanel) {
    targetPanel.style.display = 'block';
  }

  // Update step indicators
  document.querySelectorAll('.step-indicator').forEach(ind => {
    ind.classList.remove('active', 'completed');
    const idx = parseInt(ind.dataset.step);
    if (idx < step) {
      ind.classList.add('completed');
    } else if (idx === step) {
      ind.classList.add('active');
    }
  });

  currentStep = step;
  if (step === 2) {
    renderReviewStep();
  }
}

function renderReviewStep() {
  const cart = getCart();
  const reviewList = document.getElementById('checkout-review-items');
  if (!reviewList) return;

  if (cart.length === 0) {
    reviewList.innerHTML = '<p>Your cart is empty.</p>';
    return;
  }

  let html = '';
  let subtotal = 0;

  cart.forEach(item => {
    const itemTotal = item.price * item.quantity;
    subtotal += itemTotal;

    html += `
      <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid var(--gray-200);">
        <div>
          <span style="font-weight: 600;">${item.name}</span>
          <span style="color: var(--gray-500); font-size: 0.85rem;"> x ${item.quantity}</span>
        </div>
        <div style="font-weight: 500;">\u20B9${itemTotal.toFixed(2)}</div>
      </div>
    `;
  });

  reviewList.innerHTML = html;

  const shipping = subtotal >= 500 ? 0 : 50;
  const grandTotal = subtotal + shipping;

  const subtotalEl = document.getElementById('review-subtotal');
  const shippingEl = document.getElementById('review-shipping');
  const totalEl = document.getElementById('review-grand-total');

  if (subtotalEl) subtotalEl.textContent = `\u20B9${subtotal.toFixed(2)}`;
  if (shippingEl) shippingEl.textContent = shipping === 0 ? 'FREE' : `\u20B9${shipping.toFixed(2)}`;
  if (totalEl) totalEl.textContent = `\u20B9${grandTotal.toFixed(2)}`;
}

let isSubmittingOrder = false;

async function placeOrderAndGetOtp() {
  if (isSubmittingOrder) return;
  const cart = getCart();
  if (cart.length === 0) {
    showToast('Your cart is empty', 'error');
    return;
  }
  isSubmittingOrder = true;

  const name = document.getElementById('checkout-name').value.trim();
  const phone = document.getElementById('checkout-phone').value.trim();
  const email = document.getElementById('checkout-email').value.trim();
  const address1 = document.getElementById('checkout-address1').value.trim();
  const address2 = document.getElementById('checkout-address2').value.trim();
  const city = document.getElementById('checkout-city').value.trim();
  const state = document.getElementById('checkout-state').value.trim();
  const pin = document.getElementById('checkout-pin').value.trim();
  const password = '';
  const confirmPassword = '';

  const body = {
    name, phone, email,
    address1, address2, city, state, pin,
    password, confirmPassword,
    cartItems: cart.map(i => ({ productId: i.productId, quantity: i.quantity }))
  };

  const btn = document.getElementById('btn-get-otp');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Initiating Checkout...';
  }

  try {
    const res = await apiFetch('/api/orders/initiate', {
      method: 'POST',
      body
    });

    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Checkout initiation failed.', 'error');
      isSubmittingOrder = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Place Order & Get OTP';
      }
      return;
    }

    // Capture OTP code
    orderOtp = data.otp;
    const otpDisplayBox = document.getElementById('otp-code-box');
    if (otpDisplayBox) {
      otpDisplayBox.textContent = data.otp;
    }

    // Go to OTP validation step
    goToStep(3);
    showToast('OTP code generated successfully!', 'info');
    isSubmittingOrder = false; // Reset since initiation succeeded

  } catch (error) {
    console.error('Checkout initiate error:', error);
    showToast('Network error during checkout initiation.', 'error');
    isSubmittingOrder = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Place Order & Get OTP';
    }
  }
}

let isVerifyingOtp = false;

async function verifyOrderOtp() {
  if (isVerifyingOtp) return;
  const otpInput = document.getElementById('otp-input').value.trim();
  isVerifyingOtp = true;
  if (otpInput.length !== 6 || !/^\d+$/.test(otpInput)) {
    showToast('Please enter a valid 6-digit OTP', 'error');
    isVerifyingOtp = false;
    return;
  }

  const btn = document.getElementById('btn-verify-otp');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Verifying...';
  }

  try {
    const res = await apiFetch('/api/orders/verify-otp', {
      method: 'POST',
      body: { otp: otpInput }
    });

    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'OTP verification failed.', 'error');
      isVerifyingOtp = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Confirm OTP';
      }
      // If server cleared the checkout because of attempts, go back to step 1
      if (data.error && data.error.includes('cleared')) {
        setTimeout(() => goToStep(1), 1500);
      }
      return;
    }

    showToast('Order confirmed! Redirecting...', 'success');
    clearCart();
    
    // Redirect to tracking page
    setTimeout(() => {
      window.location.href = `order-tracking.html?id=${data.orderId}`;
    }, 1500);

  } catch (error) {
    console.error('Verify OTP error:', error);
    showToast('Network error verifying OTP.', 'error');
    isVerifyingOtp = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Confirm OTP';
    }
  }
}




