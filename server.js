const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'shipments.json');

app.use(express.json({ limit: '5mb' }));

function loadStore() {
  if (!fs.existsSync(DATA_FILE)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveStore(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCard(label, value, fullWidth = false) {
  const displayVal = value && String(value).trim() !== '' ? escapeHtml(value) : '-';
  return `
    <div class="meta-card${fullWidth ? ' span-full' : ''}">
      <div class="meta-label">${escapeHtml(label)}</div>
      <div class="meta-val">${displayVal}</div>
    </div>
  `;
}

// Health check route for hosting platforms (e.g. Render)
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// BC yahan POST karke shipment ka read-only data + token save karega
app.post('/api/shipments', (req, res) => {
  const payload = req.body;
  if (!payload || !payload.token || !payload.shipmentNo) {
    return res.status(400).json({ error: 'token and shipmentNo are required' });
  }

  const store = loadStore();
  store[payload.token] = {
    ...payload,
    updatedAt: new Date().toISOString()
  };
  saveStore(store);

  return res.status(200).json({ ok: true, token: payload.token });
});

// QR scan hone par non-BC user ka phone/browser is URL par khulega
app.get('/shipment-view', (req, res) => {
  const token = String(req.query.token || '').trim();
  const store = loadStore();
  const shipment = token ? store[token] : null;

  if (!shipment) {
    return res.status(404).send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Shipment Not Found</title>
        <style>
          *, *::before, *::after { box-sizing: border-box; }
          html, body { margin: 0; padding: 16px; max-width: 100%; overflow-x: hidden; font-family: Arial, sans-serif; background: #f3f4f6; color: #111827; }
          .box { width: 100%; max-width: 520px; margin: 40px auto; background: #fff; padding: 24px; border-radius: 10px; border: 1px solid #e5e7eb; }
        </style>
      </head>
      <body>
        <div class="box">
          <h3>Invalid or Expired Shipment QR</h3>
          <p>Shipment details not found for this QR code.</p>
        </div>
      </body>
      </html>
    `);
  }

  const lines = Array.isArray(shipment.lines) ? shipment.lines : [];
  const totalQty = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const totalInvoicedQty = lines.reduce((sum, l) => sum + (Number(l.quantityInvoiced) || 0), 0);

  const addressParts = [
    shipment.shipToAddress,
    shipment.shipToAddress2,
    shipment.shipToCity,
    shipment.shipToPostCode,
    shipment.shipToCountryCode
  ].filter((v) => v && String(v).trim() !== '');

  const rowsHtml = lines.length
    ? lines
        .map(
          (line, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><span class="badge">${escapeHtml(line.type || 'Item')}</span></td>
            <td><strong>${escapeHtml(line.no || '-')}</strong></td>
            <td>${escapeHtml(line.description || '-')}</td>
            <td>${escapeHtml(line.locationCode || '-')}</td>
            <td>${escapeHtml(line.binCode || '-')}</td>
            <td style="text-align:right;"><strong>${escapeHtml(line.quantity ?? 0)}</strong></td>
            <td>${escapeHtml(line.uom || '-')}</td>
            <td style="text-align:right;">${escapeHtml(line.quantityInvoiced ?? 0)}</td>
            <td>${escapeHtml(line.plannedDeliveryDate || '-')}</td>
            <td>${escapeHtml(line.plannedShipmentDate || '-')}</td>
            <td>${escapeHtml(line.shipmentDate || '-')}</td>
            <td>${escapeHtml(line.branchCode || '-')}</td>
            <td>${escapeHtml(line.departmentCode || '-')}</td>
          </tr>
        `
        )
        .join('')
    : `<tr><td colspan="14" style="text-align:center; padding: 16px;">No lines found</td></tr>`;

  return res.status(200).send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Posted Sales Shipment - ${escapeHtml(shipment.shipmentNo)}</title>
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        html, body {
          margin: 0;
          padding: 0;
          width: 100%;
          max-width: 100%;
          overflow-x: hidden;
          font-family: "Segoe UI", Arial, sans-serif;
          background: #eef2f0;
          color: #1f2937;
        }
        .page-wrap {
          width: 100%;
          padding: 12px;
        }
        .container {
          width: 100%;
          max-width: 1180px;
          margin: 0 auto;
          background: #ffffff;
          border: 1px solid #d1d5db;
          border-radius: 10px;
          overflow: hidden;
          box-shadow: 0 4px 14px rgba(0,0,0,0.05);
        }
        .header-bar {
          background: linear-gradient(135deg, #14532d, #1b5e20);
          color: #ffffff;
          padding: 16px 18px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
        }
        .header-bar h2 {
          margin: 0;
          font-size: 18px;
          overflow-wrap: anywhere;
        }
        .pill {
          background: rgba(255,255,255,0.18);
          padding: 5px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.4px;
          white-space: nowrap;
        }
        .section {
          padding: 14px 16px;
          width: 100%;
          border-bottom: 1px solid #e5e7eb;
        }
        .section:last-of-type {
          border-bottom: none;
        }
        .sec-title {
          margin: 0 0 10px 0;
          font-size: 14px;
          font-weight: 700;
          color: #14532d;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .grid-meta {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
          gap: 10px;
        }
        .meta-card {
          background: #f9fafb;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 9px 11px;
          min-width: 0;
        }
        .span-full {
          grid-column: 1 / -1;
        }
        .meta-label {
          font-size: 11px;
          text-transform: uppercase;
          color: #6b7280;
          margin-bottom: 3px;
        }
        .meta-val {
          font-size: 13px;
          font-weight: 600;
          color: #111827;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        .stats-row {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
          margin-bottom: 12px;
        }
        .stat-chip {
          background: #edf7f0;
          border: 1px solid #bbf7d0;
          color: #14532d;
          padding: 6px 12px;
          border-radius: 6px;
          font-size: 13px;
          font-weight: 600;
        }
        .table-wrap {
          width: 100%;
          max-width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
        }
        th, td {
          border: 1px solid #e5e7eb;
          padding: 8px;
          font-size: 12px;
          text-align: left;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        th {
          background: #14532d;
          color: #ffffff;
          font-weight: 600;
          white-space: nowrap;
        }
        tr:nth-child(even) td { background: #f9fafb; }
        .badge {
          background: #e5e7eb;
          color: #374151;
          padding: 2px 6px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
        }
        .footer-bar {
          padding: 12px 16px;
          background: #f9fafb;
          border-top: 1px solid #e5e7eb;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          font-size: 12px;
          color: #6b7280;
        }
        .print-btn {
          padding: 8px 16px;
          background: #14532d;
          color: #ffffff;
          border: none;
          border-radius: 6px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        @media print {
          html, body { background: #ffffff; overflow: visible; }
          .page-wrap { padding: 0; }
          .container { box-shadow: none; border: none; max-width: 100%; }
          .table-wrap { overflow: visible; border: none; }
          .print-btn { display: none; }
        }
      </style>
    </head>
    <body>
      <div class="page-wrap">
        <div class="container">
          <div class="header-bar">
            <h2>Posted Sales Shipment</h2>
            <span class="pill">READ-ONLY</span>
          </div>

          <div class="section">
            <h3 class="sec-title">General</h3>
            <div class="grid-meta">
              ${renderCard('No.', shipment.shipmentNo)}
              ${renderCard('Customer', shipment.customerName || shipment.shipToName)}
              ${renderCard('Contact', shipment.contact || shipment.shipToContact)}
              ${renderCard('Posting Date', shipment.postingDate)}
              ${renderCard('Order No.', shipment.orderNo)}
              ${renderCard('External Doc. No.', shipment.externalDocNo)}
            </div>
          </div>

          <div class="section">
            <h3 class="sec-title">Shipping &amp; Transport</h3>
            <div class="grid-meta">
              ${renderCard('Ship-to Code', shipment.shipToCode)}
              ${renderCard('Name', shipment.shipToName)}
              ${renderCard('Address', shipment.shipToAddress)}
              ${renderCard('Address 2', shipment.shipToAddress2)}
              ${renderCard('City', shipment.shipToCity)}
              ${renderCard('Post Code', shipment.shipToPostCode)}
              ${renderCard('Country/Region', shipment.shipToCountryCode)}
              ${renderCard('Phone No.', shipment.shipToPhoneNo)}
              ${renderCard('Contact', shipment.shipToContact)}
              ${renderCard('Location Code', shipment.locationCode)}
              ${renderCard('Shipment Method', shipment.shipmentMethodCode)}
              ${renderCard('Shipment Date', shipment.shipmentDate)}
              ${renderCard('Vehicle No.', shipment.vehicleNo)}
              ${renderCard('Vehicle Type', shipment.vehicleType)}
              ${renderCard('Full Shipping Address', addressParts.join(', '), true)}
            </div>
          </div>

          <div class="section">
            <h3 class="sec-title">Lines</h3>
            <div class="stats-row">
              <div class="stat-chip">Total Lines: ${lines.length}</div>
              <div class="stat-chip">Total Quantity: ${totalQty}</div>
              <div class="stat-chip">Total Invoiced Qty: ${totalInvoicedQty}</div>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Type</th>
                    <th>No.</th>
                    <th>Description</th>
                    <th>Location Code</th>
                    <th>Bin</th>
                    <th style="text-align:right;">Quantity</th>
                    <th>UOM</th>
                    <th style="text-align:right;">Qty. Invoiced</th>
                    <th>Planned Delivery Date</th>
                    <th>Planned Shipment Date</th>
                    <th>Shipment Date</th>
                    <th>Branch Code</th>
                    <th>Department Code</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml}
                </tbody>
              </table>
            </div>
          </div>

          <div class="footer-bar">
            <span>Read-Only Shipment View</span>
            <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
          </div>
        </div>
      </div>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log(`Shipment QR Viewer running on port ${PORT}`);
});