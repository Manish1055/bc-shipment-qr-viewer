const express = require('express');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || '';
const DATA_FILE = path.join(__dirname, 'shipments.json');

app.use(express.json({ limit: '5mb' }));

let useMongo = false;

// MongoDB Schema for permanent storage (never expires automatically)
const shipmentSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    shipmentNo: { type: String, index: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true }
  },
  { timestamps: true }
);

const ShipmentDoc = mongoose.model('Shipment', shipmentSchema);

// Local JSON fallback helpers
function ensureDataFile() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({}, null, 2), 'utf8');
  }
}

function readLocalStore() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (err) {
    console.error('Error reading shipments.json:', err);
    return {};
  }
}

function writeLocalStore(store) {
  ensureDataFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
}

async function saveShipmentRecord(token, payload) {
  if (useMongo) {
    await ShipmentDoc.findOneAndUpdate(
      { token },
      {
        token,
        shipmentNo: payload.shipmentNo || '',
        data: payload
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return;
  }

  const store = readLocalStore();
  store[token] = payload;
  writeLocalStore(store);
}

async function getShipmentRecord(token) {
  if (!token) return null;

  if (useMongo) {
    const doc = await ShipmentDoc.findOne({ token }).lean();
    return doc ? doc.data : null;
  }

  const store = readLocalStore();
  return store[token] || null;
}

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/health', async (req, res) => {
  res.status(200).json({
    status: 'ok',
    storage: useMongo ? 'mongodb' : 'local-json',
    timestamp: new Date().toISOString()
  });
});

app.post('/api/shipments', async (req, res) => {
  try {
    const payload = req.body || {};
    const token = String(payload.token || '').trim();

    if (!token) {
      return res.status(400).json({ error: 'Token is required.' });
    }

    const record = {
      ...payload,
      token,
      receivedAt: new Date().toISOString()
    };

    await saveShipmentRecord(token, record);
    return res.status(200).json({ ok: true, token, shipmentNo: record.shipmentNo || '' });
  } catch (err) {
    console.error('Error saving shipment:', err);
    return res.status(500).json({ error: 'Failed to save shipment snapshot.' });
  }
});

