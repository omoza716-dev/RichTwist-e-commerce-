// Admin Portal client scripts
document.addEventListener('DOMContentLoaded', () => {
  const path = window.location.pathname;

  if (path.endsWith('login.html')) {
    setupAdminLogin();
  } else {
    // Check admin authorization on page load
    verifyAdminSession().then(isAdmin => {
      if (!isAdmin) {
        window.location.href = '../login.html';
        return;
      }
      
      if (path.endsWith('dashboard.html')) {
        loadDashboardStats();
      } else if (path.endsWith('orders.html')) {
        loadAdminOrders();
        setupOrderFilters();
      } else if (path.endsWith('order-detail.html')) {
        loadAdminOrderDetail();
      } else if (path.endsWith('products.html')) {
        loadAdminProducts();
        setupProductForm();
        setupEditProductForm();
      }
    });
  }
});

async function verifyAdminSession() {
  try {
    const res = await apiFetch('/api/auth/session');
    const data = await res.json();
    return data.loggedIn && data.role === 'admin';
  } catch (error) {
    console.error('Session verify error:', error);
    return false;
  }
}

function setupAdminLogin() {
  const loginForm = document.getElementById('admin-login-form');
  if (!loginForm) return;

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;

    const btn = loginForm.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Logging in...';

    try {
      const res = await apiFetch('/api/admin/login', {
        method: 'POST',
        body: { email, password }
      });

      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'Invalid credentials', 'error');
        btn.disabled = false;
        btn.textContent = 'Log In';
        return;
      }

      showToast('Logged in successfully', 'success');
      setTimeout(() => {
        window.location.href = 'dashboard.html';
      }, 1000);

    } catch (error) {
      console.error('Admin login error:', error);
      showToast('Network error logging in.', 'error');
      btn.disabled = false;
      btn.textContent = 'Log In';
    }
  });
}

// DASHBOARD STATS
async function loadDashboardStats() {
  try {
    const res = await apiFetch('/api/admin/stats');
    const data = await res.json();

    if (!res.ok) {
      showToast('Failed to load dashboard metrics', 'error');
      return;
    }

    document.getElementById('stat-total-orders').textContent = data.totalOrders;
    document.getElementById('stat-pending-orders').textContent = data.pendingOrders;
    document.getElementById('stat-delivered-orders').textContent = data.deliveredOrders;
    document.getElementById('stat-revenue').textContent = `\u20B9${(data.totalRevenue || 0).toFixed(2)}`;

  } catch (err) {
    console.error('Stats load error:', err);
  }
}

// ORDERS LOG
let ordersData = [];

async function loadAdminOrders() {
  const tableBody = document.getElementById('admin-orders-table-body');
  if (!tableBody) return;

  tableBody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem;">Loading orders...</td></tr>';

  const statusFilter = document.getElementById('filter-status').value;
  const searchVal = document.getElementById('search-orders').value.trim();

  try {
    const query = new URLSearchParams();
    if (statusFilter) query.set('status', statusFilter);
    if (searchVal) query.set('search', searchVal);

    const res = await apiFetch(`/api/admin/orders?${query.toString()}`);
    const data = await res.json();

    if (!res.ok) {
      showToast('Failed to load orders', 'error');
      return;
    }

    ordersData = data;
    renderAdminOrdersTable(data);

  } catch (err) {
    console.error('Load orders error:', err);
  }
}

function renderAdminOrdersTable(orders) {
  const tableBody = document.getElementById('admin-orders-table-body');
  if (!tableBody) return;

  if (orders.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem; color: var(--gray-500);">No orders found matching the filter.</td></tr>';
    return;
  }

  let html = '';
  orders.forEach(order => {
    const dateStr = new Date(order.created_at).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });

    const badgeClass = getStatusBadgeClass(order.status);

    html += `
      <tr>
        <td>#${order.id}</td>
        <td><strong>${order.customer_name}</strong></td>
        <td>${order.customer_phone}</td>
        <td>${dateStr}</td>
        <td>${order.items_count} items</td>
        <td><strong>\u20B9${order.total.toFixed(2)}</strong></td>
        <td><span class="status-badge ${badgeClass}">${order.status}</span></td>
        <td>
          <a href="order-detail.html?id=${order.id}" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px;">View</a>
        </td>
      </tr>
    `;
  });

  tableBody.innerHTML = html;
}

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Order Placed': return 'placed';
    case 'Confirmed': return 'confirmed';
    case 'Packed': return 'packed';
    case 'Shipped': return 'shipped';
    case 'Out for Delivery': return 'delivery';
    case 'Delivered': return 'delivered';
    default: return 'placed';
  }
}

