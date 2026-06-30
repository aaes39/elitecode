// === Global App State ===
let appConfig = {
  databaseUrl: 'https://elitecode-accountig-default-rtdb.firebaseio.com',
  apiKey: ''
};
let currentSerial = '';
let cleanSerial = '';
let storeData = null;
let syncInterval = null;

// === Toast Notifications ===
function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  let icon = '✅';
  if (type === 'error') icon = '❌';
  else if (type === 'warning') icon = '⚠️';
  else if (type === 'info') icon = 'ℹ️';

  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-message">${message}</span>
  `;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('fade-out');
    toast.addEventListener('transitionend', () => toast.remove());
  }, 3500);
}

// === Local Date Helper YYYY-MM-DD ===
function getLocalDateString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// === Parse URL parameters ===
function getSerialFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('serial') || '';
}

// === Clean Serial for database key ===
function sanitizeSerial(serial) {
  return serial.replace(/-/g, '').toUpperCase().trim();
}

// === Connection Status UI Update ===
function updateConnectionStatus(status) {
  const syncStatus = document.getElementById('sync-status');
  const syncText = document.getElementById('sync-text');
  if (!syncStatus) return;

  if (!navigator.onLine) {
    syncStatus.className = 'sync-badge offline';
    syncText.textContent = 'غير متصل';
  } else if (status === 'syncing') {
    syncStatus.className = 'sync-badge syncing';
    syncText.textContent = 'جاري التحديث...';
  } else if (status === 'failed') {
    syncStatus.className = 'sync-badge offline';
    syncText.textContent = 'خطأ اتصال';
  } else {
    syncStatus.className = 'sync-badge';
    syncText.textContent = 'متصل ومباشر';
  }
}

// Listen to offline/online events
window.addEventListener('online', () => updateConnectionStatus('online'));
window.addEventListener('offline', () => updateConnectionStatus('offline'));

// === Load Firebase Configuration ===
async function loadConfig() {
  try {
    const res = await fetch('firebase-config.json');
    if (res.ok) {
      const config = await res.json();
      if (config.databaseUrl) {
        appConfig.databaseUrl = config.databaseUrl;
      }
      if (config.apiKey) {
        appConfig.apiKey = config.apiKey;
      }
      console.log('[Config] Loaded from firebase-config.json');
    }
  } catch (err) {
    console.warn('[Config] Failed to fetch firebase-config.json, using defaults.');
  }
}

// === Check for desktop program updates on the website ===
async function checkWebsiteUpdates() {
  if (!navigator.onLine) return;
  const base = appConfig.databaseUrl.replace(/\/$/, '');
  const url = `${base}/updates.json` + (appConfig.apiKey ? `?auth=${appConfig.apiKey}` : '');

  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const updatesData = await res.json();
    if (updatesData && updatesData.version && updatesData.enabled === true) {
      // Check if we already skipped this version
      const skippedVersion = localStorage.getItem('elite_reports_skipped_version');
      if (skippedVersion === updatesData.version) {
        return; // User skipped
      }
      showWebsiteUpdateModal(updatesData);
    }
  } catch (err) {
    console.error('[Update Check Error]', err);
  }
}

function showWebsiteUpdateModal(updatesData) {
  const modal = document.getElementById('modal-update-available');
  if (!modal) return;

  document.getElementById('update-new-version').textContent = updatesData.version;
  
  const notesContainer = document.getElementById('update-notes-container');
  notesContainer.innerHTML = '';
  if (updatesData.notes) {
    const lines = updatesData.notes.split('\n');
    lines.forEach(line => {
      const p = document.createElement('div');
      p.style.marginBottom = '6px';
      p.textContent = line.trim();
      notesContainer.appendChild(p);
    });
  } else {
    notesContainer.textContent = 'تحسينات وإصلاحات عامة في أداء البرنامج.';
  }

  const downloadBtn = document.getElementById('btn-download-update');
  downloadBtn.href = updatesData.url;

  modal.classList.remove('hidden');

  const closeBtn = document.getElementById('btn-close-update-modal');
  const skipBtn = document.getElementById('btn-skip-update');

  const hideModal = () => {
    modal.classList.add('hidden');
    localStorage.setItem('elite_reports_skipped_version', updatesData.version);
  };

  closeBtn.onclick = hideModal;
  skipBtn.onclick = hideModal;
  downloadBtn.onclick = () => {
    modal.classList.add('hidden');
  };
}

// === Fetch Data from Firebase ===
async function fetchStoreData() {
  if (!navigator.onLine) {
    updateConnectionStatus('offline');
    return;
  }

  updateConnectionStatus('syncing');

  const base = appConfig.databaseUrl.replace(/\/$/, '');
  const url = `${base}/licenses/${cleanSerial}.json` + (appConfig.apiKey ? `?auth=${appConfig.apiKey}` : '');

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`خطأ في خادم قاعدة البيانات: ${response.status}`);
    }
    const data = await response.json();
    if (!data) {
      throw new Error('كود السيريال هذا غير مفعل أو غير موجود بالسحابة.');
    }
    storeData = data;
    renderDashboard();
    updateConnectionStatus('online');
    checkWebsiteUpdates();
  } catch (err) {
    console.error('[Fetch Error]', err);
    showToast('فشل تحديث البيانات تلقائياً: ' + err.message, 'error');
    updateConnectionStatus('failed');
  }
}

// === Render Dashboard UI ===
function renderDashboard() {
  // 1. Set titles
  document.getElementById('store-title').textContent = storeData.clientName || 'نظام مبيعات ELite Code';

  // 2. Fetch stats
  const localToday = getLocalDateString();
  const invoicesList = storeData.invoices ? Object.values(storeData.invoices).filter(inv => inv !== null && inv !== undefined) : [];
  const withdrawalsList = storeData.currentWithdrawals ? Object.values(storeData.currentWithdrawals).filter(w => w !== null && w !== undefined) : [];
  
  // Calculate today's sales (limited to processed invoices)
  const todayInvoices = invoicesList.filter(inv => inv && inv.date === localToday);
  
  let salesTotal = 0; // Today's Sales (actual revenue collected from invoices)
  
  todayInvoices.forEach(inv => {
    salesTotal += (inv.paymentType === 'deferred' ? (Number(inv.paidAmount) || 0) : (inv.total || 0));
  });

  // Calculate today's withdrawals
  let withdrawalsTotal = 0;
  const todayWithdrawals = withdrawalsList.filter(w => w.date === localToday);
  todayWithdrawals.forEach(w => {
    withdrawalsTotal += Number(w.amount || 0);
  });

  const netCash = salesTotal - withdrawalsTotal;

  // Set stats DOM
  document.getElementById('stat-sales-total').innerHTML = `${salesTotal.toFixed(2)} <small>ج.م</small>`;
  document.getElementById('stat-invoices-count').textContent = todayInvoices.length;
  document.getElementById('stat-withdrawals-total').innerHTML = `${withdrawalsTotal.toFixed(2)} <small>ج.م</small>`;
  document.getElementById('stat-net-cash').innerHTML = `${netCash.toFixed(2)} <small>ج.م</small>`;

  // 3. Render Today's Invoices List
  const invoicesContainer = document.getElementById('live-invoices-list');
  invoicesContainer.innerHTML = '';

  document.getElementById('live-invoices-badge').textContent = `${todayInvoices.length} فواتير`;

  if (todayInvoices.length === 0) {
    invoicesContainer.innerHTML = `<div class="loading-placeholder">لا توجد فواتير مرحلة لليوم حتى الآن.</div>`;
  } else {
    // Sort invoices descending by numeric ID
    todayInvoices.sort((a, b) => String(b.invoiceId).localeCompare(String(a.invoiceId), undefined, { numeric: true }));
    
    todayInvoices.forEach(inv => {
      const card = document.createElement('div');
      card.className = 'invoice-item';
      
      const typeText = inv.paymentType === 'cash' ? 'نقدي' : 'آجل';
      const typeClass = inv.paymentType === 'cash' ? 'cash' : 'deferred';
      const countText = inv.items ? `${inv.items.length} أصناف` : 'لا يوجد أصناف';
      
      card.innerHTML = `
        <div class="inv-meta-row">
          <span class="inv-id">${inv.invoiceId}</span>
          <span>⏱️ ${inv.time || ''}</span>
        </div>
        <div class="inv-main-row">
          <div class="inv-summary">
            <span class="inv-cashier">👤 ${inv.cashier || 'المدير العام'}</span>
            <span class="inv-details-summary">${countText} <span class="payment-badge ${typeClass}">${typeText}</span></span>
          </div>
          <div class="inv-total">${inv.total ? inv.total.toFixed(2) : '0.00'} <small>ج.م</small></div>
        </div>
      `;

      card.addEventListener('click', () => showInvoiceDetails(inv));
      invoicesContainer.appendChild(card);
    });
  }

  // 4. Render Inventory Stock
  renderInventoryTable();

  // 5. Render Withdrawals
  const withdrawalsContainer = document.getElementById('withdrawals-list');
  withdrawalsContainer.innerHTML = '';
  
  if (todayWithdrawals.length === 0) {
    withdrawalsContainer.innerHTML = `<div class="loading-placeholder">لا توجد سحوبات نقدية اليوم.</div>`;
  } else {
    todayWithdrawals.forEach(w => {
      const card = document.createElement('div');
      card.className = 'withdrawal-item';
      card.innerHTML = `
        <div>
          <div class="with-desc">💸 ${w.description || 'سحب نقدي'}</div>
          <div class="with-meta">👤 ${w.createdBy || w.cashier || 'المدير'} | ⏱️ ${w.time || ''}</div>
        </div>
        <div class="with-amount">-${Number(w.amount).toFixed(2)} <small>ج.م</small></div>
      `;
      withdrawalsContainer.appendChild(card);
    });
  }

  // 6. Render Archive Daily Reports
  const reportsContainer = document.getElementById('archive-reports-grid');
  reportsContainer.innerHTML = '';

  const reportsList = storeData.reports ? Object.values(storeData.reports).filter(rep => rep !== null && rep !== undefined) : [];
  document.getElementById('archive-badge').textContent = `${reportsList.length} يوميات`;

  if (reportsList.length === 0) {
    reportsContainer.innerHTML = `<div class="loading-placeholder">لا توجد يوميات مؤرشفة في الحساب بعد.</div>`;
  } else {
    // Sort by date descending
    reportsList.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const debtList = storeData.debtPayments ? Object.values(storeData.debtPayments).filter(p => p !== null && p !== undefined) : [];

    reportsList.forEach(rep => {
      const card = document.createElement('div');
      card.className = 'archive-card glass-card';
      
      const withdrawals = rep.totalWithdrawals || 0;
      
      // Fallback calculation for debt payments on this report date
      let debtPaymentsSum = rep.totalDebtPayments;
      if (debtPaymentsSum === undefined) {
        const repDebtPayments = debtList.filter(p => p.date === rep.date);
        debtPaymentsSum = repDebtPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      }
      
      const net = rep.total + debtPaymentsSum - withdrawals;

      card.innerHTML = `
        <div class="arch-header">
          <span class="arch-date">📅 ${rep.date}</span>
          <span class="badge">مغلقة</span>
        </div>
        <div class="arch-details">
          <div class="arch-row">
            <span>مبيعات اليوم:</span>
            <strong>${rep.total ? rep.total.toFixed(2) : '0.00'} ج.م</strong>
          </div>
          <div class="arch-row">
            <span>تحصيل الديون:</span>
            <strong style="color: #a855f7;">${debtPaymentsSum.toFixed(2)} ج.م</strong>
          </div>
          <div class="arch-row">
            <span>سحوبات الصندوق:</span>
            <strong style="color: var(--danger);">${withdrawals.toFixed(2)} ج.م</strong>
          </div>
          <div class="arch-row">
            <span>صافي الخزينة الفعلي:</span>
            <strong style="color: var(--success);">${net.toFixed(2)} ج.م</strong>
          </div>
          <div class="arch-row" style="font-size: 11px; margin-top: 6px; border-top: 1px dashed var(--border-glass); padding-top: 6px; color: var(--text-muted);">
            <span>أغلق بواسطة: ${rep.closedBy || 'النظام'}</span>
          </div>
        </div>
      `;

      card.addEventListener('click', () => showReportDetails(rep));
      reportsContainer.appendChild(card);
    });
  }
}

// === Render Inventory table with Search filter ===
function renderInventoryTable() {
  const searchQuery = document.getElementById('inventory-search').value.toLowerCase().trim();
  const tbody = document.getElementById('inventory-table-body');
  tbody.innerHTML = '';

  const productsList = storeData.products ? Object.values(storeData.products).filter(p => p !== null && p !== undefined) : [];

  const filtered = productsList.filter(p => {
    return p && (p.name.toLowerCase().includes(searchQuery) || 
           (p.category && p.category.toLowerCase().includes(searchQuery)));
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center">لا توجد منتجات مطابقة للبحث أو المخزن فارغ.</td></tr>`;
    return;
  }

  // Sort by category first, then name
  filtered.sort((a, b) => {
    if (a.category !== b.category) {
      return (a.category || '').localeCompare(b.category || '');
    }
    return a.name.localeCompare(b.name);
  });

  filtered.forEach(p => {
    const qty = p.quantity || 0;
    let badgeClass = 'ok';
    let statusText = 'متوفر';
    
    if (qty === 0) {
      badgeClass = 'empty';
      statusText = 'نفذ';
    } else if (qty <= 10) {
      badgeClass = 'low';
      statusText = 'منخفض';
    }

    const row = document.createElement('tr');
    row.innerHTML = `
      <td><strong>${p.name}</strong></td>
      <td><span style="color: var(--text-secondary); font-size: 12px;">${p.category || 'غير مصنف'}</span></td>
      <td><strong>${qty}</strong></td>
      <td><span class="stock-badge ${badgeClass}">${statusText}</span></td>
    `;
    tbody.appendChild(row);
  });
}

