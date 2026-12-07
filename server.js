const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;
const DATA_FILE = path.join(__dirname, 'shipments.json');

// Demo Edit ID / Password (Render Environment Variables mein set kar sakte hain)
const DEMO_EDIT_USER = process.env.ITEM_DEMO_USER || 'admin';
const DEMO_EDIT_PASS = process.env.ITEM_DEMO_PASS || '1234';

// Business Central API Config (Render Environment Variables mein set kar sakte hain)
// Example URL: https://api.businesscentral.dynamics.com/v2.0/5a8e11f9-d5b7-4c56-818f-7a74f2ad4b56/UAT_NTNBAWAL_20JAN26/api/s3infotech/demo/v1.0
const BC_API_BASE_URL = (process.env.BC_API_BASE_URL || '').replace(/\/+$/, '');
const BC_COMPANY_ID = process.env.BC_COMPANY_ID || '';
const BC_AUTH_HEADER = process.env.BC_AUTH_HEADER || ''; // e.g. "Bearer <token>" ya "Basic <base64>"

app.use(express.json({ limit: '5mb' }));

// ==========================================
// EXISTING SHIPMENT QR STORAGE (INTACT)
// ==========================================
const shipmentSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    shipmentNo: { type: String, required: true, index: true },
    customerName: String,
    contact: String,
    postingDate: String,
    orderNo: String,
    externalDocNo: String,
    shipToCode: String,
    shipToName: String,
    shipToAddress: String,
    shipToAddress2: String,
    shipToCity: String,
    shipToPostCode: String,
    shipToCountryCode: String,
    shipToPhoneNo: String,
    shipToContact: String,
    locationCode: String,
    shipmentMethodCode: String,
    shipmentDate: String,
    vehicleNo: String,
    vehicleType: String,
    lines: { type: Array, default: [] },
    createdAt: { type: Date, default: Date.now }
  },
  { collection: 'shipments' }
);

const ShipmentModel = mongoose.model('Shipment', shipmentSchema);

// Item Demo local/Mongo cache schema (optional snapshot)
const itemDemoSchema = new mongoose.Schema(
  {
    itemNo: { type: String, required: true, unique: true, index: true },
    description: String,
    unitPrice: Number,
    unitCost: Number,
    baseUnitOfMeasure: String,
    blocked: Boolean,
    lastUpdatedBy: String,
    updatedAt: { type: Date, default: Date.now }
  },
  { collection: 'item_demo_cache' }
);

const ItemDemoModel = mongoose.model('ItemDemo', itemDemoSchema);

let useMongo = false;

function readLocalShipments() {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.error('Error reading local shipments.json:', err.message);
    return {};
  }
}

function writeLocalShipments(dataObj) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(dataObj, null, 2), 'utf8');
  } catch (err) {
    console.error('Error writing local shipments.json:', err.message);
  }
}

async function saveShipmentRecord(payload) {
  if (useMongo) {
    await ShipmentModel.findOneAndUpdate(
      { token: payload.token },
      { $set: payload, $setOnInsert: { createdAt: new Date() } },
      { upsert: true, new: true }
    );
    return;
  }

  const all = readLocalShipments();
  all[payload.token] = {
    ...payload,
    createdAt: all[payload.token]?.createdAt || new Date().toISOString()
  };
  writeLocalShipments(all);
}

async function getShipmentByToken(token) {
  if (!token) return null;
  if (useMongo) {
    return await ShipmentModel.findOne({ token }).lean();
  }
  const all = readLocalShipments();
  return all[token] || null;
}

async function initDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log('MONGODB_URI not set. Using local JSON fallback.');
    return;
  }

  try {
    await mongoose.connect(uri, {
      dbName: process.env.MONGODB_DB_NAME || 'bc_shipment_qr'
    });
    useMongo = true;
    console.log('Connected to MongoDB permanent store.');
  } catch (err) {
    useMongo = false;
    console.error('MongoDB connection failed, using fallback:', err.message);
  }
}

function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==========================================
// EXISTING SHIPMENT QR ROUTES (INTACT)
// ==========================================
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    storage: useMongo ? 'mongodb' : 'local-json',
    itemDemoConfigured: Boolean(BC_API_BASE_URL && BC_COMPANY_ID && BC_AUTH_HEADER),
    timestamp: new Date().toISOString()
  });
});