function setupOrderFilters() {
  const statusFilter = document.getElementById('filter-status');
  const searchInput = document.getElementById('search-orders');

  if (statusFilter) statusFilter.addEventListener('change', loadAdminOrders);
  if (searchInput) {
    // Debounced search
    let timeout;
    searchInput.addEventListener('input', () => {
      clearTimeout(timeout);
      timeout = setTimeout(loadAdminOrders, 300);
    });
  }
}

// ORDER DETAILS & EDITING
async function loadAdminOrderDetail() {
  const urlParams = new URLSearchParams(window.location.search);
  const orderId = urlParams.get('id');

  if (!orderId) {
    showToast('No order ID provided', 'error');
    return;
  }

  try {
    const res = await apiFetch(`/api/orders/${orderId}`);
    const data = await res.json();

    if (!res.ok) {
      showToast('Failed to load order detail', 'error');
      return;
    }

    renderOrderDetail(data);
    setupOrderDetailActions(orderId, data.order.status, data.shipment);

  } catch (err) {
    console.error('Detail load error:', err);
  }
}

function renderOrderDetail(data) {
  const order = data.order;
  const items = data.items;
  const address = data.address;
  const shipment = data.shipment;
  const logs = data.statusLogs;

  // Set general details
  document.getElementById('detail-order-id').textContent = order.id;
  document.getElementById('detail-order-status').textContent = order.status;
  document.getElementById('detail-order-status').className = `status-badge ${getStatusBadgeClass(order.status)}`;
  
  const dateStr = new Date(order.created_at).toLocaleString('en-IN');
  document.getElementById('detail-order-date').textContent = dateStr;

  // Set Customer Details
  document.getElementById('cust-name').textContent = order.customer_name;
  document.getElementById('cust-phone').textContent = order.customer_phone;
  document.getElementById('cust-email').textContent = order.customer_email || 'None';

  // Set Shipping Address
  document.getElementById('addr-line1').textContent = address.address1;
  document.getElementById('addr-line2').textContent = address.address2 || '-';
  document.getElementById('addr-city-state').textContent = `${address.city}, ${address.state}`;
  document.getElementById('addr-pin').textContent = address.pin;

  // Render Items List
  const itemsContainer = document.getElementById('order-items-list');
  let itemsHtml = '';
  items.forEach(item => {
    itemsHtml += `
      <div class="order-item-row">
        <img src="${encodeURI(item.image_path)}?v=1" alt="${item.product_name}" onerror="this.onerror=null; this.src='data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'100%\' height=\'100%\' viewBox=\'0 0 200 200\'><rect width=\'100%\' height=\'100%\' fill=\'%23F7FAFC\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-family=\'Inter,sans-serif\' font-size=\'14\' fill=\'%23A0AEC0\'>Image Not Found</text></svg>';">
        <div class="order-item-details">
          <div class="order-item-name">${item.product_name}</div>
          <div class="order-item-meta">Price: \u20B9${item.unit_price.toFixed(2)} | Qty: ${item.quantity}</div>
        </div>
        <div class="order-item-price">\u20B9${(item.unit_price * item.quantity).toFixed(2)}</div>
      </div>
    `;
  });
  itemsContainer.innerHTML = itemsHtml;
  document.getElementById('order-summary-total').textContent = `\u20B9${order.total.toFixed(2)}`;

  // Render Status History logs
  const logsContainer = document.getElementById('status-history-logs');
  let logsHtml = '';
  logs.forEach(log => {
    const logDate = new Date(log.updated_at).toLocaleString('en-IN');
    logsHtml += `
      <li style="margin-bottom: 0.75rem; border-bottom: 1px dashed var(--gray-200); padding-bottom: 0.5rem; font-size: 0.9rem;">
        <span style="font-weight:600; color:var(--primary);">${log.status}</span>
        <span style="color:var(--gray-500); font-size:0.8rem; float:right;">${logDate}</span>
        <div style="font-size:0.8rem; color:var(--gray-700); margin-top:0.1rem;">Updated by: <span style="text-transform:uppercase;">${log.updated_by}</span></div>
      </li>
    `;
  });
  logsContainer.innerHTML = logsHtml || '<p style="color:var(--gray-500); font-size: 0.9rem;">No status logs recorded.</p>';

  // Pre-fill Shipment Form
  if (shipment) {
    document.getElementById('ship-courier').value = shipment.courier || '';
    document.getElementById('ship-tracking').value = shipment.tracking_number || '';
    document.getElementById('ship-delivery-date').value = shipment.estimated_delivery || '';
  }
}

