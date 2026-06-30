// Order Tracking page logic
const STATUS_STEPS = [
  'Order Placed',
  'Confirmed',
  'Packed',
  'Shipped',
  'Out for Delivery',
  'Delivered'
];

document.addEventListener('DOMContentLoaded', () => {
  const urlParams = new URLSearchParams(window.location.search);
  const orderId = urlParams.get('id');

  if (!orderId) {
    renderTrackingError('No order ID provided. Please scan the QR or use the link from your account page.');
    return;
  }

  fetchOrderTracking(orderId);
});

async function fetchOrderTracking(orderId) {

  try {
    const res = await apiFetch(`/api/orders/${orderId}`);
    const data = await res.json();

    if (!res.ok) {
      renderTrackingError(data.error || 'Failed to retrieve order tracking details.');
      return;
    }

    renderTrackingTimeline(data.order.status);
    renderShipmentDetails(data.shipment, data.order);
    renderOrderSummary(data.items, data.order);

  } catch (error) {
    console.error('Fetch tracking error:', error);
    renderTrackingError('Network error retrieving order details.');
  }
}

function renderTrackingTimeline(currentStatus) {
  const timelineEl = document.getElementById('tracking-timeline');
  if (!timelineEl) return;

  const currentIdx = STATUS_STEPS.indexOf(currentStatus);
  if (currentIdx === -1) return;

  let html = '';
  
  // RENDER CONNECTING LINES (desktop CSS absolute positioning, but we need to compute completed states)
  // We can write steps
  STATUS_STEPS.forEach((step, index) => {
    let stepClass = '';
    let iconNum = index + 1;
    
    if (index < currentIdx) {
      stepClass = 'completed';
      iconNum = '\u2713';
    } else if (index === currentIdx) {
      stepClass = 'active';
    }
    
    html += `
      <div class="timeline-step ${stepClass}" data-step="${index}">
        <div class="timeline-circle">${iconNum}</div>
        <div class="timeline-label">${step}</div>
      </div>
    `;
  });

  // Calculate percentage for progress line
  const percentage = (currentIdx / (STATUS_STEPS.length - 1)) * 100;
  
  timelineEl.innerHTML = `
    <div class="timeline-line" style="width: 100%;"></div>
    <div class="timeline-line completed" style="width: ${percentage}%;"></div>
    ${html}
  `;
}

function renderShipmentDetails(shipment, order) {
  const shipmentEl = document.getElementById('shipment-details-card');
  if (!shipmentEl) return;

  if (order.status === 'Order Placed' || order.status === 'Confirmed' || order.status === 'Packed') {
    shipmentEl.innerHTML = `
      <h3 style="margin-bottom: 0.75rem;">Shipment Information</h3>
      <p style="color: var(--gray-500);">Your order is currently being processed. Courier and tracking information will be available once the package is Shipped.</p>
    `;
    return;
  }

  const courier = shipment.courier || 'TBA';
  const trackingNumber = shipment.tracking_number || 'TBA';
  const estDelivery = shipment.estimated_delivery || 'TBA';

  shipmentEl.innerHTML = `
    <h3 style="margin-bottom: 0.75rem;">Shipment Information</h3>
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem;">
      <div>
        <div style="font-size: 0.85rem; color: var(--gray-500); text-transform: uppercase;">Courier Partner</div>
        <div style="font-weight: 600;">${courier}</div>
      </div>
      <div>
        <div style="font-size: 0.85rem; color: var(--gray-500); text-transform: uppercase;">Tracking Number</div>
        <div style="font-weight: 600; color: var(--primary);">${trackingNumber}</div>
      </div>
      <div>
        <div style="font-size: 0.85rem; color: var(--gray-500); text-transform: uppercase;">Estimated Delivery</div>
        <div style="font-weight: 600;">${estDelivery}</div>
      </div>
    </div>
  `;
}

function renderOrderSummary(items, order) {
  const summaryEl = document.getElementById('order-summary-box');
  if (!summaryEl) return;

  let itemsHtml = '';
  items.forEach(item => {
    itemsHtml += `
      <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid var(--gray-200);">
        <div style="display: flex; align-items: center; gap: 0.75rem;">
          <img src="${encodeURI(item.image_path)}?v=1" alt="${item.product_name}" style="width: 40px; height: 40px; object-fit: cover; border-radius: 4px;" onerror="this.onerror=null; this.src='data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'100%\' height=\'100%\' viewBox=\'0 0 200 200\'><rect width=\'100%\' height=\'100%\' fill=\'%23F7FAFC\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-family=\'Inter,sans-serif\' font-size=\'14\' fill=\'%23A0AEC0\'>Image Not Found</text></svg>';">
          <div>
            <div style="font-weight: 600; font-size: 0.9rem;">${item.product_name}</div>
            <div style="font-size: 0.8rem; color: var(--gray-500);">Qty: ${item.quantity} x \u20B9${item.unit_price}</div>
          </div>
        </div>
        <div style="font-weight: 600;">\u20B9${(item.quantity * item.unit_price).toFixed(2)}</div>
      </div>
    `;
  });

  const formattedDate = new Date(order.created_at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  summaryEl.innerHTML = `
    <h3 style="margin-bottom: 0.75rem; border-bottom: 1px solid var(--gray-200); padding-bottom: 0.5rem;">Order Details (ID: #${order.id})</h3>
    <p style="font-size: 0.85rem; color: var(--gray-500); margin-bottom: 1rem;">Placed on: ${formattedDate}</p>
    <div style="margin-bottom: 1.5rem;">
      ${itemsHtml}
    </div>
    <div style="display: flex; justify-content: space-between; font-weight: 700; font-size: 1.1rem;">
      <div>Grand Total:</div>
      <div style="color: var(--primary);">\u20B9${order.total.toFixed(2)}</div>
    </div>
  `;
}

function renderTrackingError(message) {
  const container = document.getElementById('tracking-details');
  if (container) {
    container.innerHTML = `
      <div style="text-align: center; padding: 3rem; background: white; border-radius: 12px; border: 1px solid var(--gray-200);">
        <h3 style="color: #E53E3E; margin-bottom: 1rem;">Tracking Error</h3>
        <p style="color: var(--gray-500); margin-bottom: 1.5rem;">${message}</p>
        <a href="account.html" class="btn btn-secondary">Go to My Account</a>
      </div>
    `;
  }
}