app.post('/api/shipments', async (req, res) => {
  try {
    const body = req.body || {};
    const token = String(body.token || '').trim();
    const shipmentNo = String(body.shipmentNo || '').trim();

    if (!token || !shipmentNo) {
      return res.status(400).json({ error: 'token and shipmentNo are required' });
    }

    const record = {
      token,
      shipmentNo,
      customerName: body.customerName || '',
      contact: body.contact || '',
      postingDate: body.postingDate || '',
      orderNo: body.orderNo || '',
      externalDocNo: body.externalDocNo || '',
      shipToCode: body.shipToCode || '',
      shipToName: body.shipToName || '',
      shipToAddress: body.shipToAddress || '',
      shipToAddress2: body.shipToAddress2 || '',
      shipToCity: body.shipToCity || '',
      shipToPostCode: body.shipToPostCode || '',
      shipToCountryCode: body.shipToCountryCode || '',
      shipToPhoneNo: body.shipToPhoneNo || '',
      shipToContact: body.shipToContact || '',
      locationCode: body.locationCode || '',
      shipmentMethodCode: body.shipmentMethodCode || '',
      shipmentDate: body.shipmentDate || '',
      vehicleNo: body.vehicleNo || '',
      vehicleType: body.vehicleType || '',
      lines: Array.isArray(body.lines) ? body.lines : []
    };

    await saveShipmentRecord(record);
    return res.status(200).json({ ok: true, token, shipmentNo });
  } catch (err) {
    console.error('Error saving shipment snapshot:', err.message);
    return res.status(500).json({ error: 'Failed to save shipment snapshot' });
  }
});