function setupOrderDetailActions(orderId, currentStatus, shipment) {
  // Pre-select Status Dropdown
  const statusSelect = document.getElementById('update-status-select');
  if (statusSelect) {
    statusSelect.value = currentStatus;
  }

  // Update Status Form
  const statusForm = document.getElementById('admin-status-form');
  if (statusForm) {
    statusForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = statusSelect.value;
      const btn = statusForm.querySelector('button');
      btn.disabled = true;

      try {
        const res = await apiFetch(`/api/admin/orders/${orderId}/status`, {
          method: 'PUT',
          body: { status }
        });

        const data = await res.json();

        if (!res.ok) {
          showToast(data.error || 'Failed to update status', 'error');
          btn.disabled = false;
          return;
        }

        showToast('Order status updated successfully', 'success');
        setTimeout(() => window.location.reload(), 1000);

      } catch (err) {
        console.error(err);
        showToast('Network error updating status', 'error');
        btn.disabled = false;
      }
    });
  }

  // Save Shipment details
  const shipmentForm = document.getElementById('admin-shipment-form');
  if (shipmentForm) {
    shipmentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const courier = document.getElementById('ship-courier').value.trim();
      const tracking_number = document.getElementById('ship-tracking').value.trim();
      const estimated_delivery = document.getElementById('ship-delivery-date').value.trim();

      const btn = shipmentForm.querySelector('button');
      btn.disabled = true;

      try {
        const res = await apiFetch(`/api/admin/orders/${orderId}/shipment`, {
          method: 'PUT',
          body: { courier, tracking_number, estimated_delivery }
        });

        const data = await res.json();

        if (!res.ok) {
          showToast(data.error || 'Failed to update shipment details', 'error');
          btn.disabled = false;
          return;
        }

        showToast('Shipment details saved successfully', 'success');
        setTimeout(() => window.location.reload(), 1000);

      } catch (err) {
        console.error(err);
        showToast('Network error saving shipment details', 'error');
        btn.disabled = false;
      }
    });
  }
}

async function logoutAdmin() {
  try {
    const res = await apiFetch('/api/auth/logout', { method: 'POST' });
    if (res.ok) {
      showToast('Admin logged out successfully');
      setTimeout(() => {
        window.location.href = '../login.html';
      }, 1000);
    }
  } catch (err) {
    console.error('Admin logout error:', err);
  }
}