// === Expand Invoice details in Modal ===
function showInvoiceDetails(inv) {
  const modal = document.getElementById('invoice-modal');
  const body = document.getElementById('invoice-modal-body');
  
  let itemsHtml = '';
  if (inv.items) {
    const invItems = (Array.isArray(inv.items) ? inv.items : Object.values(inv.items)).filter(item => item !== null && item !== undefined);
    invItems.forEach(item => {
      const price = item.price || 0;
      const qty = item.quantity || 0;
      const sub = price * qty;
      itemsHtml += `
        <tr>
          <td>${item.name || ''}</td>
          <td>${qty}</td>
          <td>${price.toFixed(2)} ج.م</td>
          <td style="font-weight: 700; color: var(--secondary);">${sub.toFixed(2)} ج.م</td>
        </tr>
      `;
    });
  }

  const changeText = (inv.paymentType === 'cash') ? 'المدفوع نقداً' : 'المتبقي (آجل)';

  body.innerHTML = `
    <div class="bill-container">
      <div class="bill-header">
        <img src="aaes.png" alt="Logo" class="bill-logo">
        <h4>فاتورة مبيعات مرحلة</h4>
        <small>${inv.invoiceId}</small>
      </div>
      <div class="bill-details">
        <div class="bill-row"><span>التاريخ والوقت:</span><span>${inv.date} ${inv.time || ''}</span></div>
        <div class="bill-row"><span>الكاشير:</span><span>👤 ${inv.cashier || 'المدير العام'}</span></div>
        <div class="bill-row"><span>العميل:</span><span>${inv.customerName || 'عميل نقدي'}</span></div>
        ${inv.customerMobile ? `<div class="bill-row"><span>هاتف العميل:</span><span>${inv.customerMobile}</span></div>` : ''}
      </div>
      <table class="bill-items-table">
        <thead>
          <tr>
            <th>الصنف</th>
            <th>الكمية</th>
            <th>السعر</th>
            <th>الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml || '<tr><td colspan="4" class="text-center">لا توجد أصناف</td></tr>'}
        </tbody>
      </table>
      <div class="bill-footer">
        <div class="bill-row">
          <span>طريقة الدفع:</span>
          <span class="payment-badge ${inv.paymentType === 'cash' ? 'cash' : 'deferred'}">${inv.paymentType === 'cash' ? 'نقدي' : 'آجل'}</span>
        </div>
        <div class="bill-row">
          <span>${changeText}:</span>
          <strong>${inv.paidAmount ? inv.paidAmount.toFixed(2) : (inv.total || 0).toFixed(2)} ج.م</strong>
        </div>
        ${inv.remainingAmount ? `<div class="bill-row"><span>المتبقي بالذمة:</span><strong>${inv.remainingAmount.toFixed(2)} ج.م</strong></div>` : ''}
        <div class="bill-total-row">
          <span>إجمالي الفاتورة:</span>
          <span>${inv.total ? inv.total.toFixed(2) : '0.00'} ج.م</span>
        </div>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');
}

// === Expand Archive Report details in Modal ===
function showReportDetails(rep) {
  const modal = document.getElementById('report-modal');
  const body = document.getElementById('report-modal-body');

  let salesHtml = '';
  const repSales = rep.sales ? (Array.isArray(rep.sales) ? rep.sales : Object.values(rep.sales)).filter(inv => inv !== null && inv !== undefined) : [];
  if (repSales.length > 0) {
    repSales.forEach(inv => {
      salesHtml += `
        <div class="invoice-item" style="background: rgba(255, 255, 255, 0.01); margin-bottom: 8px; cursor: default;">
          <div class="inv-meta-row">
            <span class="inv-id">${inv.invoiceId}</span>
            <span>⏱️ ${inv.time || ''}</span>
          </div>
          <div class="inv-main-row">
            <div class="inv-summary">
              <span class="inv-cashier" style="font-size: 13px;">👤 ${inv.cashier || 'المدير'}</span>
              <span class="inv-details-summary">${inv.items ? (Array.isArray(inv.items) ? inv.items : Object.values(inv.items)).filter(item => item !== null).length : 0} أصناف <span class="payment-badge ${inv.paymentType === 'cash' ? 'cash' : 'deferred'}">${inv.paymentType === 'cash' ? 'نقدي' : 'آجل'}</span></span>
            </div>
            <div class="inv-total" style="font-size: 15px;">${inv.total ? inv.total.toFixed(2) : '0.00'} ج.م</div>
          </div>
        </div>
      `;
    });
  } else {
    salesHtml = '<div class="loading-placeholder" style="padding: 10px;">لا توجد فواتير مسجلة في هذا التقرير.</div>';
  }

  let withdrawalsHtml = '';
  const repWithdrawals = rep.withdrawals ? (Array.isArray(rep.withdrawals) ? rep.withdrawals : Object.values(rep.withdrawals)).filter(w => w !== null && w !== undefined) : [];
  if (repWithdrawals.length > 0) {
    repWithdrawals.forEach(w => {
      withdrawalsHtml += `
        <div class="withdrawal-item" style="padding: 10px; margin-bottom: 6px;">
          <div>
            <div class="with-desc" style="font-size: 12px;">💸 ${w.description || 'سحب نقدي'}</div>
            <div class="with-meta" style="font-size: 10px;">👤 ${w.createdBy || w.cashier || 'المدير'} | ⏱️ ${w.time || ''}</div>
          </div>
          <div class="with-amount" style="font-size: 14px;">-${Number(w.amount).toFixed(2)} ج.م</div>
        </div>
      `;
    });
  } else {
    withdrawalsHtml = '<div class="loading-placeholder" style="padding: 10px;">لا توجد سحوبات نقدية في هذا التقرير.</div>';
  }

  const withdrawalsSum = rep.totalWithdrawals || 0;
  
  // Fallback calculation for debt payments details
  const debtList = storeData.debtPayments ? Object.values(storeData.debtPayments).filter(p => p !== null && p !== undefined) : [];
  const repDebtPayments = rep.debtPayments 
    ? (Array.isArray(rep.debtPayments) ? rep.debtPayments : Object.values(rep.debtPayments)).filter(p => p !== null && p !== undefined) 
    : debtList.filter(p => p && p.date === rep.date);
    
  const debtPaymentsSum = rep.totalDebtPayments !== undefined 
    ? rep.totalDebtPayments 
    : repDebtPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    
  const net = rep.total + debtPaymentsSum - withdrawalsSum;

  let debtPaymentsHtml = '';
  if (repDebtPayments && repDebtPayments.length > 0) {
    repDebtPayments.forEach(p => {
      debtPaymentsHtml += `
        <div class="withdrawal-item" style="padding: 10px; margin-bottom: 6px; border-color: rgba(168, 85, 247, 0.15);">
          <div>
            <div class="with-desc" style="font-size: 12px;">👤 ${p.customerName || 'عميل'}</div>
            <div class="with-meta" style="font-size: 10px;">⏱️ ${p.time || ''}</div>
          </div>
          <div class="with-amount" style="font-size: 14px; color: var(--success);">+${Number(p.amount).toFixed(2)} ج.م</div>
        </div>
      `;
    });
  } else {
    debtPaymentsHtml = '<div class="loading-placeholder" style="padding: 10px;">لا توجد عمليات تحصيل ديون.</div>';
  }

  body.innerHTML = `
    <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 15px; margin-bottom: 20px;">
      <div class="stat-card" style="padding: 12px 15px; background: rgba(0,0,0,0.15)">
        <div class="stat-header" style="margin-bottom: 5px; font-size: 11px;">إجمالي المبيعات (النقدي)</div>
        <div class="stat-value" style="font-size: 16px; color: var(--secondary);">${rep.total ? rep.total.toFixed(2) : '0.00'} ج.م</div>
      </div>
      <div class="stat-card" style="padding: 12px 15px; background: rgba(0,0,0,0.15)">
        <div class="stat-header" style="margin-bottom: 5px; font-size: 11px;">تحصيل الديون والآجل</div>
        <div class="stat-value" style="font-size: 16px; color: #a855f7;">${debtPaymentsSum.toFixed(2)} ج.م</div>
      </div>
      <div class="stat-card" style="padding: 12px 15px; background: rgba(0,0,0,0.15)">
        <div class="stat-header" style="margin-bottom: 5px; font-size: 11px;">إجمالي السحوبات</div>
        <div class="stat-value" style="font-size: 16px; color: var(--danger);">${withdrawalsSum.toFixed(2)} ج.م</div>
      </div>
      <div class="stat-card" style="padding: 12px 15px; background: rgba(0,0,0,0.15)">
        <div class="stat-header" style="margin-bottom: 5px; font-size: 11px;">صافي الخزينة الفعلي</div>
        <div class="stat-value" style="font-size: 16px; color: var(--success);">${net.toFixed(2)} ج.م</div>
      </div>
    </div>
    
    <div style="font-size: 13px; color: var(--text-secondary); margin-bottom: 20px; line-height: 1.8;">
      <strong>ملاحظات الإغلاق:</strong> ${rep.notes || 'لا توجد ملاحظات.'}<br>
      <strong>أغلق بواسطة:</strong> ${rep.closedBy || 'المدير'} في تمام الساعة: ${rep.closedAt || 'غير متوفر'}
    </div>
    
    <div style="display: grid; grid-template-columns: 1.2fr 0.9fr 0.9fr; gap: 20px;">
      <div>
        <h4 style="font-size: 14px; font-weight: 800; margin-bottom: 10px;">فواتير المبيعات اليومية (${rep.itemsCount || 0})</h4>
        <div style="max-height: 250px; overflow-y: auto; padding-left: 5px;">
          ${salesHtml}
        </div>
      </div>
      <div>
        <h4 style="font-size: 14px; font-weight: 800; margin-bottom: 10px;">تحصيل الديون والآجل</h4>
        <div style="max-height: 250px; overflow-y: auto; padding-left: 5px;">
          ${debtPaymentsHtml}
        </div>
      </div>
      <div>
        <h4 style="font-size: 14px; font-weight: 800; margin-bottom: 10px;">سحوبات الصندوق اليومية</h4>
        <div style="max-height: 250px; overflow-y: auto;">
          ${withdrawalsHtml}
        </div>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');
}