app.get('/shipment-view', async (req, res) => {
  const token = String(req.query.token || '').trim();
  const data = await getShipmentByToken(token);

  if (!data) {
    return res.status(404).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Shipment Not Found</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 24px; background: #f4f6f9; color: #222; }
          .card { max-width: 520px; margin: 40px auto; background: #fff; padding: 24px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.08); }
          h2 { margin-top: 0; color: #b91c1c; }
        </style>
      </head>
      <body>
        <div class="card">
          <h2>Shipment Record Not Found</h2>
          <p>Invalid or missing shipment token.</p>
        </div>
      </body>
      </html>
    `);
  }

  const linesRows = (data.lines || [])
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.lineNo)}</td>
        <td>${escapeHtml(line.type)}</td>
        <td>${escapeHtml(line.no)}</td>
        <td>${escapeHtml(line.description)}</td>
        <td>${escapeHtml(line.locationCode)}</td>
        <td>${escapeHtml(line.binCode)}</td>
        <td style="text-align:right;">${escapeHtml(line.quantity)}</td>
        <td>${escapeHtml(line.uom)}</td>
        <td style="text-align:right;">${escapeHtml(line.quantityInvoiced)}</td>
        <td>${escapeHtml(line.shipmentDate)}</td>
      </tr>`
    )
    .join('');

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Posted Shipment - ${escapeHtml(data.shipmentNo)}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 0; padding: 16px; background: #f3f6fa; color: #1f2937; }
        .container { max-width: 980px; margin: 0 auto; background: #fff; padding: 20px; border-radius: 10px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
        .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e5e7eb; padding-bottom: 12px; margin-bottom: 18px; flex-wrap: wrap; gap: 8px; }
        .badge { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: bold; }
        h2 { margin: 0; font-size: 20px; }
        h3 { margin: 18px 0 10px; font-size: 15px; color: #111827; border-left: 4px solid #2563eb; padding-left: 8px; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
        .field { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; }
        .label { font-size: 11px; color: #6b7280; text-transform: uppercase; margin-bottom: 3px; }
        .value { font-size: 13px; font-weight: 600; color: #111827; word-break: break-word; }
        .table-wrap { overflow-x: auto; margin-top: 8px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #e5e7eb; padding: 7px 8px; text-align: left; }
        th { background: #eff6ff; color: #1e3a8a; font-weight: 700; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div>
            <h2>Posted Sales Shipment: ${escapeHtml(data.shipmentNo)}</h2>
          </div>
          <span class="badge">Permanent Read-Only View</span>
        </div>

        <h3>General</h3>
        <div class="grid">
          <div class="field"><div class="label">Shipment No.</div><div class="value">${escapeHtml(data.shipmentNo)}</div></div>
          <div class="field"><div class="label">Customer Name</div><div class="value">${escapeHtml(data.customerName)}</div></div>
          <div class="field"><div class="label">Contact</div><div class="value">${escapeHtml(data.contact)}</div></div>
          <div class="field"><div class="label">Posting Date</div><div class="value">${escapeHtml(data.postingDate)}</div></div>
          <div class="field"><div class="label">Order No.</div><div class="value">${escapeHtml(data.orderNo)}</div></div>
          <div class="field"><div class="label">External Document No.</div><div class="value">${escapeHtml(data.externalDocNo)}</div></div>
        </div>

        <h3>Shipping & Transport</h3>
        <div class="grid">
          <div class="field"><div class="label">Ship-to Code</div><div class="value">${escapeHtml(data.shipToCode)}</div></div>
          <div class="field"><div class="label">Ship-to Name</div><div class="value">${escapeHtml(data.shipToName)}</div></div>
          <div class="field"><div class="label">Ship-to Address</div><div class="value">${escapeHtml(data.shipToAddress)} ${escapeHtml(data.shipToAddress2)}</div></div>
          <div class="field"><div class="label">City / Post Code</div><div class="value">${escapeHtml(data.shipToCity)} ${escapeHtml(data.shipToPostCode)}</div></div>
          <div class="field"><div class="label">Country / Phone</div><div class="value">${escapeHtml(data.shipToCountryCode)} / ${escapeHtml(data.shipToPhoneNo)}</div></div>
          <div class="field"><div class="label">Ship-to Contact</div><div class="value">${escapeHtml(data.shipToContact)}</div></div>
          <div class="field"><div class="label">Location Code</div><div class="value">${escapeHtml(data.locationCode)}</div></div>
          <div class="field"><div class="label">Shipment Method</div><div class="value">${escapeHtml(data.shipmentMethodCode)}</div></div>
          <div class="field"><div class="label">Shipment Date</div><div class="value">${escapeHtml(data.shipmentDate)}</div></div>
          <div class="field"><div class="label">Vehicle No.</div><div class="value">${escapeHtml(data.vehicleNo)}</div></div>
          <div class="field"><div class="label">Vehicle Type</div><div class="value">${escapeHtml(data.vehicleType)}</div></div>
        </div>

        <h3>Shipment Lines</h3>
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
                <th>Qty</th>
                <th>UOM</th>
                <th>Qty Invoiced</th>
                <th>Shipment Date</th>
              </tr>
            </thead>
            <tbody>
              ${linesRows || '<tr><td colspan="10">No lines available</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </body>
    </html>
  `);
});

// ==========================================
// NEW DEMO: ITEM WEB VIEW & EDIT (WITH ID/PASS)
// ==========================================
function isValidDemoCredentials(userId, password) {
  return String(userId || '') === DEMO_EDIT_USER && String(password || '') === DEMO_EDIT_PASS;
}

function buildBcItemUrl(itemNo, systemId = '') {
  if (!BC_API_BASE_URL || !BC_COMPANY_ID) return null;
  const encodedItem = encodeURIComponent(String(itemNo).replace(/'/g, "''"));
  if (systemId) {
    return `${BC_API_BASE_URL}/companies(${BC_COMPANY_ID})/itemSync(${systemId})`;
  }
  return `${BC_API_BASE_URL}/companies(${BC_COMPANY_ID})/itemSync?$filter=no eq '${encodedItem}'`;
}

async function fetchItemFromBC(itemNo) {
  const url = buildBcItemUrl(itemNo);
  if (!url || !BC_AUTH_HEADER) {
    throw new Error('BC API configuration missing (BC_API_BASE_URL, BC_COMPANY_ID, BC_AUTH_HEADER).');
  }

  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: BC_AUTH_HEADER,
      Accept: 'application/json'
    }
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`BC GET failed (${resp.status}): ${errText}`);
  }

  const json = await resp.json();
  const rec = Array.isArray(json.value) ? json.value[0] : json;
  if (!rec) {
    return null;
  }

  return {
    systemId: rec.id || rec.systemId || '',
    etag: rec['@odata.etag'] || '*',
    itemNo: rec.no || itemNo,
    description: rec.description || '',
    unitPrice: Number(rec.unitPrice ?? 0),
    unitCost: Number(rec.unitCost ?? 0),
    baseUnitOfMeasure: rec.baseUnitOfMeasure || '',
    blocked: Boolean(rec.blocked)
  };
}

async function patchItemToBC(itemNo, updates) {
  const current = await fetchItemFromBC(itemNo);
  if (!current) {
    throw new Error(`Item ${itemNo} not found in Business Central.`);
  }

  const patchUrl = current.systemId
    ? `${BC_API_BASE_URL}/companies(${BC_COMPANY_ID})/itemSync(${current.systemId})`
    : `${BC_API_BASE_URL}/companies(${BC_COMPANY_ID})/itemSync?$filter=no eq '${encodeURIComponent(itemNo)}'`;

  const body = {
    description: String(updates.description ?? current.description),
    unitPrice: Number(updates.unitPrice ?? current.unitPrice),
    blocked: Boolean(updates.blocked ?? current.blocked)
  };

  const resp = await fetch(patchUrl, {
    method: 'PATCH',
    headers: {
      Authorization: BC_AUTH_HEADER,
      'Content-Type': 'application/json',
      'If-Match': current.etag || '*'
    },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`BC PATCH failed (${resp.status}): ${errText}`);
  }

  return await fetchItemFromBC(itemNo);
}

app.get('/api/items/:itemNo', async (req, res) => {
  try {
    const itemNo = String(req.params.itemNo || '').trim();
    if (!itemNo) return res.status(400).json({ error: 'itemNo is required' });

    const item = await fetchItemFromBC(itemNo);
    if (!item) return res.status(404).json({ error: `Item ${itemNo} not found in BC` });

    return res.json({ ok: true, item });
  } catch (err) {
    console.error('Error loading item from BC:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/items/:itemNo/update', async (req, res) => {
  try {
    const itemNo = String(req.params.itemNo || '').trim();
    const { authUser, authPass, description, unitPrice, blocked } = req.body || {};

    if (!isValidDemoCredentials(authUser, authPass)) {
      return res.status(401).json({
        error: 'Invalid ID or Password. Only authorized users can edit Item details.'
      });
    }

    if (!itemNo) {
      return res.status(400).json({ error: 'itemNo is required' });
    }

    const updatedItem = await patchItemToBC(itemNo, {
      description,
      unitPrice: Number(unitPrice),
      blocked: Boolean(blocked)
    });

    if (useMongo) {
      await ItemDemoModel.findOneAndUpdate(
        { itemNo },
        {
          $set: {
            itemNo,
            description: updatedItem.description,
            unitPrice: updatedItem.unitPrice,
            unitCost: updatedItem.unitCost,
            baseUnitOfMeasure: updatedItem.baseUnitOfMeasure,
            blocked: updatedItem.blocked,
            lastUpdatedBy: authUser,
            updatedAt: new Date()
          }
        },
        { upsert: true }
      );
    }

    return res.json({
      ok: true,
      message: `Item ${itemNo} updated in Business Central.`,
      item: updatedItem
    });
  } catch (err) {
    console.error('Error updating item in BC:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.get('/item-demo', (req, res) => {
  const initialItemNo = escapeHtml(String(req.query.itemNo || '').trim());
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>BC Item Card Web Demo</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 0; padding: 18px; background: #f3f6fa; color: #111827; }
        .box { max-width: 680px; margin: 0 auto; background: #fff; padding: 22px; border-radius: 10px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
        h2 { margin: 0 0 6px; font-size: 20px; }
        .sub { font-size: 13px; color: #6b7280; margin-bottom: 18px; }
        .row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .field { flex: 1 1 200px; display: flex; flex-direction: column; margin-bottom: 12px; }
        label { font-size: 12px; font-weight: 700; color: #374151; margin-bottom: 5px; }
        input[type="text"], input[type="password"], input[type="number"] {
          padding: 9px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px;
        }
        input[readonly] { background: #f1f5f9; color: #475569; }
        .chk { display: flex; align-items: center; gap: 8px; margin: 8px 0 16px; }
        button { padding: 10px 16px; border: none; border-radius: 6px; font-size: 14px; font-weight: 700; cursor: pointer; }
        .btn-load { background: #2563eb; color: #fff; }
        .btn-save { background: #059669; color: #fff; width: 100%; }
        .auth-box { background: #fffbeb; border: 1px solid #fde68a; padding: 12px; border-radius: 8px; margin: 14px 0; }
        .msg { margin-top: 14px; padding: 10px 12px; border-radius: 6px; font-size: 13px; display: none; }
        .msg.ok { display: block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
        .msg.err { display: block; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
      </style>
    </head>
    <body>
      <div class="box">
        <h2>Item Card Web Demo (View & Edit to BC)</h2>
        <div class="sub">Item load karein, fields edit karein, aur ID + Password daal kar Business Central mein save karein.</div>

        <div class="row">
          <input type="text" id="itemNoInput" value="${initialItemNo}" placeholder="Enter Item No. (e.g. 1000)" style="flex:1;" />
          <button class="btn-load" onclick="loadItem()">Load Item</button>
        </div>

        <div id="editorSection" style="display:none;">
          <div class="row">
            <div class="field">
              <label>Item No.</label>
              <input type="text" id="fItemNo" readonly />
            </div>
            <div class="field">
              <label>Base Unit of Measure</label>
              <input type="text" id="fUom" readonly />
            </div>
            <div class="field">
              <label>Unit Cost (Read-Only)</label>
              <input type="text" id="fUnitCost" readonly />
            </div>
          </div>

          <div class="field">
            <label>Description</label>
            <input type="text" id="fDesc" />
          </div>

          <div class="field">
            <label>Unit Price</label>
            <input type="number" step="0.01" id="fPrice" />
          </div>

          <div class="chk">
            <input type="checkbox" id="fBlocked" />
            <label for="fBlocked" style="margin:0;">Blocked</label>
          </div>

          <div class="auth-box">
            <label style="color:#92400e;">Edit Authorization Required (ID & Password)</label>
            <div class="row" style="margin-top:8px; margin-bottom:0;">
              <input type="text" id="authUser" placeholder="User ID" style="flex:1;" />
              <input type="password" id="authPass" placeholder="Password" style="flex:1;" />
            </div>
          </div>

          <button class="btn-save" onclick="saveItemToBc()">Save Changes to Business Central</button>
        </div>

        <div id="statusMsg" class="msg"></div>
      </div>

      <script>
        function showMsg(type, text) {
          const el = document.getElementById('statusMsg');
          el.className = 'msg ' + type;
          el.textContent = text;
        }

        async function loadItem() {
          const itemNo = document.getElementById('itemNoInput').value.trim();
          if (!itemNo) {
            showMsg('err', 'Please enter an Item No.');
            return;
          }
          showMsg('ok', 'Loading item from Business Central...');
          try {
            const res = await fetch('/api/items/' + encodeURIComponent(itemNo));
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to load item');

            const it = data.item;
            document.getElementById('fItemNo').value = it.itemNo;
            document.getElementById('fUom').value = it.baseUnitOfMeasure || '';
            document.getElementById('fUnitCost').value = it.unitCost ?? 0;
            document.getElementById('fDesc').value = it.description || '';
            document.getElementById('fPrice').value = it.unitPrice ?? 0;
            document.getElementById('fBlocked').checked = Boolean(it.blocked);
            document.getElementById('editorSection').style.display = 'block';
            showMsg('ok', 'Item ' + it.itemNo + ' loaded.');
          } catch (err) {
            showMsg('err', err.message);
          }
        }

        async function saveItemToBc() {
          const itemNo = document.getElementById('fItemNo').value.trim();
          const authUser = document.getElementById('authUser').value;
          const authPass = document.getElementById('authPass').value;

          if (!authUser || !authPass) {
            showMsg('err', 'Please enter both ID and Password to edit.');
            return;
          }

          showMsg('ok', 'Saving to Business Central...');
          try {
            const res = await fetch('/api/items/' + encodeURIComponent(itemNo) + '/update', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                authUser,
                authPass,
                description: document.getElementById('fDesc').value,
                unitPrice: Number(document.getElementById('fPrice').value),
                blocked: document.getElementById('fBlocked').checked
              })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Update failed');

            showMsg('ok', data.message || 'Updated successfully!');
          } catch (err) {
            showMsg('err', err.message);
          }
        }

        if (document.getElementById('itemNoInput').value.trim()) {
          loadItem();
        }
      </script>
    </body>
    </html>
  `);
});

initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`Shipment QR Viewer running on port ${PORT}`);
  });
});