// PRODUCT MANAGEMENT FUNCTIONS
async function loadAdminProducts() {
  const tableBody = document.getElementById('admin-products-table-body');
  if (!tableBody) return;

  try {
    const res = await apiFetch('/api/admin/products');
    const products = await res.json();

    if (!res.ok) {
      showToast('Failed to load products', 'error');
      tableBody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem; color: #E53E3E;">Error loading catalog.</td></tr>';
      return;
    }

    if (products.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem; color: var(--gray-500);">No products found in database.</td></tr>';
      return;
    }

    let html = '';
    products.forEach(p => {
      const statusBadge = p.active ? '<span class="status-badge confirmed">Active</span>' : '<span class="status-badge placed">Inactive</span>';
      
      // Escape single quotes in product name for inline JS passing
      const escapedName = p.name.replace(/'/g, "\\'");

      html += `
        <tr id="product-row-${p.id}">
          <td><img src="${encodeURI(p.image_path)}?v=1" class="product-thumbnail" alt="${p.name}" onerror="this.onerror=null; this.src='data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'100%\' height=\'100%\' viewBox=\'0 0 200 200\'><rect width=\'100%\' height=\'100%\' fill=\'%23F7FAFC\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-family=\'Inter,sans-serif\' font-size=\'14\' fill=\'%23A0AEC0\'>Image Not Found</text></svg>';"></td>
          <td>#${p.id}</td>
          <td><strong>${p.name}</strong></td>
          <td style="text-transform: capitalize;">${p.category}</td>
          <td><input type="number" id="price-input-${p.id}" class="inline-input" value="${p.price.toFixed(2)}" min="1" step="0.01"></td>
          <td><input type="number" id="stock-input-${p.id}" class="inline-input" value="${p.stock}" min="0"></td>
          <td>${statusBadge}</td>
          <td>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button onclick="saveProductRow(${p.id})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px;">Save</button>
              <button onclick="openEditModal(${p.id}, '${escapedName}', '${p.category}', '${p.image_path}', ${p.price}, ${p.stock})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px; background-color: #EBF8FF; color: #2B6CB0; border-color: #BEE3F8;">Edit Details</button>
              <button onclick="deleteProduct(${p.id})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px; background-color: #FED7D7; color: #C53030; border-color: #FEB2B2;">Remove</button>
            </div>
          </td>
        </tr>
      `;
    });

    tableBody.innerHTML = html;

  } catch (error) {
    console.error('Error fetching admin products:', error);
    tableBody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 2rem; color: #E53E3E;">Network error loading catalog.</td></tr>';
  }
}

function openAddModal() {
  const modal = document.getElementById('add-product-modal');
  if (modal) modal.style.display = 'flex';
}

function closeAddModal() {
  const modal = document.getElementById('add-product-modal');
  if (modal) {
    modal.style.display = 'none';
    document.getElementById('add-product-form').reset();
  }
}

function openEditModal(id, name, category, image_path, price, stock) {
  const modal = document.getElementById('edit-product-modal');
  if (modal) {
    document.getElementById('edit-prod-id').value = id;
    document.getElementById('edit-prod-name').value = name;
    document.getElementById('edit-prod-category').value = category;
    document.getElementById('edit-prod-image').value = image_path;
    document.getElementById('edit-prod-price').value = price;
    document.getElementById('edit-prod-stock').value = stock;
    modal.style.display = 'flex';
  }
}

function closeEditModal() {
  const modal = document.getElementById('edit-product-modal');
  if (modal) {
    modal.style.display = 'none';
    document.getElementById('edit-product-form').reset();
  }
}

function setupProductForm() {
  const form = document.getElementById('add-product-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('prod-name').value.trim();
    const category = document.getElementById('prod-category').value.trim().toLowerCase();
    const image_path = document.getElementById('prod-image').value.trim();
    const price = parseFloat(document.getElementById('prod-price').value);
    const stock = parseInt(document.getElementById('prod-stock').value, 10);

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      const res = await apiFetch('/api/admin/products', {
        method: 'POST',
        body: { name, category, image_path, price, stock }
      });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'Failed to add product', 'error');
        btn.disabled = false;
        btn.textContent = 'Save Product';
        return;
      }

      showToast('Product added successfully!');
      closeAddModal();

      // Flicker-free dynamic prepend
      const tableBody = document.getElementById('admin-products-table-body');
      if (tableBody) {
        if (tableBody.innerHTML.includes('No products found') || tableBody.innerHTML.includes('Loading products')) {
          tableBody.innerHTML = '';
        }
        const id = data.id;
        const escapedName = name.replace(/'/g, "\\'");
        const newRowHtml = `
          <tr id="product-row-${id}" style="opacity: 0; animation: fadeIn 0.4s ease forwards;">
            <td><img src="${encodeURI(image_path)}?v=1" class="product-thumbnail" alt="${name}" onerror="this.onerror=null; this.src='data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'100%\' height=\'100%\' viewBox=\'0 0 200 200\'><rect width=\'100%\' height=\'100%\' fill=\'%23F7FAFC\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-family=\'Inter,sans-serif\' font-size=\'14\' fill=\'%23A0AEC0\'>Image Not Found</text></svg>';"></td>
            <td>#${id}</td>
            <td><strong>${name}</strong></td>
            <td style="text-transform: capitalize;">${category}</td>
            <td><input type="number" id="price-input-${id}" class="inline-input" value="${price.toFixed(2)}" min="1" step="0.01"></td>
            <td><input type="number" id="stock-input-${id}" class="inline-input" value="${stock}" min="0"></td>
            <td><span class="status-badge confirmed">Active</span></td>
            <td>
              <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                <button onclick="saveProductRow(${id})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px;">Save</button>
                <button onclick="openEditModal(${id}, '${escapedName}', '${category}', '${image_path}', ${price}, ${stock})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px; background-color: #EBF8FF; color: #2B6CB0; border-color: #BEE3F8;">Edit Details</button>
                <button onclick="deleteProduct(${id})" class="btn btn-secondary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; border-radius: 6px; background-color: #FED7D7; color: #C53030; border-color: #FEB2B2;">Remove</button>
              </div>
            </td>
          </tr>
        `;
        tableBody.insertAdjacentHTML('afterbegin', newRowHtml);
      }

      btn.disabled = false;
      btn.textContent = 'Save Product';

    } catch (err) {
      console.error(err);
      showToast('Network error adding product.', 'error');
      btn.disabled = false;
      btn.textContent = 'Save Product';
    }
  });
}