// === Bind Navigation Actions (Connect / Verification) ===
async function initVerificationFlow() {
  await loadConfig();
  
  const urlSerial = getSerialFromUrl();
  const localSerial = localStorage.getItem('elite_reports_serial');
  
  currentSerial = urlSerial || localSerial || '';
  
  if (currentSerial) {
    cleanSerial = sanitizeSerial(currentSerial);
    tryConnection();
  } else {
    // Show serial overlay
    document.getElementById('serial-overlay').classList.remove('fade-out');
  }
}

// Try connecting to database using sanitized serial key
async function tryConnection() {
  const overlay = document.getElementById('serial-overlay');
  const dashboard = document.getElementById('dashboard-container');
  const errContainer = document.getElementById('serial-error');
  
  errContainer.classList.add('hidden');

  try {
    const base = appConfig.databaseUrl.replace(/\/$/, '');
    const checkUrl = `${base}/licenses/${cleanSerial}.json` + (appConfig.apiKey ? `?auth=${appConfig.apiKey}` : '');
    
    const res = await fetch(checkUrl);
    if (!res.ok) {
      throw new Error(`تعذر الاتصال بقاعدة البيانات. (رمز: ${res.status})`);
    }
    const data = await res.json();
    if (!data) {
      throw new Error('سيريال لوحة التحكم هذا غير مسجل أو منتهي الصلاحية!');
    }
    
    // Save locally
    localStorage.setItem('elite_reports_serial', currentSerial);
    storeData = data;
    
    // Smooth transition
    overlay.classList.add('fade-out');
    dashboard.classList.remove('hidden');
    
    showToast('تم الاتصال والمزامنة بنجاح! 📡', 'success');
    renderDashboard();
    updateConnectionStatus('online');
    
    // Start auto sync interval (refresh every 15 seconds)
    startAutoSync();
    checkWebsiteUpdates();
  } catch (err) {
    console.error(err);
    errContainer.textContent = err.message;
    errContainer.classList.remove('hidden');
    overlay.classList.remove('fade-out');
    dashboard.classList.add('hidden');
    localStorage.removeItem('elite_reports_serial');
    updateConnectionStatus('failed');
  }
}