app.get('/shipment-view', async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    const s = await getShipmentRecord(token);

    if (!s) {
      return res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Shipment QR Not Found</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f3f5f8;
      color: #1f2937;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 16px;
      overflow-x: hidden;
    }
    .card {
      background: #ffffff;
      border-radius: 12px;
      padding: 28px 24px;
      max-width: 420px;
      width: 100%;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
      text-align: center;
    }
    h1 { margin: 0 0 10px; font-size: 20px; color: #111827; }
    p { margin: 0; color: #6b7280; font-size: 14px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Invalid or Expired Shipment QR</h1>
    <p>Shipment details not found for this QR code.</p>
  </div>
</body>
</html>`);
    }

    const lines = Array.isArray(s.lines) ? s.lines : [];
    const lineRowsHtml = lines.length
      ? lines
          .map(
            (ln) => `
          <tr>
            <td>${escapeHtml(ln.lineNo)}</td>
            <td>${escapeHtml(ln.type)}</td>
            <td><strong>${escapeHtml(ln.no)}</strong></td>
            <td>${escapeHtml(ln.description)}</td>
            <td>${escapeHtml(ln.locationCode)}</td>
            <td>${escapeHtml(ln.binCode)}</td>
            <td class="num">${escapeHtml(ln.quantity)}</td>
            <td>${escapeHtml(ln.uom)}</td>
            <td class="num">${escapeHtml(ln.quantityInvoiced)}</td>
            <td>${escapeHtml(ln.plannedDeliveryDate)}</td>
            <td>${escapeHtml(ln.plannedShipmentDate)}</td>
            <td>${escapeHtml(ln.shipmentDate)}</td>
            <td>${escapeHtml(ln.branchCode)}</td>
            <td>${escapeHtml(ln.departmentCode)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="14" class="empty-row">No shipment lines available.</td></tr>`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Posted Sales Shipment - ${escapeHtml(s.shipmentNo || '')}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      max-width: 100%;
      overflow-x: hidden;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f4f6f9;
      color: #1e293b;
    }
    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 16px;
    }
    .header-card {
      background: #0f172a;
      color: #ffffff;
      border-radius: 12px;
      padding: 18px 20px;
      margin-bottom: 16px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .header-card h1 {
      margin: 0 0 4px;
      font-size: 20px;
      font-weight: 700;
    }
    .header-card .sub {
      font-size: 13px;
      color: #cbd5e1;
    }
    .badge {
      background: #0284c7;
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 12px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    .panel {
      background: #ffffff;
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      min-width: 0;
    }
    .panel h2 {
      margin: 0 0 12px;
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 8px;
    }
    .kv-list {
      display: grid;
      grid-template-columns: 1fr;
      gap: 8px;
    }
    .kv {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 13px;
      padding: 4px 0;
      border-bottom: 1px dashed #f1f5f9;
    }
    .kv:last-child { border-bottom: none; }
    .k { color: #64748b; font-weight: 500; }
    .v { color: #0f172a; font-weight: 600; text-align: right; word-break: break-word; }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
      min-width: 960px;
    }
    th {
      background: #f8fafc;
      color: #334155;
      font-weight: 700;
      text-align: left;
      padding: 10px;
      border-bottom: 1px solid #cbd5e1;
      white-space: nowrap;
    }
    td {
      padding: 9px 10px;
      border-bottom: 1px solid #eef2f6;
      color: #1e293b;
      vertical-align: top;
    }
    td.num, th.num { text-align: right; }
    .empty-row { text-align: center; color: #64748b; padding: 18px; }
    @media (max-width: 600px) {
      .container { padding: 12px; }
      .header-card { padding: 14px; }
      .header-card h1 { font-size: 18px; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header-card">
      <div>
        <h1>Shipment: ${escapeHtml(s.shipmentNo || '-')}</h1>
        <div class="sub">Read-Only Posted Sales Shipment Details</div>
      </div>
      <div class="badge">Verified QR Snapshot</div>
    </div>

    <div class="grid">
      <div class="panel">
        <h2>General Details</h2>
        <div class="kv-list">
          <div class="kv"><span class="k">Shipment No.</span><span class="v">${escapeHtml(s.shipmentNo)}</span></div>
          <div class="kv"><span class="k">Customer Name</span><span class="v">${escapeHtml(s.customerName)}</span></div>
          <div class="kv"><span class="k">Contact</span><span class="v">${escapeHtml(s.contact)}</span></div>
          <div class="kv"><span class="k">Posting Date</span><span class="v">${escapeHtml(s.postingDate)}</span></div>
          <div class="kv"><span class="k">Order No.</span><span class="v">${escapeHtml(s.orderNo)}</span></div>
          <div class="kv"><span class="k">External Doc. No.</span><span class="v">${escapeHtml(s.externalDocNo)}</span></div>
        </div>
      </div>

      <div class="panel">
        <h2>Shipping &amp; Transport</h2>
        <div class="kv-list">
          <div class="kv"><span class="k">Ship-to Code</span><span class="v">${escapeHtml(s.shipToCode)}</span></div>
          <div class="kv"><span class="k">Ship-to Name</span><span class="v">${escapeHtml(s.shipToName)}</span></div>
          <div class="kv"><span class="k">Address</span><span class="v">${escapeHtml(s.shipToAddress)}</span></div>
          <div class="kv"><span class="k">Address 2</span><span class="v">${escapeHtml(s.shipToAddress2)}</span></div>
          <div class="kv"><span class="k">City / Post Code</span><span class="v">${escapeHtml(s.shipToCity)} ${escapeHtml(s.shipToPostCode)}</span></div>
          <div class="kv"><span class="k">Country/Region</span><span class="v">${escapeHtml(s.shipToCountryCode)}</span></div>
          <div class="kv"><span class="k">Phone / Contact</span><span class="v">${escapeHtml(s.shipToPhoneNo)} / ${escapeHtml(s.shipToContact)}</span></div>
          <div class="kv"><span class="k">Location Code</span><span class="v">${escapeHtml(s.locationCode)}</span></div>
          <div class="kv"><span class="k">Shipment Method</span><span class="v">${escapeHtml(s.shipmentMethodCode)}</span></div>
          <div class="kv"><span class="k">Shipment Date</span><span class="v">${escapeHtml(s.shipmentDate)}</span></div>
          <div class="kv"><span class="k">Vehicle No.</span><span class="v">${escapeHtml(s.vehicleNo)}</span></div>
          <div class="kv"><span class="k">Vehicle Type</span><span class="v">${escapeHtml(s.vehicleType)}</span></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2>Shipment Lines (${lines.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Line No.</th>
              <th>Type</th>
              <th>No.</th>
              <th>Description</th>
              <th>Location</th>
              <th>Bin</th>
              <th class="num">Qty</th>
              <th>UOM</th>
              <th class="num">Qty Invoiced</th>
              <th>Planned Delivery</th>
              <th>Planned Shipment</th>
              <th>Shipment Date</th>
              <th>Branch (Dim 1)</th>
              <th>Dept (Dim 2)</th>
            </tr>
          </thead>
          <tbody>
            ${lineRowsHtml}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</body>
</html>`;

    return res.status(200).send(html);
  } catch (err) {
    console.error('Error rendering shipment view:', err);
    return res.status(500).send('Internal Server Error');
  }
});

async function startServer() {
  if (MONGODB_URI) {
    try {
      await mongoose.connect(MONGODB_URI);
      useMongo = true;
      console.log('Connected to MongoDB permanent store.');
    } catch (err) {
      console.error('MongoDB connection failed, falling back to local JSON:', err.message);
      useMongo = false;
    }
  } else {
    console.log('MONGODB_URI not set; using local shipments.json store.');
  }

  app.listen(PORT, () => {
    console.log(`Shipment QR Viewer running on port ${PORT}`);
  });
}

startServer();