function setupEditProductForm() {
  const form = document.getElementById('edit-product-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-prod-id').value;
    const name = document.getElementById('edit-prod-name').value.trim();
    const category = document.getElementById('edit-prod-category').value.trim().toLowerCase();
    const image_path = document.getElementById('edit-prod-image').value.trim();
    const price = parseFloat(document.getElementById('edit-prod-price').value);
    const stock = parseInt(document.getElementById('edit-prod-stock').value, 10);

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      const res = await apiFetch(`/api/admin/products/${id}`, {
        method: 'PUT',
        body: { name, category, image_path, price, stock }
      });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'Failed to update product', 'error');
        btn.disabled = false;
        btn.textContent = 'Save Changes';
        return;
      }

      showToast('Product details updated successfully!');
      closeEditModal();

      // Flicker-free dynamic update of the row
      const row = document.getElementById(`product-row-${id}`);
      if (row) {
        row.querySelector('.product-thumbnail').src = image_path;
        row.querySelector('strong').textContent = name;
        row.cells[3].textContent = category;
        document.getElementById(`price-input-${id}`).value = price.toFixed(2);
        document.getElementById(`stock-input-${id}`).value = stock;

        // Update onclick event on Edit Details button
        const editBtn = row.querySelector('button[onclick^="openEditModal"]');
        if (editBtn) {
          const escapedName = name.replace(/'/g, "\\'");
          editBtn.setAttribute('onclick', `openEditModal(${id}, '${escapedName}', '${category}', '${image_path}', ${price}, ${stock})`);
        }
        
        // Flash updated row teal briefly
        const originalBg = row.style.backgroundColor;
        row.style.backgroundColor = '#EBF8FF'; // Light blue
        setTimeout(() => { row.style.backgroundColor = originalBg; }, 800);
      }

      btn.disabled = false;
      btn.textContent = 'Save Changes';

    } catch (err) {
      console.error(err);
      showToast('Network error updating product.', 'error');
      btn.disabled = false;
      btn.textContent = 'Save Changes';
    }
  });
}

async function saveProductRow(id) {
  const price = parseFloat(document.getElementById(`price-input-${id}`).value);
  const stock = parseInt(document.getElementById(`stock-input-${id}`).value, 10);

  if (isNaN(price) || price < 1) {
    showToast('Invalid price', 'error');
    return;
  }
  if (isNaN(stock) || stock < 0) {
    showToast('Invalid stock quantity', 'error');
    return;
  }

  try {
    const res = await apiFetch(`/api/admin/products/${id}`, {
      method: 'PUT',
      body: { price, stock }
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Failed to update product', 'error');
      return;
    }

    showToast('Product updated successfully!');
    // Visually show success state briefly by changing background color
    const row = document.getElementById(`product-row-${id}`);
    if (row) {
      const originalBg = row.style.backgroundColor;
      row.style.backgroundColor = '#E6FFFA'; // Light teal
      setTimeout(() => {
        row.style.backgroundColor = originalBg;
      }, 800);
    }
  } catch (error) {
    console.error(error);
    showToast('Network error updating product', 'error');
  }
}

async function deleteProduct(id) {
  if (!confirm('Are you sure you want to remove this product? It will be hidden from storefront immediately.')) {
    return;
  }

  try {
    const res = await apiFetch(`/api/admin/products/${id}`, {
      method: 'DELETE'
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Failed to delete product', 'error');
      return;
    }

    showToast(data.message || 'Product removed successfully!');
    
    // Flicker-free dynamic removal of the row with fade animation
    const row = document.getElementById(`product-row-${id}`);
    if (row) {
      row.style.transition = 'opacity 0.3s ease';
      row.style.opacity = '0';
      setTimeout(() => {
        row.remove();
      }, 300);
    }
  } catch (error) {
    console.error(error);
    showToast('Network error deleting product', 'error');
  }
}

window.openAddModal = openAddModal;
window.closeAddModal = closeAddModal;
window.openEditModal = openEditModal;
window.closeEditModal = closeEditModal;
window.saveProductRow = saveProductRow;
window.deleteProduct = deleteProduct;