// === Auto-sync timer ===
function startAutoSync() {
  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(() => {
    fetchStoreData();
  }, 15000); // 15 seconds
}

// === Event Listeners Setup ===
function setupEvents() {
  // Serial Form submit
  document.getElementById('serial-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inputVal = document.getElementById('serial-input').value.trim();
    if (inputVal) {
      currentSerial = inputVal;
      cleanSerial = sanitizeSerial(inputVal);
      tryConnection();
    }
  });

  // Manual Refresh button
  const refreshBtn = document.getElementById('refresh-btn');
  refreshBtn.addEventListener('click', async () => {
    refreshBtn.classList.add('spinning');
    showToast('جاري مزامنة وتحديث التقارير الآن...', 'info');
    await fetchStoreData();
    setTimeout(() => {
      refreshBtn.classList.remove('spinning');
    }, 600);
  });

  // Logout button
  document.getElementById('logout-btn').addEventListener('click', () => {
    if (confirm('هل أنت متأكد من رغبتك في الخروج وتغيير سيريال لوحة التحكم؟')) {
      if (syncInterval) clearInterval(syncInterval);
      localStorage.removeItem('elite_reports_serial');
      // Clear URL parameter so it doesn't auto-log in
      window.history.pushState({}, document.title, window.location.pathname);
      window.location.reload();
    }
  });

  // Inventory Search trigger
  document.getElementById('inventory-search').addEventListener('input', renderInventoryTable);

  // Switch tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      
      e.target.classList.add('active');
      const targetTab = e.target.getAttribute('data-tab');
      document.getElementById(targetTab).classList.add('active');
    });
  });

  // Close Invoice modal
  document.getElementById('btn-close-invoice-modal').addEventListener('click', () => {
    document.getElementById('invoice-modal').classList.add('hidden');
  });
  
  // Close Report modal
  document.getElementById('btn-close-report-modal').addEventListener('click', () => {
    document.getElementById('report-modal').classList.add('hidden');
  });

  // Close modals clicking overlay
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        overlay.classList.add('hidden');
      }
    });
  });
}

// === Start Application ===
window.addEventListener('DOMContentLoaded', () => {
  setupEvents();
  initVerificationFlow();
});
