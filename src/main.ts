import { app, BrowserWindow, ipcMain, net, safeStorage } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let database: Database.Database | null = null;

function roundUpToWholeTakaMinor(amountMinor: number): number {
  return Math.ceil(amountMinor / 100) * 100;
}

function allocateProportionally(
  totalMinor: number,
  weights: number[],
): number[] {
  const sum = weights.reduce((total, weight) => total + weight, 0);
  if (sum <= 0 || totalMinor <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (totalMinor * weight) / sum);
  const shares = exact.map(Math.floor);
  const remainder =
    totalMinor - shares.reduce((total, share) => total + share, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - shares[index] }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let index = 0; index < remainder; index += 1) {
    shares[order[index % order.length].index] += 1;
  }
  return shares;
}

function openDatabase() {
  const databasePath = path.join(app.getPath('userData'), 'pharmacy.sqlite');
  const db = new Database(databasePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      device_uuid TEXT NOT NULL,
      pull_cursor TEXT,
      last_sync_at TEXT,
      sync_error TEXT,
      account_subject TEXT,
      bootstrap_at TEXT
    );
    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY, value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      server_id INTEGER, client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
      strength TEXT, dosage_form TEXT, is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS variants (
      server_id INTEGER, client_id TEXT PRIMARY KEY, product_client_id TEXT,
      name TEXT NOT NULL, strength TEXT, dosage_form TEXT, barcode TEXT,
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      minimum_price_minor INTEGER, mrp_minor INTEGER, is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS variant_units (
      server_id INTEGER, client_id TEXT PRIMARY KEY, variant_client_id TEXT NOT NULL,
      name TEXT NOT NULL, qty_in_base INTEGER NOT NULL, price_minor INTEGER,
      is_sellable INTEGER NOT NULL DEFAULT 1, is_default INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS barcodes (
      client_id TEXT PRIMARY KEY, server_id INTEGER, code TEXT NOT NULL UNIQUE,
      variant_client_id TEXT, pairing_status TEXT NOT NULL DEFAULT 'paired'
    );
    CREATE TABLE IF NOT EXISTS batches (
      client_id TEXT PRIMARY KEY, server_id INTEGER, variant_client_id TEXT NOT NULL,
      batch_no TEXT, expiry_date TEXT, cost_price_minor INTEGER,
      quantity INTEGER NOT NULL DEFAULT 0, source_receipt TEXT
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      server_id INTEGER, client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
      phone TEXT, address TEXT, is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS customers (
      server_id INTEGER, client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
      phone TEXT, address TEXT, due_balance_minor INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS banks (
      server_id INTEGER, client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS sales (
      client_id TEXT PRIMARY KEY, server_id INTEGER, invoice_reference TEXT,
      status TEXT NOT NULL DEFAULT 'local_pending', payment_method TEXT,
      customer_client_id TEXT, amount_tendered_minor INTEGER,
      customer_phone_snapshot TEXT,
      change_minor INTEGER NOT NULL DEFAULT 0, bkash_trx_id TEXT, bank_name TEXT,
      gross_total_minor INTEGER NOT NULL,
      discount_minor INTEGER NOT NULL DEFAULT 0, paid_minor INTEGER NOT NULL DEFAULT 0,
      due_minor INTEGER NOT NULL DEFAULT 0, voided_at TEXT, void_reason TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      client_id TEXT PRIMARY KEY, sale_client_id TEXT NOT NULL,
      variant_client_id TEXT NOT NULL, unit_name TEXT NOT NULL,
      quantity INTEGER NOT NULL, qty_in_base INTEGER NOT NULL,
      unit_price_minor INTEGER NOT NULL, variant_name_snapshot TEXT,
      line_total_minor INTEGER, discount_minor INTEGER,
      returned_quantity INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sale_returns (
      client_id TEXT PRIMARY KEY, sale_client_id TEXT NOT NULL,
      return_reference TEXT NOT NULL, refund_minor INTEGER NOT NULL,
      refund_method TEXT NOT NULL, reason TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sale_voids (
      client_id TEXT PRIMARY KEY, sale_client_id TEXT NOT NULL,
      reason TEXT NOT NULL, refund_paid_minor INTEGER NOT NULL,
      due_adjusted_minor INTEGER NOT NULL, refund_method TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sale_return_items (
      client_id TEXT PRIMARY KEY, return_client_id TEXT NOT NULL,
      sale_item_client_id TEXT NOT NULL, quantity INTEGER NOT NULL,
      base_quantity INTEGER NOT NULL, restock INTEGER NOT NULL,
      refund_minor INTEGER
    );
    CREATE TABLE IF NOT EXISTS due_payments (
      client_id TEXT PRIMARY KEY, customer_client_id TEXT NOT NULL,
      sale_client_id TEXT, amount_minor INTEGER NOT NULL,
      method TEXT NOT NULL, bkash_trx_id TEXT, receipt_reference TEXT NOT NULL,
      note TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_receipts (
      client_id TEXT PRIMARY KEY, server_id INTEGER, receipt_reference TEXT,
      supplier_client_id TEXT, supplier_invoice_no TEXT, received_at TEXT,
      total_cost_minor INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'local_pending',
      source_type TEXT NOT NULL DEFAULT 'supplier', source_name TEXT,
      source_phone TEXT,
      paid_amount_minor INTEGER NOT NULL DEFAULT 0, paid_method TEXT, note TEXT
    );
    CREATE TABLE IF NOT EXISTS stock_receipt_items (
      client_id TEXT PRIMARY KEY, receipt_client_id TEXT NOT NULL,
      variant_client_id TEXT NOT NULL, batch_client_id TEXT,
      unit_name TEXT, quantity INTEGER NOT NULL, base_quantity INTEGER NOT NULL,
      unit_cost_minor INTEGER NOT NULL, line_cost_minor INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      client_id TEXT PRIMARY KEY, variant_client_id TEXT NOT NULL,
      batch_client_id TEXT, type TEXT NOT NULL, quantity INTEGER NOT NULL,
      reference_type TEXT, reference_client_id TEXT, sale_item_client_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS held_sales (
      client_id TEXT PRIMARY KEY, basket_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox (
      command_id TEXT PRIMARY KEY, command_type TEXT NOT NULL,
      command_version INTEGER NOT NULL DEFAULT 1, payload_json TEXT NOT NULL,
      local_sequence INTEGER NOT NULL, related_entity_uuid TEXT,
      state TEXT NOT NULL DEFAULT 'queued', attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT, server_response TEXT, error_reason TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_inbox (
      cursor TEXT PRIMARY KEY, event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL, applied_at TEXT NOT NULL
    );
  `);

  const receiptColumns = db
    .prepare('PRAGMA table_info(stock_receipts)')
    .all() as Array<{ name: string }>;
  const salesColumns = db.prepare('PRAGMA table_info(sales)').all() as Array<{
    name: string;
  }>;
  const saleItemColumns = db
    .prepare('PRAGMA table_info(sale_items)')
    .all() as Array<{ name: string }>;
  const saleReturnItemColumns = db
    .prepare('PRAGMA table_info(sale_return_items)')
    .all() as Array<{ name: string }>;
  const movementColumns = db
    .prepare('PRAGMA table_info(stock_movements)')
    .all() as Array<{ name: string }>;
  const variantColumns = db
    .prepare('PRAGMA table_info(variants)')
    .all() as Array<{ name: string }>;
  const syncStateColumns = db
    .prepare('PRAGMA table_info(sync_state)')
    .all() as Array<{ name: string }>;
  if (!variantColumns.some((column) => column.name === 'strength')) {
    db.exec('ALTER TABLE variants ADD COLUMN strength TEXT');
  }
  if (!variantColumns.some((column) => column.name === 'dosage_form')) {
    db.exec('ALTER TABLE variants ADD COLUMN dosage_form TEXT');
  }
  if (!syncStateColumns.some((column) => column.name === 'bootstrap_at')) {
    db.exec('ALTER TABLE sync_state ADD COLUMN bootstrap_at TEXT');
  }
  if (!syncStateColumns.some((column) => column.name === 'sync_error')) {
    db.exec('ALTER TABLE sync_state ADD COLUMN sync_error TEXT');
  }
  if (!salesColumns.some((column) => column.name === 'amount_tendered_minor')) {
    db.exec('ALTER TABLE sales ADD COLUMN amount_tendered_minor INTEGER');
  }
  if (!salesColumns.some((column) => column.name === 'change_minor')) {
    db.exec(
      'ALTER TABLE sales ADD COLUMN change_minor INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!salesColumns.some((column) => column.name === 'bkash_trx_id')) {
    db.exec('ALTER TABLE sales ADD COLUMN bkash_trx_id TEXT');
  }
  if (!salesColumns.some((column) => column.name === 'bank_name')) {
    db.exec('ALTER TABLE sales ADD COLUMN bank_name TEXT');
  }
  if (
    !salesColumns.some((column) => column.name === 'customer_phone_snapshot')
  ) {
    db.exec('ALTER TABLE sales ADD COLUMN customer_phone_snapshot TEXT');
  }
  if (!salesColumns.some((column) => column.name === 'voided_at')) {
    db.exec('ALTER TABLE sales ADD COLUMN voided_at TEXT');
  }
  if (!salesColumns.some((column) => column.name === 'void_reason')) {
    db.exec('ALTER TABLE sales ADD COLUMN void_reason TEXT');
  }
  if (
    !saleItemColumns.some((column) => column.name === 'variant_name_snapshot')
  ) {
    db.exec('ALTER TABLE sale_items ADD COLUMN variant_name_snapshot TEXT');
  }
  if (!saleItemColumns.some((column) => column.name === 'returned_quantity')) {
    db.exec(
      'ALTER TABLE sale_items ADD COLUMN returned_quantity INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!saleItemColumns.some((column) => column.name === 'line_total_minor')) {
    db.exec('ALTER TABLE sale_items ADD COLUMN line_total_minor INTEGER');
  }
  if (!saleItemColumns.some((column) => column.name === 'discount_minor')) {
    db.exec('ALTER TABLE sale_items ADD COLUMN discount_minor INTEGER');
  }
  if (!saleReturnItemColumns.some((column) => column.name === 'refund_minor')) {
    db.exec('ALTER TABLE sale_return_items ADD COLUMN refund_minor INTEGER');
  }
  if (
    !movementColumns.some((column) => column.name === 'sale_item_client_id')
  ) {
    db.exec('ALTER TABLE stock_movements ADD COLUMN sale_item_client_id TEXT');
  }
  if (!receiptColumns.some((column) => column.name === 'source_type')) {
    db.exec(
      "ALTER TABLE stock_receipts ADD COLUMN source_type TEXT NOT NULL DEFAULT 'supplier'",
    );
  }
  if (!receiptColumns.some((column) => column.name === 'source_name')) {
    db.exec('ALTER TABLE stock_receipts ADD COLUMN source_name TEXT');
  }
  if (!receiptColumns.some((column) => column.name === 'source_phone')) {
    db.exec('ALTER TABLE stock_receipts ADD COLUMN source_phone TEXT');
  }
  if (!receiptColumns.some((column) => column.name === 'paid_amount_minor')) {
    db.exec(
      'ALTER TABLE stock_receipts ADD COLUMN paid_amount_minor INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!receiptColumns.some((column) => column.name === 'paid_method')) {
    db.exec('ALTER TABLE stock_receipts ADD COLUMN paid_method TEXT');
  }
  if (!receiptColumns.some((column) => column.name === 'note')) {
    db.exec('ALTER TABLE stock_receipts ADD COLUMN note TEXT');
  }

  const syncState = db
    .prepare('SELECT device_uuid FROM sync_state WHERE id = 1')
    .get() as { device_uuid: string } | undefined;
  if (!syncState) {
    db.prepare('INSERT INTO sync_state (id, device_uuid) VALUES (1, ?)').run(
      randomUUID(),
    );
  }
  db.prepare(
    "UPDATE outbox SET state = 'queued' WHERE state = 'sending'",
  ).run();
  const supplierDeactivateConflicts = db
    .prepare(`
      SELECT command_id, related_entity_uuid, payload_json
      FROM outbox
      WHERE command_type = 'supplier.deactivate'
        AND state = 'conflict'
        AND error_reason = 'This desktop has not synced the supplier reference yet.'
    `)
    .all() as Array<{
    command_id: string;
    related_entity_uuid: string | null;
    payload_json: string;
  }>;
  const supplierNameByClientId = db.prepare(
    'SELECT name FROM suppliers WHERE client_id = ?',
  );
  const updateSupplierDeactivate = db.prepare(`
    UPDATE outbox
    SET payload_json = ?, state = 'queued', error_reason = NULL,
      next_attempt_at = NULL
    WHERE command_id = ?
  `);
  for (const command of supplierDeactivateConflicts) {
    if (!command.related_entity_uuid) continue;
    const supplier = supplierNameByClientId.get(command.related_entity_uuid) as
      | { name: string }
      | undefined;
    if (!supplier) continue;
    const payload = JSON.parse(command.payload_json) as Record<string, unknown>;
    updateSupplierDeactivate.run(
      JSON.stringify({ ...payload, name: supplier.name }),
      command.command_id,
    );
  }

  const demoCleanup = db
    .prepare(
      "SELECT 1 FROM schema_migrations WHERE id = 'remove-demo-seed-medicines-v1'",
    )
    .get();
  if (!demoCleanup) {
    const cleanup = db.transaction(() => {
      const seeds = db
        .prepare(
          "SELECT client_id, product_client_id FROM variants WHERE client_id LIKE 'seed-variant-%'",
        )
        .all() as Array<{
        client_id: string;
        product_client_id: string | null;
      }>;
      const usage = db.prepare(`
        SELECT
          EXISTS (SELECT 1 FROM sale_items WHERE variant_client_id = @client_id)
          OR EXISTS (SELECT 1 FROM stock_receipt_items WHERE variant_client_id = @client_id)
          OR EXISTS (SELECT 1 FROM stock_movements WHERE variant_client_id = @client_id)
          OR EXISTS (SELECT 1 FROM held_sales WHERE basket_json LIKE @search_id)
          OR EXISTS (SELECT 1 FROM outbox WHERE payload_json LIKE @search_id) AS used
      `);
      for (const seed of seeds) {
        const searchId = `%${seed.client_id}%`;
        const referenced = usage.get({
          client_id: seed.client_id,
          search_id: searchId,
        }) as { used: number };
        if (referenced.used) {
          db.prepare(
            'UPDATE variants SET is_active = 0, stock_quantity = 0 WHERE client_id = ?',
          ).run(seed.client_id);
          db.prepare(
            'UPDATE variant_units SET is_sellable = 0 WHERE variant_client_id = ?',
          ).run(seed.client_id);
          continue;
        }
        db.prepare('DELETE FROM variant_units WHERE variant_client_id = ?').run(
          seed.client_id,
        );
        db.prepare('DELETE FROM batches WHERE variant_client_id = ?').run(
          seed.client_id,
        );
        db.prepare('DELETE FROM barcodes WHERE variant_client_id = ?').run(
          seed.client_id,
        );
        db.prepare('DELETE FROM variants WHERE client_id = ?').run(
          seed.client_id,
        );
        if (seed.product_client_id?.startsWith('seed-product-')) {
          const remaining = db
            .prepare(
              'SELECT 1 FROM variants WHERE product_client_id = ? LIMIT 1',
            )
            .get(seed.product_client_id);
          if (!remaining) {
            db.prepare('DELETE FROM products WHERE client_id = ?').run(
              seed.product_client_id,
            );
          }
        }
      }
      db.prepare(
        "INSERT INTO schema_migrations (id, applied_at) VALUES ('remove-demo-seed-medicines-v1', ?)",
      ).run(new Date().toISOString());
    });
    cleanup();
  }
  return db;
}

const createWindow = () => {
  const iconDirectory = app.isPackaged
    ? process.resourcesPath
    : app.getAppPath();
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    icon: path.join(
      iconDirectory,
      'assets',
      process.platform === 'win32' ? 'pharmacy-icon.ico' : 'pharmacy-icon.png',
    ),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.removeMenu();
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
};

type BootstrapRow = Record<string, string | number | boolean | null>;
type BootstrapSnapshot = {
  schema_version: number;
  settings: Record<string, string>;
  products: BootstrapRow[];
  variants: BootstrapRow[];
  units: BootstrapRow[];
  batches: BootstrapRow[];
  suppliers: BootstrapRow[];
  customers: BootstrapRow[];
  banks: BootstrapRow[];
};

type OutboxCommand = {
  command_id: string;
  command_type: string;
  command_version: number;
  payload_json: string;
  related_entity_uuid: string | null;
  attempt_count: number;
};

type SyncCommandResult = {
  command_id: string;
  status: 'applied' | 'rejected';
  retryable?: boolean;
  message?: string;
  result?: Record<string, unknown>;
  entity_mappings?: SyncedEntityMapping[];
};
type SyncedEntityMapping = {
  client_id: string;
  entity_type: string;
  server_id: number;
};

function toSqliteBindings(row: BootstrapRow) {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === 'boolean' ? Number(value) : value,
    ]),
  );
}

function readSyncConfig() {
  if (!database) throw new Error('Local database is not ready');
  const rows = database
    .prepare('SELECT key, value FROM app_config WHERE key IN (?, ?)')
    .all('api_base_url', 'device_token_encrypted') as Array<{
    key: string;
    value: string;
  }>;
  const config = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const environmentApiBaseUrl = process.env.API_BASE_URL?.trim();
  const apiBaseUrl = environmentApiBaseUrl
    ? normalizeApiBaseUrl(environmentApiBaseUrl)
    : config.api_base_url;
  if (!apiBaseUrl || !config.device_token_encrypted) return null;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS secure storage is unavailable on this device');
  }
  if (apiBaseUrl !== config.api_base_url) {
    database
      .prepare(`
        INSERT INTO app_config (key, value) VALUES ('api_base_url', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `)
      .run(apiBaseUrl);
  }
  return {
    apiBaseUrl,
    token: safeStorage.decryptString(
      Buffer.from(config.device_token_encrypted, 'base64'),
    ),
  };
}

function applyBootstrap(snapshot: BootstrapSnapshot) {
  if (!database) throw new Error('Local database is not ready');
  const transaction = database.transaction(() => {
    const pending = database!
      .prepare(
        "SELECT COUNT(*) AS count FROM outbox WHERE state IN ('queued', 'sending')",
      )
      .get() as { count: number };
    const hasLocalWork = pending.count > 0;
    const applyServerBalances = !hasLocalWork;

    const existingVariant = database!.prepare(
      'SELECT 1 FROM variants WHERE client_id = ?',
    );
    const insertProduct = database!.prepare(`
      INSERT INTO products (server_id, client_id, name, strength, dosage_form, is_active, updated_at)
      VALUES (@server_id, @client_id, @name, @strength, @dosage_form, @is_active, @updated_at)
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id, name = excluded.name,
        strength = excluded.strength, dosage_form = excluded.dosage_form,
        is_active = excluded.is_active, updated_at = excluded.updated_at
    `);
    const insertVariant = database!.prepare(`
      INSERT INTO variants (
        server_id, client_id, product_client_id, name, strength, dosage_form,
        barcode, stock_quantity, minimum_price_minor, mrp_minor, is_active, updated_at
      ) VALUES (
        @server_id, @client_id, @product_client_id, @name, @strength, @dosage_form,
        @barcode, @stock_quantity, @minimum_price_minor, @mrp_minor, @is_active, @updated_at
      )
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id,
        product_client_id = excluded.product_client_id,
        name = excluded.name, strength = excluded.strength,
        dosage_form = excluded.dosage_form,
        minimum_price_minor = excluded.minimum_price_minor,
        mrp_minor = excluded.mrp_minor, is_active = excluded.is_active,
        updated_at = excluded.updated_at,
        stock_quantity = CASE WHEN @apply_stock = 1
          THEN excluded.stock_quantity ELSE variants.stock_quantity END
    `);
    const insertUnit = database!.prepare(`
      INSERT INTO variant_units (
        server_id, client_id, variant_client_id, name, qty_in_base, price_minor,
        is_sellable, is_default
      ) VALUES (
        @server_id, @client_id, @variant_client_id, @name, @qty_in_base, @price_minor,
        @is_sellable, @is_default
      )
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id, variant_client_id = excluded.variant_client_id,
        name = excluded.name, qty_in_base = excluded.qty_in_base,
        price_minor = excluded.price_minor, is_sellable = excluded.is_sellable,
        is_default = excluded.is_default
    `);
    const insertBatch = database!.prepare(`
      INSERT INTO batches (
        server_id, client_id, variant_client_id, batch_no, expiry_date,
        cost_price_minor, quantity, source_receipt
      ) VALUES (
        @server_id, @client_id, @variant_client_id, @batch_no, @expiry_date,
        @cost_price_minor, @quantity, @source_receipt
      )
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id, variant_client_id = excluded.variant_client_id,
        batch_no = excluded.batch_no, expiry_date = excluded.expiry_date,
        cost_price_minor = excluded.cost_price_minor,
        quantity = CASE WHEN @apply_stock = 1
          THEN excluded.quantity ELSE batches.quantity END
    `);
    const insertSupplier = database!.prepare(`
      INSERT INTO suppliers (server_id, client_id, name, phone, address, is_active)
      VALUES (@server_id, @client_id, @name, @phone, @address, @is_active)
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id, name = excluded.name,
        phone = excluded.phone, address = excluded.address,
        is_active = CASE WHEN EXISTS (
          SELECT 1 FROM outbox
          WHERE command_type = 'supplier.deactivate'
            AND related_entity_uuid = suppliers.client_id
            AND state IN ('queued', 'sending')
        ) THEN suppliers.is_active ELSE excluded.is_active END
    `);
    const insertCustomer = database!.prepare(`
      INSERT INTO customers (
        server_id, client_id, name, phone, address, due_balance_minor, is_active
      ) VALUES (
        @server_id, @client_id, @name, @phone, @address, @due_balance_minor, @is_active
      )
      ON CONFLICT(client_id) DO UPDATE SET
        server_id = excluded.server_id, name = excluded.name,
        phone = excluded.phone, address = excluded.address,
        is_active = excluded.is_active,
        due_balance_minor = CASE WHEN @apply_balance = 1
          THEN excluded.due_balance_minor ELSE customers.due_balance_minor END
    `);
    const insertBank = database!.prepare(`
      INSERT INTO banks (server_id, client_id, name, is_active)
      VALUES (@server_id, @client_id, @name, @is_active)
      ON CONFLICT(client_id) DO UPDATE SET name = excluded.name, is_active = excluded.is_active
    `);
    const productByServerId = database!.prepare(
      'SELECT client_id FROM products WHERE server_id = ?',
    );
    const variantByServerId = database!.prepare(
      'SELECT client_id FROM variants WHERE server_id = ?',
    );
    const localProductId = database!.prepare(
      'SELECT client_id FROM products WHERE server_id = ?',
    );
    const localVariantId = database!.prepare(
      'SELECT client_id FROM variants WHERE server_id = ?',
    );

    for (const product of snapshot.products) {
      const byServerId = productByServerId.get(product.server_id) as
        | { client_id: string }
        | undefined;
      insertProduct.run({
        ...toSqliteBindings(product),
        client_id: byServerId?.client_id ?? product.client_id,
      });
    }
    const newVariants = new Set<string>();
    for (const variant of snapshot.variants) {
      const byServerId = variantByServerId.get(variant.server_id) as
        | { client_id: string }
        | undefined;
      const clientId = byServerId?.client_id ?? String(variant.client_id);
      if (!existingVariant.get(clientId)) newVariants.add(clientId);
      const serverProductId =
        typeof variant.product_client_id === 'string'
          ? /^server:(\d+)$/.exec(variant.product_client_id)
          : null;
      const localProduct = serverProductId
        ? (localProductId.get(Number(serverProductId[1])) as
            | { client_id: string }
            | undefined)
        : undefined;
      insertVariant.run({
        ...toSqliteBindings(variant),
        client_id: clientId,
        product_client_id: localProduct?.client_id ?? variant.product_client_id,
        apply_stock:
          applyServerBalances || !existingVariant.get(clientId) ? 1 : 0,
      });
    }
    for (const unit of snapshot.units) {
      const serverVariantId =
        typeof unit.variant_client_id === 'string'
          ? /^server:(\d+)$/.exec(unit.variant_client_id)
          : null;
      const localVariant = serverVariantId
        ? (localVariantId.get(Number(serverVariantId[1])) as
            | { client_id: string }
            | undefined)
        : undefined;
      const variantClientId = localVariant?.client_id ?? unit.variant_client_id;
      const byServerId = database!
        .prepare('SELECT client_id FROM variant_units WHERE server_id = ?')
        .get(unit.server_id) as { client_id: string } | undefined;
      if (byServerId && byServerId.client_id !== unit.client_id) {
        database!
          .prepare(`
            UPDATE variant_units SET server_id = ?, variant_client_id = ?,
              name = ?, qty_in_base = ?, price_minor = ?,
              is_sellable = ?, is_default = ?
            WHERE client_id = ?
          `)
          .run(
            unit.server_id,
            variantClientId,
            unit.name,
            unit.qty_in_base,
            unit.price_minor,
            Number(unit.is_sellable),
            Number(unit.is_default),
            byServerId.client_id,
          );
      } else {
        insertUnit.run({
          ...toSqliteBindings(unit),
          variant_client_id: variantClientId,
        });
      }
    }
    for (const batch of snapshot.batches) {
      const applyStock =
        applyServerBalances || newVariants.has(String(batch.variant_client_id));
      const serverVariantId =
        typeof batch.variant_client_id === 'string'
          ? /^server:(\d+)$/.exec(batch.variant_client_id)
          : null;
      const localVariant = serverVariantId
        ? (localVariantId.get(Number(serverVariantId[1])) as
            | { client_id: string }
            | undefined)
        : undefined;
      const variantClientId =
        localVariant?.client_id ?? batch.variant_client_id;
      const byServerId = database!
        .prepare('SELECT client_id FROM batches WHERE server_id = ?')
        .get(batch.server_id) as { client_id: string } | undefined;
      if (byServerId && byServerId.client_id !== batch.client_id) {
        database!
          .prepare(`
            UPDATE batches SET server_id = ?, variant_client_id = ?,
              batch_no = ?, expiry_date = ?, cost_price_minor = ?,
              quantity = CASE WHEN ? = 1 THEN ? ELSE quantity END,
              source_receipt = ?
            WHERE client_id = ?
          `)
          .run(
            batch.server_id,
            variantClientId,
            batch.batch_no,
            batch.expiry_date,
            batch.cost_price_minor,
            applyStock ? 1 : 0,
            batch.quantity,
            batch.source_receipt,
            byServerId.client_id,
          );
      } else {
        insertBatch.run({
          ...toSqliteBindings(batch),
          variant_client_id: variantClientId,
          apply_stock: applyStock ? 1 : 0,
        });
      }
    }
    for (const supplier of snapshot.suppliers) {
      const byServerId = database!
        .prepare('SELECT client_id FROM suppliers WHERE server_id = ?')
        .get(supplier.server_id) as { client_id: string } | undefined;
      if (byServerId && byServerId.client_id !== supplier.client_id) {
        database!
          .prepare(`
            UPDATE suppliers SET server_id = ?, name = ?, phone = ?,
              address = ?, is_active = CASE WHEN EXISTS (
                SELECT 1 FROM outbox
                WHERE command_type = 'supplier.deactivate'
                  AND related_entity_uuid = suppliers.client_id
                  AND state IN ('queued', 'sending')
              ) THEN is_active ELSE ? END
            WHERE client_id = ?
          `)
          .run(
            supplier.server_id,
            supplier.name,
            supplier.phone,
            supplier.address,
            Number(supplier.is_active),
            byServerId.client_id,
          );
      } else {
        insertSupplier.run(toSqliteBindings(supplier));
      }
    }
    for (const customer of snapshot.customers) {
      const byServerId = database!
        .prepare('SELECT client_id FROM customers WHERE server_id = ?')
        .get(customer.server_id) as { client_id: string } | undefined;
      if (byServerId && byServerId.client_id !== customer.client_id) {
        database!
          .prepare(`
            UPDATE customers SET server_id = ?, name = ?, phone = ?,
              address = ?, is_active = ?,
              due_balance_minor = CASE WHEN ? = 1 THEN ? ELSE due_balance_minor END
            WHERE client_id = ?
          `)
          .run(
            customer.server_id,
            customer.name,
            customer.phone,
            customer.address,
            Number(customer.is_active),
            applyServerBalances ? 1 : 0,
            customer.due_balance_minor,
            byServerId.client_id,
          );
      } else {
        insertCustomer.run({
          ...toSqliteBindings(customer),
          apply_balance: applyServerBalances ? 1 : 0,
        });
      }
    }
    for (const bank of snapshot.banks) {
      insertBank.run(toSqliteBindings(bank));
    }
    database!
      .prepare(`
        INSERT INTO app_config (key, value) VALUES ('server_settings_json', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `)
      .run(JSON.stringify(snapshot.settings));

    const now = new Date().toISOString();
    database!
      .prepare(`
        UPDATE sync_state SET last_sync_at = ?,
          sync_error = (
            SELECT error_reason FROM outbox
            WHERE state = 'conflict'
            ORDER BY local_sequence ASC LIMIT 1
          ),
          bootstrap_at = COALESCE(bootstrap_at, ?),
          account_subject = 'desktop-device' WHERE id = 1
      `)
      .run(now, now);
  });
  transaction();
}

function updateSyncedEntity(mapping: SyncedEntityMapping) {
  if (!database || !Number.isSafeInteger(mapping.server_id)) return;
  const updates: Record<string, string> = {
    product: 'UPDATE products SET server_id = ? WHERE client_id = ?',
    variant: 'UPDATE variants SET server_id = ? WHERE client_id = ?',
    customer: 'UPDATE customers SET server_id = ? WHERE client_id = ?',
    supplier: 'UPDATE suppliers SET server_id = ? WHERE client_id = ?',
    sale: 'UPDATE sales SET server_id = ? WHERE client_id = ?',
    stock_receipt:
      'UPDATE stock_receipts SET server_id = ? WHERE client_id = ?',
    batch: 'UPDATE batches SET server_id = ? WHERE client_id = ?',
    unit: 'UPDATE variant_units SET server_id = ? WHERE client_id = ?',
  };
  const statement = updates[mapping.entity_type];
  if (statement) {
    database.prepare(statement).run(mapping.server_id, mapping.client_id);
  }
}

function applyOutboxResult(command: OutboxCommand, result: SyncCommandResult) {
  if (!database) throw new Error('Local database is not ready');
  if (result.status === 'applied') {
    const mappings = result.entity_mappings ?? [];
    for (const mapping of mappings) updateSyncedEntity(mapping);
    const response = result.result ?? {};
    if (command.command_type === 'sale.checkout') {
      const saleMapping = mappings.find(
        (mapping) => mapping.entity_type === 'sale',
      );
      database
        .prepare(`
          UPDATE sales SET server_id = ?, invoice_reference = ?, status = ?
          WHERE client_id = ?
        `)
        .run(
          saleMapping?.server_id ?? null,
          typeof response.invoiceNumber === 'string'
            ? response.invoiceNumber
            : null,
          typeof response.status === 'string' ? response.status : 'completed',
          saleMapping?.client_id ?? command.related_entity_uuid,
        );
    } else if (command.command_type === 'sale.return') {
      const payload = JSON.parse(command.payload_json) as {
        client_id?: string;
      };
      const latestReturn = Array.isArray(response.returns)
        ? response.returns[response.returns.length - 1]
        : null;
      if (
        payload.client_id &&
        latestReturn &&
        typeof latestReturn === 'object' &&
        'returnNumber' in latestReturn &&
        typeof latestReturn.returnNumber === 'string'
      ) {
        database
          .prepare(
            'UPDATE sale_returns SET return_reference = ? WHERE client_id = ?',
          )
          .run(latestReturn.returnNumber, payload.client_id);
      }
      if (command.related_entity_uuid && typeof response.status === 'string') {
        database
          .prepare('UPDATE sales SET status = ? WHERE client_id = ?')
          .run(response.status, command.related_entity_uuid);
      }
    } else if (command.command_type === 'sale.void') {
      const payload = JSON.parse(command.payload_json) as {
        sale_client_id?: string;
      };
      if (payload.sale_client_id) {
        database
          .prepare('UPDATE sales SET status = ? WHERE client_id = ?')
          .run('voided', payload.sale_client_id);
      }
    } else if (command.command_type === 'stock.receipt') {
      const receiptMapping = mappings.find(
        (mapping) => mapping.entity_type === 'stock_receipt',
      );
      database
        .prepare(`
          UPDATE stock_receipts
          SET server_id = ?, receipt_reference = ?, status = 'synced'
          WHERE client_id = ?
        `)
        .run(
          receiptMapping?.server_id ?? null,
          typeof response.receiptNumber === 'string'
            ? response.receiptNumber
            : null,
          receiptMapping?.client_id ?? command.related_entity_uuid,
        );
    }
    database
      .prepare(`
        UPDATE outbox SET state = 'done', server_response = ?,
          error_reason = NULL, next_attempt_at = NULL
        WHERE command_id = ?
      `)
      .run(JSON.stringify(result), command.command_id);
    return;
  }

  const retryable = result.retryable === true;
  const nextAttempt = retryable
    ? new Date(
        Date.now() +
          Math.min(30000 * 2 ** Math.min(command.attempt_count, 7), 3600000),
      ).toISOString()
    : null;
  database
    .prepare(`
      UPDATE outbox SET state = ?, server_response = ?, error_reason = ?,
        next_attempt_at = ?
      WHERE command_id = ?
    `)
    .run(
      retryable ? 'queued' : 'conflict',
      JSON.stringify(result),
      result.message ?? 'The backend rejected this command.',
      nextAttempt,
      command.command_id,
    );
}

async function syncOutbox(config: { apiBaseUrl: string; token: string }) {
  if (!database) throw new Error('Local database is not ready');
  const now = new Date().toISOString();
  const commands = database
    .prepare(`
      SELECT command_id, command_type, command_version, payload_json,
             related_entity_uuid, attempt_count
      FROM outbox
      WHERE state = 'queued'
        AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
      ORDER BY local_sequence ASC
      LIMIT 50
    `)
    .all(now) as OutboxCommand[];
  if (!commands.length) return;

  const markSending = database.prepare(`
    UPDATE outbox SET state = 'sending', attempt_count = attempt_count + 1
    WHERE command_id = ? AND state = 'queued'
  `);
  for (const command of commands) markSending.run(command.command_id);

  try {
    const response = await requestJson(
      `${config.apiBaseUrl}/desktop-sync/v1/commands`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          commands: commands.map((command) => ({
            command_id: command.command_id,
            command_type: command.command_type,
            command_version: command.command_version,
            related_entity_uuid: command.related_entity_uuid,
            payload: JSON.parse(command.payload_json) as unknown,
          })),
        }),
      },
      'Offline changes sync',
    );
    if (!Array.isArray(response.results)) {
      throw new Error('Backend returned an invalid command sync response');
    }
    const results = response.results as SyncCommandResult[];
    const resultById = new Map(
      results.map((result) => [result.command_id, result]),
    );
    for (const command of commands) {
      const result = resultById.get(command.command_id);
      if (result) {
        applyOutboxResult(command, result);
      } else {
        applyOutboxResult(command, {
          command_id: command.command_id,
          status: 'rejected',
          retryable: true,
          message: 'Backend did not return a result for this command.',
        });
      }
    }
  } catch (error) {
    const nextAttempt = new Date(Date.now() + 30000).toISOString();
    database
      .prepare(`
        UPDATE outbox SET state = 'queued', error_reason = ?,
          next_attempt_at = ? WHERE state = 'sending'
      `)
      .run(
        error instanceof Error ? error.message : 'Offline changes sync failed',
        nextAttempt,
      );
    throw error;
  }
}

let activeSync: Promise<{ connected: boolean; syncedAt: string }> | null = null;
let nextAutomaticSyncAt = 0;
let automaticSyncRetryMs = 30_000;

function runSync() {
  if (activeSync) return activeSync;
  activeSync = syncBootstrap().finally(() => {
    activeSync = null;
  });
  return activeSync;
}

function runAutomaticSync() {
  if (activeSync) return;
  void runSync()
    .then(() => {
      automaticSyncRetryMs = 30_000;
      nextAutomaticSyncAt = Date.now() + 5 * 60_000;
    })
    .catch((error: unknown) => {
      console.error('Automatic desktop sync failed:', error);
      nextAutomaticSyncAt = Date.now() + automaticSyncRetryMs;
      automaticSyncRetryMs = Math.min(automaticSyncRetryMs * 2, 5 * 60_000);
    });
}

async function syncBootstrap() {
  try {
    const config = readSyncConfig();
    if (!config)
      throw new Error('Pair this desktop with the pharmacy server first');
    if (!net.isOnline()) throw new Error('No internet connection is available');

    await syncOutbox(config);

    const snapshot = await requestJson<BootstrapSnapshot>(
      `${config.apiBaseUrl}/desktop-sync/v1/bootstrap`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.token}` },
      },
      'Server sync',
    );
    if (
      snapshot.schema_version !== 1 ||
      !Array.isArray(snapshot.products) ||
      !Array.isArray(snapshot.variants) ||
      !Array.isArray(snapshot.units) ||
      !Array.isArray(snapshot.batches) ||
      !Array.isArray(snapshot.suppliers) ||
      !Array.isArray(snapshot.customers) ||
      !Array.isArray(snapshot.banks)
    ) {
      throw new Error('Server returned an unsupported bootstrap response');
    }
    applyBootstrap(snapshot);
    return { connected: true, syncedAt: new Date().toISOString() };
  } catch (error) {
    if (database) {
      database
        .prepare('UPDATE sync_state SET sync_error = ? WHERE id = 1')
        .run(error instanceof Error ? error.message : 'Desktop sync failed');
    }
    throw error;
  }
}

function normalizePhone(value: string | null | undefined) {
  const phone = (value ?? '').replace(/[^\d+]/g, '');
  return phone || null;
}

function normalizeApiBaseUrl(value: string) {
  const apiBaseUrl = value.trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    throw new Error('Enter a valid server URL');
  }
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const octets = url.hostname.split('.').map(Number);
  const privateIpv4 =
    octets.length === 4 &&
    octets.every(
      (octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255,
    ) &&
    (octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168));
  const insecureLanHttp =
    url.protocol === 'http:' &&
    process.env.ALLOW_INSECURE_LAN_HTTP === 'true' &&
    privateIpv4;
  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && (localHost || insecureLanHttp))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Use HTTPS, or set ALLOW_INSECURE_LAN_HTTP=true for a private IPv4 HTTP test server',
    );
  }
  return apiBaseUrl;
}

async function requestJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit,
  action: string,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
      const origin = new URL(url).origin;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`${action} timed out while contacting ${origin}`);
      }
      const cause =
        error instanceof Error && 'cause' in error ? error.cause : undefined;
      const detail =
        cause instanceof Error
          ? cause.message
          : cause !== null &&
              typeof cause === 'object' &&
              'code' in cause &&
              typeof cause.code === 'string'
            ? cause.code
            : error instanceof Error && error.message !== 'fetch failed'
              ? error.message
              : '';
      throw new Error(
        `${action} could not reach the backend at ${origin}${detail ? ` (${detail.slice(0, 180)})` : ''}. Check that the backend is running and the server URL is correct.`,
      );
    }
    const text = await response.text();
    let result: unknown = null;
    if (text) {
      try {
        result = JSON.parse(text) as unknown;
      } catch {
        result = text;
      }
    }
    if (!response.ok) {
      const bodyMessage =
        typeof result === 'object' && result !== null && 'message' in result
          ? result.message
          : null;
      const message = Array.isArray(bodyMessage)
        ? bodyMessage.join(' ')
        : typeof bodyMessage === 'string'
          ? bodyMessage
          : typeof result === 'string'
            ? result.slice(0, 300)
            : `${action} failed (${response.status})`;
      throw new Error(message);
    }
    if (
      typeof result !== 'object' ||
      result === null ||
      Array.isArray(result)
    ) {
      throw new Error(`${action} returned an invalid response`);
    }
    return result as T;
  } finally {
    clearTimeout(timeout);
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  database = openDatabase();
  createWindow();
  let wasOnline = net.isOnline();
  runAutomaticSync();
  setInterval(() => {
    if (!database) return;
    const online = net.isOnline();
    const reconnected = online && !wasOnline;
    wasOnline = online;
    if (!online || activeSync) return;
    const now = new Date().toISOString();
    const ready = database
      .prepare(`
        SELECT 1 FROM outbox
        WHERE state = 'queued'
          AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
        LIMIT 1
      `)
      .get(now);
    if (ready || reconnected || Date.now() >= nextAutomaticSyncAt) {
      runAutomaticSync();
    }
  }, 15000);

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  database?.close();
  database = null;
});

ipcMain.handle('desktop:get-status', () => {
  if (!database) {
    throw new Error('Local database is not ready');
  }
  const syncState = database
    .prepare(
      'SELECT device_uuid, pull_cursor, last_sync_at, sync_error, account_subject FROM sync_state WHERE id = 1',
    )
    .get() as {
    device_uuid: string;
    pull_cursor: string | null;
    last_sync_at: string | null;
    sync_error: string | null;
    account_subject: string | null;
  };
  const outboxCounts = database
    .prepare(
      "SELECT SUM(CASE WHEN state IN ('queued','sending') THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN state = 'conflict' THEN 1 ELSE 0 END) AS conflicts FROM outbox",
    )
    .get() as { pending: number | null; conflicts: number | null };
  const outboxError = database
    .prepare(`
      SELECT error_reason FROM outbox
      WHERE state IN ('queued', 'conflict') AND error_reason IS NOT NULL
      ORDER BY local_sequence DESC LIMIT 1
    `)
    .get() as { error_reason: string } | undefined;
  const configRows = database
    .prepare('SELECT key, value FROM app_config WHERE key IN (?, ?, ?)')
    .all('api_base_url', 'device_token_encrypted', 'device_role') as Array<{
    key: string;
    value: string;
  }>;
  const configuredKeys = new Set(configRows.map((row) => row.key));
  const deviceRole = configRows.find((row) => row.key === 'device_role')?.value;
  return {
    databaseReady: true,
    databasePath: path.join(app.getPath('userData'), 'pharmacy.sqlite'),
    deviceUuid: syncState.device_uuid,
    pullCursor: syncState.pull_cursor,
    lastSyncAt: syncState.last_sync_at,
    syncError: syncState.sync_error,
    outboxError: outboxError?.error_reason ?? null,
    pendingCount: outboxCounts.pending ?? 0,
    conflictCount: outboxCounts.conflicts ?? 0,
    role:
      deviceRole === 'owner' || deviceRole === 'cashier' ? deviceRole : null,
    configured:
      configuredKeys.has('api_base_url') &&
      configuredKeys.has('device_token_encrypted'),
    connected:
      configuredKeys.has('api_base_url') &&
      configuredKeys.has('device_token_encrypted') &&
      syncState.last_sync_at !== null,
    online: net.isOnline(),
  };
});

ipcMain.handle('desktop:login-and-pair', async (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  if (!payload || typeof payload !== 'object') {
    throw new Error('Enter your email and password');
  }
  if (!('email' in payload) || !('password' in payload)) {
    throw new Error('Enter your email and password');
  }
  const input = payload as { email: unknown; password: unknown };
  if (typeof input.email !== 'string' || typeof input.password !== 'string') {
    throw new Error('Enter a valid email and password');
  }
  if (!input.email.trim() || !input.password) {
    throw new Error('Email and password are required');
  }
  const apiBaseUrl = normalizeApiBaseUrl(
    process.env.API_BASE_URL ?? 'http://localhost:3006',
  );
  if (!net.isOnline()) throw new Error('Connect to the internet to sign in');
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS secure storage is unavailable on this device');
  }
  const login = await requestJson(
    `${apiBaseUrl}/auth/login`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: input.email.trim(),
        password: input.password,
      }),
    },
    'Login',
  );
  if (typeof login.access_token !== 'string') {
    throw new Error('Backend login did not return an access token');
  }
  const syncState = database
    .prepare('SELECT device_uuid FROM sync_state WHERE id = 1')
    .get() as { device_uuid: string };
  const pairedDevice = await requestJson(
    `${apiBaseUrl}/desktop-sync/v1/devices`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${login.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        device_uuid: syncState.device_uuid,
        name: `Pharmacy Desktop ${syncState.device_uuid.slice(0, 8)}`,
      }),
    },
    'Device pairing',
  );
  if (
    typeof pairedDevice.token !== 'string' ||
    !/^dsk_[a-f0-9]{64}$/i.test(pairedDevice.token)
  ) {
    throw new Error('Device pairing returned an invalid token');
  }
  if (pairedDevice.role !== 'owner' && pairedDevice.role !== 'cashier') {
    throw new Error('Device pairing returned an invalid account role');
  }
  const encryptedToken = safeStorage
    .encryptString(pairedDevice.token)
    .toString('base64');
  database
    .prepare(`
      INSERT INTO app_config (key, value) VALUES ('api_base_url', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)
    .run(apiBaseUrl);
  database
    .prepare(`
      INSERT INTO app_config (key, value) VALUES ('device_token_encrypted', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)
    .run(encryptedToken);
  database
    .prepare(`
      INSERT INTO app_config (key, value) VALUES ('device_role', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)
    .run(pairedDevice.role);
  return runSync();
});

ipcMain.handle('desktop:sync-now', () => runSync());

ipcMain.handle('desktop:forget-device-credentials', () => {
  if (!database) throw new Error('Local database is not ready');
  database
    .prepare(
      "DELETE FROM app_config WHERE key IN ('api_base_url', 'device_token_encrypted', 'device_role')",
    )
    .run();
  database
    .prepare('UPDATE sync_state SET last_sync_at = NULL WHERE id = 1')
    .run();
  return { forgotten: true };
});

function requireOwnerDevice() {
  if (!database) throw new Error('Local database is not ready');
  const row = database
    .prepare("SELECT value FROM app_config WHERE key = 'device_role'")
    .get() as { value: string } | undefined;
  if (row?.value !== 'owner') {
    throw new Error('Only an owner device can perform this action');
  }
}

ipcMain.handle('desktop:search', (_event, query: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const search = typeof query === 'string' ? query.trim() : '';
  const displayName = `CASE
    WHEN NULLIF(trim(p.name), '') IS NOT NULL THEN
      trim(p.name) || CASE
        WHEN NULLIF(trim(COALESCE(NULLIF(trim(v.strength), ''), p.strength)), '') IS NULL THEN ''
        ELSE ' ' || trim(COALESCE(NULLIF(trim(v.strength), ''), p.strength))
      END
    ELSE v.name
  END`;
  const where = search
    ? `AND (
        v.name LIKE ? OR p.name LIKE ? OR v.barcode LIKE ?
        OR v.strength LIKE ? OR v.dosage_form LIKE ?
        OR EXISTS (
          SELECT 1 FROM barcodes b
          WHERE b.variant_client_id = v.client_id AND b.code LIKE ?
        )
        OR ${displayName} LIKE ?
        OR REPLACE(LOWER(${displayName}), ' ', '') LIKE REPLACE(LOWER(?), ' ', '')
      )`
    : '';
  const ordering = search
    ? `ORDER BY
        CASE
          WHEN p.name COLLATE NOCASE = ? THEN 0
          WHEN p.name LIKE ? THEN 1
          WHEN p.name LIKE ? THEN 2
          ELSE 3
        END,
        CASE
          WHEN COALESCE(v.stock_quantity, 0) > 0 AND EXISTS (
            SELECT 1 FROM variant_units u
            WHERE u.variant_client_id = v.client_id
              AND u.is_sellable = 1 AND u.price_minor IS NOT NULL
          ) THEN 0
          WHEN EXISTS (
            SELECT 1 FROM variant_units u
            WHERE u.variant_client_id = v.client_id
              AND u.is_sellable = 1 AND u.price_minor IS NOT NULL
          ) THEN 1
          ELSE 2
        END,
        p.name COLLATE NOCASE, v.name COLLATE NOCASE`
    : 'ORDER BY p.name COLLATE NOCASE, v.name COLLATE NOCASE';
  const term = `%${search}%`;
  const params = search
    ? [
        term,
        term,
        term,
        term,
        term,
        term,
        term,
        term,
        search,
        `${search}%`,
        term,
      ]
    : [];
  const rows = database
    .prepare(`
    SELECT v.client_id,
           ${displayName} AS name,
           v.barcode, v.stock_quantity,
           v.minimum_price_minor, v.mrp_minor,
           COALESCE(NULLIF(trim(v.strength), ''), p.strength) AS strength,
           COALESCE(NULLIF(trim(v.dosage_form), ''), p.dosage_form) AS dosage_form
    FROM variants v
    LEFT JOIN products p ON p.client_id = v.product_client_id
    WHERE v.is_active = 1 ${where}
    ${ordering}
    LIMIT 20
  `)
    .all(...params) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    ...row,
    units: database!
      .prepare(`
      SELECT client_id, name, qty_in_base, price_minor, is_sellable, is_default
      FROM variant_units
      WHERE variant_client_id = ? AND is_sellable = 1 AND price_minor IS NOT NULL
      ORDER BY is_default DESC, name
    `)
      .all(row.client_id),
  }));
});

ipcMain.handle('desktop:create-medicine', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  requireOwnerDevice();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Enter valid medicine details');
  }
  const input = payload as {
    brand_name?: unknown;
    manufacturer_name?: unknown;
    generic_name?: unknown;
    type?: unknown;
    dosage_form?: unknown;
    strength?: unknown;
    pack_size?: unknown;
    base_unit?: unknown;
  };
  const brandName =
    typeof input.brand_name === 'string' ? input.brand_name.trim() : '';
  const manufacturerName =
    typeof input.manufacturer_name === 'string'
      ? input.manufacturer_name.trim()
      : '';
  const genericName =
    typeof input.generic_name === 'string'
      ? input.generic_name.trim() || null
      : null;
  const dosageForm =
    typeof input.dosage_form === 'string' ? input.dosage_form.trim() : '';
  const strength =
    typeof input.strength === 'string' ? input.strength.trim() || null : null;
  const productType = input.type === 'herbal' ? 'herbal' : 'allopathic';
  const baseUnit =
    typeof input.base_unit === 'string' ? input.base_unit.trim() : '';
  const packSize =
    input.pack_size === '' || input.pack_size == null
      ? null
      : Number(input.pack_size);
  if (!brandName || brandName.length > 255) {
    throw new Error(
      'Medicine name is required and must be 255 characters or fewer',
    );
  }
  if (input.generic_name != null && typeof input.generic_name !== 'string') {
    throw new Error('Enter a valid generic name');
  }
  if (genericName && genericName.length > 255) {
    throw new Error('Generic name must be 255 characters or fewer');
  }
  if (
    input.type != null &&
    input.type !== 'allopathic' &&
    input.type !== 'herbal'
  ) {
    throw new Error('Choose a valid medicine type');
  }
  if (!manufacturerName || manufacturerName.length > 255) {
    throw new Error(
      'Manufacturer is required and must be 255 characters or fewer',
    );
  }
  if (!dosageForm || dosageForm.length > 100) {
    throw new Error(
      'Dosage form is required and must be 100 characters or fewer',
    );
  }
  if (strength && strength.length > 100) {
    throw new Error('Strength must be 100 characters or fewer');
  }
  if (
    ![
      'tablet',
      'capsule',
      'vial',
      'sachet',
      'bottle',
      'tube',
      'piece',
    ].includes(baseUnit)
  ) {
    throw new Error('Choose a valid base unit');
  }
  if (
    packSize !== null &&
    (!Number.isSafeInteger(packSize) || packSize < 1 || packSize > 100_000)
  ) {
    throw new Error('Pack size must be a whole number from 1 to 100000');
  }

  const productClientId = randomUUID();
  const variantClientId = randomUUID();
  const unitClientId = randomUUID();
  const createdAt = new Date().toISOString();
  const transaction = database.transaction(() => {
    const duplicate = database!
      .prepare(`
        SELECT v.name FROM variants v
        JOIN products p ON p.client_id = v.product_client_id
        WHERE lower(trim(p.name)) = lower(?)
          AND lower(trim(v.dosage_form)) = lower(?)
          AND (
            (v.strength IS NULL AND ? IS NULL) OR
            lower(trim(v.strength)) = lower(?)
          )
          AND v.is_active = 1
        LIMIT 1
      `)
      .get(brandName, dosageForm, strength, strength) as
      | { name: string }
      | undefined;
    if (duplicate) {
      throw new Error(
        `${brandName} ${strength ?? ''} ${dosageForm} already exists`,
      );
    }

    database!
      .prepare(`
        INSERT INTO products (
          client_id, name, strength, dosage_form, is_active, updated_at
        ) VALUES (?, ?, ?, ?, 1, ?)
      `)
      .run(productClientId, brandName, strength, dosageForm, createdAt);
    database!
      .prepare(`
        INSERT INTO variants (
          client_id, product_client_id, name, strength, dosage_form,
          stock_quantity, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, 1, ?)
      `)
      .run(
        variantClientId,
        productClientId,
        brandName,
        strength,
        dosageForm,
        createdAt,
      );
    database!
      .prepare(`
        INSERT INTO variant_units (
          client_id, variant_client_id, name, qty_in_base, price_minor,
          is_sellable, is_default
        ) VALUES (?, ?, ?, 1, NULL, 1, 1)
      `)
      .run(unitClientId, variantClientId, baseUnit);

    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'variant.create', ?, ?, ?, 'queued', ?)
      `)
      .run(
        randomUUID(),
        JSON.stringify({
          product_client_id: productClientId,
          variant_client_id: variantClientId,
          brand_name: brandName,
          manufacturer_name: manufacturerName,
          generic_name: genericName,
          type: productType,
          dosage_form: dosageForm,
          strength,
          pack_size: packSize,
        }),
        sequence,
        variantClientId,
        createdAt,
      );
  });
  transaction();
  return {
    client_id: variantClientId,
    name: `${brandName}${strength ? ` ${strength}` : ''}`,
    barcode: '',
    stock_quantity: 0,
    minimum_price_minor: null,
    mrp_minor: null,
    strength: strength ?? '',
    dosage_form: dosageForm,
    units: [
      {
        client_id: unitClientId,
        name: baseUnit,
        qty_in_base: 1,
        price_minor: null,
        is_sellable: 1,
        is_default: 1,
      },
    ],
  };
});

ipcMain.handle('desktop:list-favourites', () => {
  if (!database) throw new Error('Local database is not ready');
  const rows = database
    .prepare(`
      WITH favourites AS (
        SELECT si.variant_client_id, SUM(si.quantity) AS sold
        FROM sale_items si
        JOIN sales s ON s.client_id = si.sale_client_id
        JOIN variants available_variant
          ON available_variant.client_id = si.variant_client_id
        WHERE julianday(s.created_at) >= julianday('now', '-30 days')
          AND s.status <> 'voided'
          AND available_variant.is_active = 1
          AND available_variant.stock_quantity > 0
          AND EXISTS (
            SELECT 1 FROM variant_units u
            WHERE u.variant_client_id = available_variant.client_id
              AND u.is_sellable = 1
              AND u.price_minor IS NOT NULL
          )
        GROUP BY si.variant_client_id
        ORDER BY sold DESC
        LIMIT 18
      )
      SELECT v.client_id,
             CASE
               WHEN NULLIF(trim(p.name), '') IS NOT NULL THEN
                 trim(p.name) || CASE
                   WHEN NULLIF(trim(COALESCE(NULLIF(trim(v.strength), ''), p.strength)), '') IS NULL THEN ''
                   ELSE ' ' || trim(COALESCE(NULLIF(trim(v.strength), ''), p.strength))
                 END
               ELSE v.name
             END AS name,
             v.barcode, v.stock_quantity,
             v.minimum_price_minor, v.mrp_minor,
             COALESCE(NULLIF(trim(v.strength), ''), p.strength) AS strength,
             COALESCE(NULLIF(trim(v.dosage_form), ''), p.dosage_form) AS dosage_form
      FROM favourites f
      JOIN variants v ON v.client_id = f.variant_client_id
      LEFT JOIN products p ON p.client_id = v.product_client_id
      WHERE v.is_active = 1
        AND v.stock_quantity > 0
        AND EXISTS (
          SELECT 1 FROM variant_units u
          WHERE u.variant_client_id = v.client_id
            AND u.is_sellable = 1
            AND u.price_minor IS NOT NULL
        )
      ORDER BY f.sold DESC
    `)
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    ...row,
    units: database!
      .prepare(`
        SELECT client_id, name, qty_in_base, price_minor, is_sellable, is_default
        FROM variant_units
        WHERE variant_client_id = ? AND is_sellable = 1 AND price_minor IS NOT NULL
        ORDER BY is_default DESC, name
      `)
      .all(row.client_id),
  }));
});

ipcMain.handle('desktop:list-banks', () => {
  if (!database) throw new Error('Local database is not ready');
  return database
    .prepare('SELECT name FROM banks WHERE is_active = 1 ORDER BY name')
    .all() as Array<{ name: string }>;
});

ipcMain.handle('desktop:search-customers', (_event, query: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const search = typeof query === 'string' ? query.trim() : '';
  const pattern = `%${search}%`;
  return database
    .prepare(`
      SELECT client_id, name, phone, due_balance_minor
      FROM customers
      WHERE is_active = 1 AND (? = '' OR name LIKE ? OR phone LIKE ?)
      ORDER BY name
      LIMIT 20
    `)
    .all(search, pattern, pattern);
});

ipcMain.handle(
  'desktop:list-customer-due-sales',
  (_event, customerId: unknown) => {
    if (!database) throw new Error('Local database is not ready');
    if (typeof customerId !== 'string' || !customerId.trim()) {
      throw new Error('Select a customer');
    }
    return database
      .prepare(`
      SELECT s.client_id, s.invoice_reference, s.due_minor, s.created_at,
             s.status,
             group_concat(
               COALESCE(si.variant_name_snapshot, v.name) || ' × ' || si.quantity,
               ', '
             ) AS medicines
      FROM sales s
      LEFT JOIN sale_items si ON si.sale_client_id = s.client_id
      LEFT JOIN variants v ON v.client_id = si.variant_client_id
      WHERE s.customer_client_id = ? AND s.due_minor > 0
        AND s.status <> 'voided'
      GROUP BY s.client_id
      ORDER BY s.created_at ASC, s.client_id ASC
    `)
      .all(customerId);
  },
);

ipcMain.handle('desktop:collect-due', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const input = payload as {
    customer_id: string;
    amount_minor: number;
    method: 'cash' | 'bkash';
    bkash_trx_id?: string;
    note?: string;
  };
  if (!input.customer_id) throw new Error('Select a customer');
  if (!Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
    throw new Error('Enter a payment amount greater than zero');
  }
  if (input.method !== 'cash' && input.method !== 'bkash') {
    throw new Error('Choose cash or bKash');
  }
  if (input.bkash_trx_id && input.bkash_trx_id.trim().length > 30) {
    throw new Error('bKash TrxID must be 30 characters or fewer');
  }

  return database.transaction(() => {
    const customer = database!
      .prepare(`
        SELECT name, due_balance_minor
        FROM customers
        WHERE client_id = ? AND is_active = 1
      `)
      .get(input.customer_id) as
      | { name: string; due_balance_minor: number }
      | undefined;
    if (!customer) throw new Error('Customer is no longer available');
    if (input.amount_minor > customer.due_balance_minor) {
      throw new Error('Payment cannot be more than the customer balance');
    }

    const update = database!
      .prepare(`
        UPDATE customers
        SET due_balance_minor = due_balance_minor - ?
        WHERE client_id = ? AND due_balance_minor >= ?
      `)
      .run(input.amount_minor, input.customer_id, input.amount_minor);
    if (update.changes !== 1) {
      throw new Error('Customer balance changed. Refresh and try again');
    }
    const paymentId = randomUUID();
    const reference = `LOCAL-PAY-${randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date().toISOString();
    const paymentInsert = database!.prepare(`
      INSERT INTO due_payments (
        client_id, customer_client_id, sale_client_id, amount_minor,
        method, bkash_trx_id, receipt_reference, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let remainingPayment = input.amount_minor;
    const openSales = database!
      .prepare(`
        SELECT client_id, due_minor FROM sales
        WHERE customer_client_id = ? AND due_minor > 0
        ORDER BY created_at, client_id
      `)
      .all(input.customer_id) as Array<{
      client_id: string;
      due_minor: number;
    }>;
    for (const sale of openSales) {
      if (!remainingPayment) break;
      const applied = Math.min(remainingPayment, sale.due_minor);
      database!
        .prepare(
          'UPDATE sales SET due_minor = due_minor - ? WHERE client_id = ? AND due_minor >= ?',
        )
        .run(applied, sale.client_id, applied);
      paymentInsert.run(
        randomUUID(),
        input.customer_id,
        sale.client_id,
        applied,
        input.method,
        input.method === 'bkash'
          ? input.bkash_trx_id?.trim().toUpperCase() || null
          : null,
        reference,
        input.note?.trim() || null,
        createdAt,
      );
      remainingPayment -= applied;
    }
    if (remainingPayment > 0) {
      paymentInsert.run(
        randomUUID(),
        input.customer_id,
        null,
        remainingPayment,
        input.method,
        input.method === 'bkash'
          ? input.bkash_trx_id?.trim().toUpperCase() || null
          : null,
        reference,
        input.note?.trim() || null,
        createdAt,
      );
    }
    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'customer.due_payment', ?, ?, ?, 'queued', ?)
      `)
      .run(
        randomUUID(),
        JSON.stringify({
          client_id: paymentId,
          customer_client_id: input.customer_id,
          amount_minor: input.amount_minor,
          method: input.method,
          bkash_trx_id: input.bkash_trx_id?.trim().toUpperCase() || null,
          receipt_reference: reference,
        }),
        sequence,
        input.customer_id,
        createdAt,
      );
    return {
      client_id: paymentId,
      receipt_reference: reference,
      customer_name: customer.name,
      remaining_balance_minor: customer.due_balance_minor - input.amount_minor,
    };
  })();
});

ipcMain.handle('desktop:save-held', (_event, basket: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const id = randomUUID();
  database
    .prepare(
      'INSERT INTO held_sales (client_id, basket_json, created_at) VALUES (?, ?, ?)',
    )
    .run(id, JSON.stringify(basket), new Date().toISOString());
  return { client_id: id };
});

ipcMain.handle('desktop:list-held', () => {
  if (!database) throw new Error('Local database is not ready');
  return database
    .prepare(
      'SELECT client_id, basket_json, created_at FROM held_sales ORDER BY created_at DESC',
    )
    .all();
});

ipcMain.handle('desktop:delete-held', (_event, heldId: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  if (typeof heldId !== 'string' || !heldId) {
    throw new Error('Invalid held basket');
  }
  const result = database
    .prepare('DELETE FROM held_sales WHERE client_id = ?')
    .run(heldId);
  if (result.changes !== 1) throw new Error('Held basket was not found');
  return { deleted: true };
});

ipcMain.handle('desktop:checkout', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const input = payload as {
    items?: Array<{
      variant_id: string;
      unit_id: string;
      quantity: number;
      unit_price?: number;
    }>;
    payment_method: 'cash' | 'bkash' | 'bank' | 'due';
    amount_tendered_minor?: number;
    discount_minor?: number;
    bkash_trx_id?: string;
    bank_name?: string;
    customer_phone?: string;
    customer_client_id?: string;
    customer?: { name: string; phone: string };
    paid_now_minor?: number;
    paid_now_method?: 'cash' | 'bkash';
  };
  if (!input.items?.length) throw new Error('Add at least one medicine');
  if (!['cash', 'bkash', 'bank', 'due'].includes(input.payment_method)) {
    throw new Error('Choose a payment method');
  }
  const optionalCustomerPhone = input.customer_phone?.trim() || null;
  if (optionalCustomerPhone && optionalCustomerPhone.length > 20) {
    throw new Error('Customer phone number must be 20 characters or fewer');
  }

  const transaction = database.transaction(() => {
    const seenVariantUnits = new Set<string>();
    const items = input.items!.map((item) => {
      if (
        !item.variant_id ||
        !item.unit_id ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0
      ) {
        throw new Error('Choose a valid medicine and quantity');
      }
      const variantUnitKey = `${item.variant_id}:${item.unit_id}`;
      if (seenVariantUnits.has(variantUnitKey)) {
        throw new Error('Each selling unit can only appear once in the basket');
      }
      seenVariantUnits.add(variantUnitKey);
      const unit = database!
        .prepare(`
          SELECT u.name AS unit_name, u.qty_in_base, u.price_minor,
                 u.is_sellable, v.name AS variant_name, v.stock_quantity,
                 v.minimum_price_minor
          FROM variant_units u
          JOIN variants v ON v.client_id = u.variant_client_id
          WHERE u.client_id = ? AND u.variant_client_id = ?
            AND u.is_sellable = 1 AND v.is_active = 1
        `)
        .get(item.unit_id, item.variant_id) as
        | {
            unit_name: string;
            qty_in_base: number;
            price_minor: number | null;
            is_sellable: number;
            variant_name: string;
            stock_quantity: number;
            minimum_price_minor: number | null;
          }
        | undefined;
      if (!unit)
        throw new Error('Medicine or selling unit is no longer available');
      if (unit.price_minor === null) {
        throw new Error(`${unit.variant_name} has no selling price`);
      }
      if (
        item.unit_price !== undefined &&
        item.unit_price !== unit.price_minor
      ) {
        throw new Error(
          `The price for ${unit.variant_name} changed. Add it again.`,
        );
      }
      return {
        ...item,
        unit_name: unit.unit_name,
        unit_price: unit.price_minor,
        qty_in_base: unit.qty_in_base,
        variant_name: unit.variant_name,
        stock_quantity: unit.stock_quantity,
        minimum_price_minor: unit.minimum_price_minor,
      };
    });
    const saleId = randomUUID();
    const sequence =
      (
        database!.prepare('SELECT COUNT(*) AS count FROM sales').get() as {
          count: number;
        }
      ).count + 1;
    const reference = `LOCAL-${randomUUID().slice(0, 4).toUpperCase()}-${String(sequence).padStart(5, '0')}`;
    const lineTotals = items.map((item) =>
      roundUpToWholeTakaMinor(item.quantity * item.unit_price),
    );
    const subtotal = lineTotals.reduce((sum, lineTotal) => sum + lineTotal, 0);
    if (!Number.isSafeInteger(subtotal)) {
      throw new Error('Sale total is outside the supported range');
    }
    const requestedDiscount = input.discount_minor ?? 0;
    if (
      !Number.isSafeInteger(requestedDiscount) ||
      requestedDiscount < 0 ||
      requestedDiscount > subtotal ||
      requestedDiscount % 100 !== 0
    ) {
      throw new Error('Discount must be between zero and the subtotal');
    }
    const discountShares = allocateProportionally(
      requestedDiscount / 100,
      lineTotals,
    ).map((share) => share * 100);
    const lineDiscounts = items.map((item, index) => {
      const minimumTotal =
        (item.minimum_price_minor ?? 0) * item.qty_in_base * item.quantity;
      const capacity =
        Math.floor(Math.max(0, lineTotals[index] - minimumTotal) / 100) * 100;
      return Math.min(discountShares[index], capacity);
    });
    const discount = lineDiscounts.reduce((sum, amount) => sum + amount, 0);
    const gross = subtotal - discount;
    const tendered =
      input.payment_method === 'cash'
        ? (input.amount_tendered_minor ?? gross)
        : null;
    if (
      tendered !== null &&
      (!Number.isSafeInteger(tendered) || tendered < gross)
    ) {
      throw new Error('Cash tendered is less than the sale total');
    }

    let customerId: string | null = null;
    let customerName: string | null = null;
    let customerPhone: string | null = optionalCustomerPhone;
    if (input.payment_method === 'due') {
      if (input.customer_client_id) {
        const customer = database!
          .prepare(`
            SELECT client_id, name, phone
            FROM customers
            WHERE client_id = ? AND is_active = 1 AND phone IS NOT NULL AND trim(phone) != ''
          `)
          .get(input.customer_client_id) as
          | { client_id: string; name: string; phone: string }
          | undefined;
        if (!customer) throw new Error('Select a customer with a phone number');
        customerId = customer.client_id;
        customerName = customer.name;
        customerPhone = customer.phone;
      } else {
        const name = input.customer?.name.trim();
        const phone = input.customer?.phone.trim();
        if (!name || !phone) {
          throw new Error(
            'A due sale requires a customer name and phone number',
          );
        }
        const normalizedPhone = normalizePhone(phone)!;
        const existingCustomers = database!
          .prepare(
            'SELECT client_id, phone, is_active FROM customers WHERE phone IS NOT NULL',
          )
          .all() as Array<{
          client_id: string;
          phone: string;
          is_active: number;
        }>;
        const existing = existingCustomers.find(
          (customer) => normalizePhone(customer.phone) === normalizedPhone,
        );
        if (existing?.is_active === 1) {
          throw new Error(
            'This phone number already belongs to a customer. Select that customer.',
          );
        }
        if (existing) {
          throw new Error(
            'This phone number belongs to an inactive customer. Use another number.',
          );
        }
        customerId = randomUUID();
        customerName = name;
        customerPhone = normalizedPhone;
        database!
          .prepare(
            'INSERT INTO customers (client_id, name, phone, due_balance_minor, is_active) VALUES (?, ?, ?, 0, 1)',
          )
          .run(customerId, name, normalizedPhone);
        const customerCommandId = randomUUID();
        const customerSequence =
          (
            database!
              .prepare(
                'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
              )
              .get() as { sequence: number }
          ).sequence + 1;
        database!
          .prepare(`
            INSERT INTO outbox (
              command_id, command_type, payload_json, local_sequence,
              related_entity_uuid, state, created_at
            ) VALUES (?, 'customer.create', ?, ?, ?, 'queued', ?)
          `)
          .run(
            customerCommandId,
            JSON.stringify({
              client_id: customerId,
              name,
              phone: normalizedPhone,
            }),
            customerSequence,
            customerId,
            new Date().toISOString(),
          );
      }
    }
    const paidNow =
      input.payment_method === 'due' ? (input.paid_now_minor ?? 0) : 0;
    if (!Number.isSafeInteger(paidNow) || paidNow < 0 || paidNow >= gross) {
      if (input.payment_method === 'due' && paidNow >= gross) {
        throw new Error('The amount paid now must be less than the sale total');
      }
      throw new Error('Enter a valid amount paid now');
    }
    if (
      input.payment_method === 'due' &&
      paidNow > 0 &&
      input.paid_now_method !== 'cash' &&
      input.paid_now_method !== 'bkash'
    ) {
      throw new Error('Choose how the partial payment was received');
    }
    if (
      input.payment_method === 'bkash' &&
      input.bkash_trx_id &&
      input.bkash_trx_id.trim().length > 30
    ) {
      throw new Error('bKash TrxID must be 30 characters or fewer');
    }
    if (input.payment_method === 'bank') {
      const bankName = input.bank_name?.trim();
      if (!bankName) throw new Error('Enter or select a bank');
    }
    const paid = input.payment_method === 'due' ? paidNow : gross;
    const due = gross - paid;
    const change = tendered === null ? 0 : tendered - gross;
    const now = new Date().toISOString();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
    }).format(new Date());

    database!
      .prepare(`
      INSERT INTO sales (
        client_id, invoice_reference, status, payment_method,
        customer_client_id, amount_tendered_minor, customer_phone_snapshot,
        change_minor, bkash_trx_id,
        bank_name, gross_total_minor, discount_minor, paid_minor, due_minor,
        created_at
      ) VALUES (?, ?, 'local_pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .run(
        saleId,
        reference,
        input.payment_method,
        customerId,
        tendered,
        customerPhone,
        change,
        input.payment_method === 'bkash' ||
          (input.payment_method === 'due' &&
            input.paid_now_method === 'bkash' &&
            paidNow > 0)
          ? input.bkash_trx_id?.trim().toUpperCase() || null
          : null,
        input.payment_method === 'bank' ? input.bank_name?.trim() : null,
        gross,
        discount,
        paid,
        due,
        now,
      );

    const itemInsert = database!.prepare(`
      INSERT INTO sale_items (
        client_id, sale_client_id, variant_client_id, unit_name,
        quantity, qty_in_base, unit_price_minor, variant_name_snapshot,
        line_total_minor, discount_minor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const movementInsert = database!.prepare(`
      INSERT INTO stock_movements (
        client_id, variant_client_id, batch_client_id, type, quantity,
        reference_type, reference_client_id, sale_item_client_id, created_at
      ) VALUES (?, ?, ?, 'sale', ?, 'sale', ?, ?, ?)
    `);
    const saleItemClientIds = new Map<string, string>();
    for (const [index, item] of items.entries()) {
      const baseQuantity = item.quantity * item.qty_in_base;
      if (!Number.isSafeInteger(baseQuantity)) {
        throw new Error(`Invalid base quantity for ${item.variant_name}`);
      }
      const batches = database!
        .prepare(`
          SELECT client_id, quantity, expiry_date
          FROM batches
          WHERE variant_client_id = ? AND quantity > 0
          ORDER BY (expiry_date IS NULL), expiry_date, client_id
        `)
        .all(item.variant_id) as Array<{
        client_id: string;
        quantity: number;
        expiry_date: string | null;
      }>;
      const trackedQuantity = batches.reduce(
        (sum, batch) => sum + batch.quantity,
        0,
      );
      const untrackedQuantity = Math.max(
        0,
        item.stock_quantity - trackedQuantity,
      );
      const validBatches = batches.filter(
        (batch) => !batch.expiry_date || batch.expiry_date >= today,
      );
      const availableQuantity =
        untrackedQuantity +
        validBatches.reduce((sum, batch) => sum + batch.quantity, 0);
      if (availableQuantity < baseQuantity) {
        const expiredOnly = batches.some(
          (batch) => batch.expiry_date && batch.expiry_date < today,
        );
        throw new Error(
          expiredOnly
            ? `Only expired stock remains for ${item.variant_name}`
            : `Insufficient stock for ${item.variant_name}`,
        );
      }
      const saleItemId = randomUUID();
      saleItemClientIds.set(`${item.variant_id}:${item.unit_id}`, saleItemId);
      itemInsert.run(
        saleItemId,
        saleId,
        item.variant_id,
        item.unit_name,
        item.quantity,
        item.qty_in_base,
        item.unit_price,
        item.variant_name,
        lineTotals[index],
        lineDiscounts[index],
      );
      let remaining = baseQuantity;
      for (const batch of validBatches) {
        if (!remaining) break;
        const quantity = Math.min(batch.quantity, remaining);
        const update = database!
          .prepare(
            'UPDATE batches SET quantity = quantity - ? WHERE client_id = ? AND quantity >= ?',
          )
          .run(quantity, batch.client_id, quantity);
        if (update.changes !== 1) {
          throw new Error(
            `Stock changed for ${item.variant_name}; retry checkout`,
          );
        }
        movementInsert.run(
          randomUUID(),
          item.variant_id,
          batch.client_id,
          -quantity,
          saleId,
          saleItemId,
          now,
        );
        remaining -= quantity;
      }
      if (remaining > 0) {
        movementInsert.run(
          randomUUID(),
          item.variant_id,
          null,
          -remaining,
          saleId,
          saleItemId,
          now,
        );
      }
      const stockUpdate = database!
        .prepare(
          'UPDATE variants SET stock_quantity = stock_quantity - ? WHERE client_id = ? AND stock_quantity >= ?',
        )
        .run(baseQuantity, item.variant_id, baseQuantity);
      if (stockUpdate.changes !== 1) {
        throw new Error(
          `Stock changed for ${item.variant_name}; retry checkout`,
        );
      }
    }

    if (customerId && due > 0) {
      database!
        .prepare(
          'UPDATE customers SET due_balance_minor = due_balance_minor + ? WHERE client_id = ?',
        )
        .run(due, customerId);
    }
    if (customerId && paidNow > 0) {
      database!
        .prepare(`
          INSERT INTO due_payments (
            client_id, customer_client_id, sale_client_id, amount_minor,
            method, bkash_trx_id, receipt_reference, note, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          randomUUID(),
          customerId,
          saleId,
          paidNow,
          input.paid_now_method,
          input.paid_now_method === 'bkash'
            ? input.bkash_trx_id?.trim().toUpperCase() || null
            : null,
          `LOCAL-PAY-${randomUUID().slice(0, 8).toUpperCase()}`,
          'Partial payment at checkout',
          now,
        );
    }

    let nextSequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    const normalizedPayload = {
      ...input,
      items: items.map((item) => ({
        desktop_item_client_id: saleItemClientIds.get(
          `${item.variant_id}:${item.unit_id}`,
        ),
        variant_id: item.variant_id,
        unit_id: item.unit_id,
        unit_name: item.unit_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        qty_in_base: item.qty_in_base,
      })),
      customer_client_id: customerId,
      customer_phone: customerPhone,
      discount_minor: requestedDiscount,
      payment_method: input.payment_method,
    };
    database!
      .prepare(`
      INSERT INTO outbox (
        command_id, command_type, payload_json, local_sequence,
        related_entity_uuid, state, created_at
      ) VALUES (?, 'sale.checkout', ?, ?, ?, 'queued', ?)
    `)
      .run(
        randomUUID(),
        JSON.stringify(normalizedPayload),
        nextSequence,
        saleId,
        now,
      );

    return {
      client_id: saleId,
      invoice_reference: reference,
      total: gross,
      paid,
      due,
      change,
      payment_method: input.payment_method,
      customer_name: customerName,
      customer_phone: customerPhone,
      amount_tendered: tendered,
    };
  });
  return transaction();
});

ipcMain.handle('desktop:return-sale', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  const input = payload as {
    sale_id: string;
    items: Array<{
      sale_item_id: string;
      quantity: number;
      restock: boolean;
    }>;
    refund_method: 'cash' | 'bkash' | 'due_adjust';
    reason?: string;
  };
  if (!input.sale_id || !input.items?.length) {
    throw new Error('Select at least one sale item to return');
  }
  if (!['cash', 'bkash', 'due_adjust'].includes(input.refund_method)) {
    throw new Error('Choose a valid refund method');
  }

  return database.transaction(() => {
    const sale = database!
      .prepare(`
        SELECT client_id, status, gross_total_minor, discount_minor,
               paid_minor, due_minor, customer_client_id
        FROM sales WHERE client_id = ?
      `)
      .get(input.sale_id) as
      | {
          client_id: string;
          status: string;
          gross_total_minor: number;
          discount_minor: number;
          paid_minor: number;
          due_minor: number;
          customer_client_id: string | null;
        }
      | undefined;
    if (!sale) throw new Error('Sale was not found');
    if (sale.status === 'voided' || sale.status === 'returned') {
      throw new Error('This sale cannot be returned again');
    }

    const saleItems = database!
      .prepare(`
        SELECT client_id, quantity, unit_price_minor, line_total_minor,
               discount_minor
        FROM sale_items
        WHERE sale_client_id = ?
        ORDER BY rowid
      `)
      .all(input.sale_id) as Array<{
      client_id: string;
      quantity: number;
      unit_price_minor: number;
      line_total_minor: number | null;
      discount_minor: number | null;
    }>;
    const legacyDiscountShares = allocateProportionally(
      sale.discount_minor,
      saleItems.map(
        (item) =>
          item.line_total_minor ??
          roundUpToWholeTakaMinor(item.quantity * item.unit_price_minor),
      ),
    );
    const discountBySaleItem = new Map(
      saleItems.map((item, index) => [
        item.client_id,
        item.discount_minor ?? legacyDiscountShares[index],
      ]),
    );

    const seenItems = new Set<string>();
    const returnLines = input.items.map((line) => {
      if (
        !line.sale_item_id ||
        !Number.isSafeInteger(line.quantity) ||
        line.quantity <= 0 ||
        typeof line.restock !== 'boolean'
      ) {
        throw new Error('Enter a valid return quantity');
      }
      if (seenItems.has(line.sale_item_id)) {
        throw new Error('A sale item can only be returned once per request');
      }
      seenItems.add(line.sale_item_id);
      const item = database!
        .prepare(`
          SELECT client_id, variant_client_id, variant_name_snapshot,
                 unit_name, quantity, qty_in_base, unit_price_minor,
                 line_total_minor, discount_minor, returned_quantity
          FROM sale_items
          WHERE client_id = ? AND sale_client_id = ?
        `)
        .get(line.sale_item_id, input.sale_id) as
        | {
            client_id: string;
            variant_client_id: string;
            variant_name_snapshot: string | null;
            unit_name: string;
            quantity: number;
            qty_in_base: number;
            unit_price_minor: number;
            line_total_minor: number | null;
            discount_minor: number | null;
            returned_quantity: number;
          }
        | undefined;
      if (!item) throw new Error('A selected item is not on this sale');
      if (line.quantity > item.quantity - item.returned_quantity) {
        throw new Error(
          `Only ${item.quantity - item.returned_quantity} ${item.unit_name} can still be returned`,
        );
      }
      const lineValue =
        item.line_total_minor ??
        roundUpToWholeTakaMinor(item.unit_price_minor * item.quantity);
      const baseQuantity = line.quantity * item.qty_in_base;
      if (
        !Number.isSafeInteger(lineValue) ||
        !Number.isSafeInteger(baseQuantity)
      ) {
        throw new Error('Return quantity is outside the supported range');
      }
      const lineDiscount =
        item.discount_minor ?? discountBySaleItem.get(item.client_id) ?? 0;
      const lineNet = Math.max(0, lineValue - lineDiscount);
      const previouslyRefunded = (
        database!
          .prepare(`
            SELECT COALESCE(SUM(refund_minor), 0) AS total
            FROM sale_return_items
            WHERE sale_item_client_id = ?
          `)
          .get(item.client_id) as { total: number }
      ).total;
      const refund = Math.min(
        Math.max(0, lineNet - previouslyRefunded),
        Math.ceil((lineNet * line.quantity) / (item.quantity * 100)) * 100,
      );
      return {
        ...line,
        item,
        baseQuantity,
        refund,
      };
    });
    const refundTotal = returnLines.reduce((sum, line) => sum + line.refund, 0);
    if (!Number.isSafeInteger(refundTotal)) {
      throw new Error('Refund total is outside the supported range');
    }

    if (input.refund_method === 'due_adjust') {
      if (!sale.customer_client_id || sale.due_minor < refundTotal) {
        throw new Error('The sale does not have enough customer due to adjust');
      }
      const customerUpdate = database!
        .prepare(`
          UPDATE customers
          SET due_balance_minor = due_balance_minor - ?
          WHERE client_id = ? AND due_balance_minor >= ?
        `)
        .run(refundTotal, sale.customer_client_id, refundTotal);
      if (customerUpdate.changes !== 1) {
        throw new Error('Customer due balance changed. Refresh and retry');
      }
      database!
        .prepare(
          'UPDATE sales SET due_minor = due_minor - ? WHERE client_id = ?',
        )
        .run(refundTotal, sale.client_id);
    } else {
      const previouslyRefunded = (
        database!
          .prepare(`
            SELECT COALESCE(SUM(refund_minor), 0) AS total
            FROM sale_returns
            WHERE sale_client_id = ? AND refund_method IN ('cash', 'bkash')
          `)
          .get(sale.client_id) as { total: number }
      ).total;
      if (refundTotal > sale.paid_minor - previouslyRefunded) {
        throw new Error('Refund exceeds the amount paid for this sale');
      }
    }

    const returnId = randomUUID();
    const reference = `LOCAL-RET-${randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date().toISOString();
    database!
      .prepare(`
        INSERT INTO sale_returns (
          client_id, sale_client_id, return_reference, refund_minor,
          refund_method, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        returnId,
        sale.client_id,
        reference,
        refundTotal,
        input.refund_method,
        input.reason?.trim() || null,
        createdAt,
      );

    const movementInsert = database!.prepare(`
      INSERT INTO stock_movements (
        client_id, variant_client_id, batch_client_id, type, quantity,
        reference_type, reference_client_id, sale_item_client_id, created_at
      ) VALUES (?, ?, ?, 'sale_return', ?, 'return', ?, ?, ?)
    `);
    for (const line of returnLines) {
      database!
        .prepare(`
          INSERT INTO sale_return_items (
            client_id, return_client_id, sale_item_client_id, quantity,
            base_quantity, restock, refund_minor
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          randomUUID(),
          returnId,
          line.item.client_id,
          line.quantity,
          line.baseQuantity,
          line.restock ? 1 : 0,
          line.refund,
        );
      database!
        .prepare(`
          UPDATE sale_items
          SET returned_quantity = returned_quantity + ?
          WHERE client_id = ? AND returned_quantity + ? <= quantity
        `)
        .run(line.quantity, line.item.client_id, line.quantity);

      if (!line.restock) continue;
      const soldBatches = database!
        .prepare(`
          SELECT batch_client_id, -SUM(quantity) AS sold_quantity
          FROM stock_movements
          WHERE sale_item_client_id = ? AND type = 'sale'
          GROUP BY batch_client_id
          ORDER BY (batch_client_id IS NULL), batch_client_id
        `)
        .all(line.item.client_id) as Array<{
        batch_client_id: string | null;
        sold_quantity: number;
      }>;
      const priorReturns = database!
        .prepare(`
          SELECT batch_client_id, SUM(quantity) AS returned_quantity
          FROM stock_movements
          WHERE sale_item_client_id = ? AND type = 'sale_return'
          GROUP BY batch_client_id
        `)
        .all(line.item.client_id) as Array<{
        batch_client_id: string | null;
        returned_quantity: number;
      }>;
      const returnedByBatch = new Map(
        priorReturns.map((row) => [row.batch_client_id, row.returned_quantity]),
      );
      let remaining = line.baseQuantity;
      for (const batch of soldBatches) {
        if (!remaining) break;
        const available =
          batch.sold_quantity -
          (returnedByBatch.get(batch.batch_client_id) ?? 0);
        if (available <= 0) continue;
        const quantity = Math.min(available, remaining);
        if (batch.batch_client_id) {
          const batchUpdate = database!
            .prepare(
              'UPDATE batches SET quantity = quantity + ? WHERE client_id = ?',
            )
            .run(quantity, batch.batch_client_id);
          if (batchUpdate.changes !== 1) {
            throw new Error('The original stock batch is no longer available');
          }
        }
        movementInsert.run(
          randomUUID(),
          line.item.variant_client_id,
          batch.batch_client_id,
          quantity,
          returnId,
          line.item.client_id,
          createdAt,
        );
        remaining -= quantity;
      }
      if (remaining > 0) {
        movementInsert.run(
          randomUUID(),
          line.item.variant_client_id,
          null,
          remaining,
          returnId,
          line.item.client_id,
          createdAt,
        );
      }
      database!
        .prepare(
          'UPDATE variants SET stock_quantity = stock_quantity + ? WHERE client_id = ?',
        )
        .run(line.baseQuantity, line.item.variant_client_id);
    }

    const returnTotals = database!
      .prepare(`
        SELECT SUM(returned_quantity) AS returned
        FROM sale_items WHERE sale_client_id = ?
      `)
      .get(sale.client_id) as { returned: number | null };
    const totalQuantities = database!
      .prepare(
        'SELECT SUM(quantity) AS total FROM sale_items WHERE sale_client_id = ?',
      )
      .get(sale.client_id) as { total: number | null };
    const newStatus =
      returnTotals.returned === totalQuantities.total
        ? 'returned'
        : 'partial_return';
    database!
      .prepare('UPDATE sales SET status = ? WHERE client_id = ?')
      .run(newStatus, sale.client_id);
    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'sale.return', ?, ?, ?, 'queued', ?)
      `)
      .run(
        randomUUID(),
        JSON.stringify({
          client_id: returnId,
          sale_client_id: sale.client_id,
          items: returnLines.map((line) => ({
            sale_item_id: line.item.client_id,
            quantity: line.quantity,
            restock: line.restock,
          })),
          refund_method: input.refund_method,
          reason: input.reason?.trim() || null,
        }),
        sequence,
        sale.client_id,
        createdAt,
      );
    return {
      client_id: returnId,
      return_reference: reference,
      refund_minor: refundTotal,
      status: newStatus,
    };
  })();
});

ipcMain.handle('desktop:void-sale', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  requireOwnerDevice();
  const input = payload as {
    sale_id: string;
    reason: string;
    refund_method?: 'cash' | 'bkash';
  };
  const reason = input.reason?.trim();
  if (!input.sale_id || !reason) {
    throw new Error('Enter a reason before voiding the sale');
  }
  if (
    input.refund_method !== undefined &&
    input.refund_method !== 'cash' &&
    input.refund_method !== 'bkash'
  ) {
    throw new Error('Choose a valid refund method');
  }

  return database.transaction(() => {
    const sale = database!
      .prepare(`
        SELECT client_id, status, created_at, paid_minor, due_minor,
               customer_client_id
        FROM sales WHERE client_id = ?
      `)
      .get(input.sale_id) as
      | {
          client_id: string;
          status: string;
          created_at: string;
          paid_minor: number;
          due_minor: number;
          customer_client_id: string | null;
        }
      | undefined;
    if (!sale) throw new Error('Sale was not found');
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
    }).format(new Date());
    const saleDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
    }).format(new Date(sale.created_at));
    if (saleDay !== today) {
      throw new Error('Only sales from today can be voided');
    }
    if (sale.status === 'voided' || sale.status === 'returned') {
      throw new Error('This sale can no longer be voided');
    }
    const hasReturns = database!
      .prepare('SELECT 1 FROM sale_returns WHERE sale_client_id = ? LIMIT 1')
      .get(sale.client_id);
    if (hasReturns) throw new Error('A sale with returns cannot be voided');
    const items = database!
      .prepare(`
        SELECT client_id, variant_client_id, quantity, qty_in_base
        FROM sale_items WHERE sale_client_id = ?
      `)
      .all(sale.client_id) as Array<{
      client_id: string;
      variant_client_id: string;
      quantity: number;
      qty_in_base: number;
    }>;
    if (!items.length) throw new Error('The sale has no items to restore');
    if (sale.paid_minor > 0 && !input.refund_method) {
      throw new Error('Choose how the paid amount will be refunded');
    }
    if (sale.due_minor > 0) {
      if (!sale.customer_client_id) {
        throw new Error('The sale has no customer to adjust the due balance');
      }
      const customerUpdate = database!
        .prepare(`
          UPDATE customers
          SET due_balance_minor = due_balance_minor - ?
          WHERE client_id = ? AND due_balance_minor >= ?
        `)
        .run(sale.due_minor, sale.customer_client_id, sale.due_minor);
      if (customerUpdate.changes !== 1) {
        throw new Error('Customer due balance changed. Refresh and retry');
      }
    }

    const voidId = randomUUID();
    const reference = `LOCAL-VOID-${randomUUID().slice(0, 8).toUpperCase()}`;
    const voidedAt = new Date().toISOString();
    const movementInsert = database!.prepare(`
      INSERT INTO stock_movements (
        client_id, variant_client_id, batch_client_id, type, quantity,
        reference_type, reference_client_id, sale_item_client_id, created_at
      ) VALUES (?, ?, ?, 'sale_return', ?, 'void', ?, ?, ?)
    `);
    for (const item of items) {
      const baseQuantity = item.quantity * item.qty_in_base;
      if (!Number.isSafeInteger(baseQuantity)) {
        throw new Error('Sale quantity is outside the supported range');
      }
      const soldBatches = database!
        .prepare(`
          SELECT batch_client_id, -SUM(quantity) AS sold_quantity
          FROM stock_movements
          WHERE sale_item_client_id = ? AND type = 'sale'
          GROUP BY batch_client_id
          ORDER BY (batch_client_id IS NULL), batch_client_id
        `)
        .all(item.client_id) as Array<{
        batch_client_id: string | null;
        sold_quantity: number;
      }>;
      let restored = 0;
      for (const batch of soldBatches) {
        const quantity = Math.min(batch.sold_quantity, baseQuantity - restored);
        if (quantity <= 0) continue;
        if (batch.batch_client_id) {
          const batchUpdate = database!
            .prepare(
              'UPDATE batches SET quantity = quantity + ? WHERE client_id = ?',
            )
            .run(quantity, batch.batch_client_id);
          if (batchUpdate.changes !== 1) {
            throw new Error('An original stock batch is no longer available');
          }
        }
        movementInsert.run(
          randomUUID(),
          item.variant_client_id,
          batch.batch_client_id,
          quantity,
          voidId,
          item.client_id,
          voidedAt,
        );
        restored += quantity;
      }
      if (restored < baseQuantity) {
        const untracked = baseQuantity - restored;
        movementInsert.run(
          randomUUID(),
          item.variant_client_id,
          null,
          untracked,
          voidId,
          item.client_id,
          voidedAt,
        );
      }
      database!
        .prepare(
          'UPDATE variants SET stock_quantity = stock_quantity + ? WHERE client_id = ?',
        )
        .run(baseQuantity, item.variant_client_id);
      database!
        .prepare(
          'UPDATE sale_items SET returned_quantity = quantity WHERE client_id = ?',
        )
        .run(item.client_id);
    }

    database!
      .prepare(`
        UPDATE sales
        SET status = 'voided', voided_at = ?, void_reason = ?, due_minor = 0
        WHERE client_id = ?
      `)
      .run(voidedAt, reason, sale.client_id);
    database!
      .prepare(`
        INSERT INTO sale_voids (
          client_id, sale_client_id, reason, refund_paid_minor,
          due_adjusted_minor, refund_method, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        voidId,
        sale.client_id,
        reason,
        sale.paid_minor,
        sale.due_minor,
        input.refund_method ?? null,
        voidedAt,
      );
    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'sale.void', ?, ?, ?, 'queued', ?)
      `)
      .run(
        randomUUID(),
        JSON.stringify({
          client_id: voidId,
          sale_client_id: sale.client_id,
          reason,
          refund_paid_minor: sale.paid_minor,
          due_adjusted_minor: sale.due_minor,
          refund_method: input.refund_method ?? null,
        }),
        sequence,
        sale.client_id,
        voidedAt,
      );
    return {
      client_id: voidId,
      void_reference: reference,
      refund_paid_minor: sale.paid_minor,
      due_adjusted_minor: sale.due_minor,
    };
  })();
});

ipcMain.handle('desktop:list-sales', () => {
  if (!database) throw new Error('Local database is not ready');
  return database
    .prepare(`
    SELECT s.*, c.name AS customer_name,
           coalesce(c.phone, s.customer_phone_snapshot) AS customer_phone,
           COUNT(si.client_id) AS item_count
    FROM sales s
    LEFT JOIN sale_items si ON si.sale_client_id = s.client_id
    LEFT JOIN customers c ON c.client_id = s.customer_client_id
    GROUP BY s.client_id
    ORDER BY s.created_at DESC
  `)
    .all();
});

ipcMain.handle('desktop:list-suppliers', () => {
  if (!database) throw new Error('Local database is not ready');
  return database
    .prepare(
      'SELECT client_id, name, phone FROM suppliers WHERE is_active = 1 ORDER BY name',
    )
    .all();
});

ipcMain.handle('desktop:create-supplier', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  requireOwnerDevice();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Enter valid supplier details');
  }
  const input = payload as { name?: unknown; phone?: unknown };
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (input.phone != null && typeof input.phone !== 'string') {
    throw new Error('Enter a valid supplier phone number');
  }
  const phone = normalizePhone(
    typeof input.phone === 'string' ? input.phone.trim() : null,
  );
  if (!name || name.length > 150) {
    throw new Error(
      'Supplier name is required and must be 150 characters or fewer',
    );
  }
  if (input.phone != null && typeof input.phone !== 'string') {
    throw new Error('Enter a valid supplier phone number');
  }
  if (phone && phone.length > 30) {
    throw new Error('Supplier phone number must be 30 characters or fewer');
  }

  const transaction = database.transaction(() => {
    const existing = database!
      .prepare('SELECT name FROM suppliers WHERE lower(name) = lower(?)')
      .get(name) as { name: string } | undefined;
    if (existing) throw new Error(`Supplier "${existing.name}" already exists`);
    if (phone) {
      const phoneOwners = database!
        .prepare('SELECT name, phone FROM suppliers WHERE phone IS NOT NULL')
        .all() as Array<{ name: string; phone: string }>;
      const phoneOwner = phoneOwners.find(
        (supplier) => normalizePhone(supplier.phone) === phone,
      );
      if (phoneOwner) {
        throw new Error(`${phoneOwner.name} already has that phone number.`);
      }
    }

    const clientId = randomUUID();
    const commandId = randomUUID();
    const now = new Date().toISOString();
    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(
        'INSERT INTO suppliers (client_id, name, phone, is_active) VALUES (?, ?, ?, 1)',
      )
      .run(clientId, name, phone);
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'supplier.create', ?, ?, ?, 'queued', ?)
      `)
      .run(
        commandId,
        JSON.stringify({ client_id: clientId, name, phone }),
        sequence,
        clientId,
        now,
      );
    return { client_id: clientId, name, phone };
  });
  return transaction();
});

ipcMain.handle('desktop:deactivate-supplier', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  requireOwnerDevice();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Select a saved supplier to remove');
  }
  const input = payload as { client_id?: unknown };
  const clientId =
    typeof input.client_id === 'string' ? input.client_id.trim() : '';
  if (!clientId) throw new Error('Select a saved supplier to remove');

  const transaction = database.transaction(() => {
    const supplier = database!
      .prepare(
        'SELECT client_id, name FROM suppliers WHERE client_id = ? AND is_active = 1',
      )
      .get(clientId) as { client_id: string; name: string } | undefined;
    if (!supplier) throw new Error('This supplier is no longer active');

    const commandId = randomUUID();
    const now = new Date().toISOString();
    const sequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare('UPDATE suppliers SET is_active = 0 WHERE client_id = ?')
      .run(clientId);
    database!
      .prepare(`
        INSERT INTO outbox (
          command_id, command_type, payload_json, local_sequence,
          related_entity_uuid, state, created_at
        ) VALUES (?, 'supplier.deactivate', ?, ?, ?, 'queued', ?)
      `)
      .run(
        commandId,
        JSON.stringify({ client_id: clientId, name: supplier.name }),
        sequence,
        clientId,
        now,
      );
    return { deactivated: true };
  });
  return transaction();
});

ipcMain.handle('desktop:get-sale', (_event, saleId: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  if (typeof saleId !== 'string') throw new Error('Invalid sale');
  const sale = database
    .prepare(`
      SELECT s.*, c.name AS customer_name,
             coalesce(c.phone, s.customer_phone_snapshot) AS customer_phone,
             c.due_balance_minor AS customer_due_balance_minor
      FROM sales s
      LEFT JOIN customers c ON c.client_id = s.customer_client_id
      WHERE s.client_id = ?
    `)
    .get(saleId);
  if (!sale) throw new Error('Sale not found');
  const items = database
    .prepare(`
    SELECT si.*, COALESCE(si.variant_name_snapshot, v.name) AS variant_name
    FROM sale_items si
    LEFT JOIN variants v ON v.client_id = si.variant_client_id
    WHERE si.sale_client_id = ?
  `)
    .all(saleId);
  const returns = database
    .prepare(`
    SELECT client_id, return_reference, refund_minor, refund_method,
           reason, created_at
    FROM sale_returns
    WHERE sale_client_id = ?
    ORDER BY created_at DESC
  `)
    .all(saleId);
  const voidRecord = database
    .prepare(`
    SELECT client_id, reason, refund_paid_minor, due_adjusted_minor,
           refund_method, created_at
    FROM sale_voids
    WHERE sale_client_id = ?
  `)
    .get(saleId);
  return { sale, items, returns, void_record: voidRecord ?? null };
});

ipcMain.handle('desktop:receive-stock', (_event, payload: unknown) => {
  if (!database) throw new Error('Local database is not ready');
  requireOwnerDevice();
  const input = payload as {
    source_type?: 'supplier' | 'borrow' | 'uncounted_old';
    source_name?: string;
    source_phone?: string;
    supplier_client_id?: string;
    supplier_invoice_no?: string;
    supplier_name?: string;
    invoice_no?: string;
    received_at?: string;
    note?: string;
    paid_amount?: number;
    paid_method?: 'cash' | 'bkash';
    items: Array<{
      variant_id: string;
      name: string;
      unit_name: string;
      quantity: number;
      qty_in_base: number;
      unit_cost: number;
      batch_no?: string;
      expiry_date?: string;
      sell_prices?: Array<{
        unit_id?: string;
        unit_client_id?: string;
        unit_name?: string;
        qty_in_base?: number;
        price_minor: number;
      }>;
      minimum_price_minor?: number | null;
      mrp_minor?: number | null;
    }>;
  };
  if (!input.items?.length) throw new Error('Add at least one stock line');
  const sourceType = input.source_type ?? 'supplier';
  if (
    sourceType !== 'supplier' &&
    sourceType !== 'borrow' &&
    sourceType !== 'uncounted_old'
  ) {
    throw new Error('Invalid stock source');
  }
  const supplierName = input.supplier_name?.trim();
  const sourceName = input.source_name?.trim() || supplierName || null;
  const sourcePhone = input.source_phone?.trim() || null;
  if (sourceType === 'borrow' && !sourceName) {
    throw new Error('Enter the name of the store that lent this stock');
  }
  if (sourcePhone && sourceType !== 'borrow') {
    throw new Error('A store phone number is only allowed for borrowed stock');
  }
  if (sourcePhone && sourcePhone.length > 20) {
    throw new Error('Store phone number must be 20 characters or fewer');
  }

  return database.transaction(() => {
    const receiptId = randomUUID();
    let supplierId: string | null = null;
    if (sourceType === 'supplier' && input.supplier_client_id) {
      const selectedSupplier = database!
        .prepare(
          'SELECT client_id FROM suppliers WHERE client_id = ? AND is_active = 1',
        )
        .get(input.supplier_client_id) as { client_id: string } | undefined;
      if (!selectedSupplier) throw new Error('Select an active supplier');
      supplierId = selectedSupplier.client_id;
    } else if (sourceType === 'supplier' && supplierName) {
      const existingSupplier = database!
        .prepare('SELECT client_id FROM suppliers WHERE lower(name) = lower(?)')
        .get(supplierName) as { client_id: string } | undefined;
      supplierId = existingSupplier?.client_id ?? randomUUID();
      if (!existingSupplier) {
        database!
          .prepare('INSERT INTO suppliers (client_id, name) VALUES (?, ?)')
          .run(supplierId, supplierName);
        const supplierSequence =
          (
            database!
              .prepare(
                'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
              )
              .get() as { sequence: number }
          ).sequence + 1;
        database!
          .prepare(`
            INSERT INTO outbox (
              command_id, command_type, payload_json, local_sequence,
              related_entity_uuid, state, created_at
            ) VALUES (?, 'supplier.create', ?, ?, ?, 'queued', ?)
          `)
          .run(
            randomUUID(),
            JSON.stringify({
              client_id: supplierId,
              name: supplierName,
              phone: null,
            }),
            supplierSequence,
            supplierId,
            new Date().toISOString(),
          );
      }
    }
    const count =
      (
        database!
          .prepare('SELECT COUNT(*) AS count FROM stock_receipts')
          .get() as { count: number }
      ).count + 1;
    const receivedDate =
      input.received_at ?? new Date().toISOString().slice(0, 10);
    const reference = `GRN-${receivedDate.replaceAll('-', '')}-${String(count).padStart(4, '0')}`;
    const total = input.items.reduce(
      (sum, item) => sum + item.quantity * item.unit_cost,
      0,
    );
    const paidAmount =
      input.paid_amount === undefined ? 0 : Math.round(input.paid_amount * 100);
    if (
      !Number.isSafeInteger(paidAmount) ||
      paidAmount < 0 ||
      paidAmount > total
    ) {
      throw new Error('Paid amount must be between zero and the receipt total');
    }
    if (paidAmount < total && sourceType === 'supplier' && !supplierId) {
      throw new Error('Select a supplier when leaving an amount on account');
    }
    database!
      .prepare(`
      INSERT INTO stock_receipts (
        client_id, receipt_reference, supplier_client_id, supplier_invoice_no,
        received_at, total_cost_minor, status, source_type, source_name, source_phone,
        paid_amount_minor, paid_method, note
      ) VALUES (?, ?, ?, ?, ?, ?, 'local_pending', ?, ?, ?, ?, ?, ?)
    `)
      .run(
        receiptId,
        reference,
        supplierId,
        input.supplier_invoice_no ?? input.invoice_no ?? null,
        receivedDate,
        total,
        sourceType,
        sourceName,
        sourcePhone,
        paidAmount,
        input.paid_method ?? null,
        input.note?.trim() || null,
      );

    let savedUnitClientId: string | null = null;
    const batchClientIds: string[] = [];
    for (const item of input.items) {
      if (
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0 ||
        !Number.isSafeInteger(item.qty_in_base) ||
        item.qty_in_base <= 0 ||
        !Number.isSafeInteger(item.unit_cost) ||
        item.unit_cost < 0
      ) {
        throw new Error(`Invalid quantity or cost for ${item.name}`);
      }
      if (
        item.expiry_date &&
        item.expiry_date < new Date().toISOString().slice(0, 10)
      ) {
        throw new Error(`Expiry is in the past for ${item.name}`);
      }
      if (
        item.minimum_price_minor !== undefined &&
        item.minimum_price_minor !== null &&
        (!Number.isSafeInteger(item.minimum_price_minor) ||
          item.minimum_price_minor < 0)
      ) {
        throw new Error(`Invalid minimum price for ${item.name}`);
      }
      if (
        item.mrp_minor !== undefined &&
        item.mrp_minor !== null &&
        (!Number.isSafeInteger(item.mrp_minor) || item.mrp_minor < 0)
      ) {
        throw new Error(`Invalid MRP for ${item.name}`);
      }
      for (const price of item.sell_prices ?? []) {
        if (
          !Number.isSafeInteger(price.price_minor) ||
          price.price_minor < 0 ||
          (price.unit_id !== undefined && !price.unit_id.trim()) ||
          (price.unit_id === undefined &&
            (!price.unit_name?.trim() ||
              !Number.isSafeInteger(price.qty_in_base) ||
              (price.qty_in_base ?? 0) <= 0))
        ) {
          throw new Error(`Invalid selling price for ${item.name}`);
        }
        const existingMinimum = database!
          .prepare(
            'SELECT minimum_price_minor FROM variants WHERE client_id = ?',
          )
          .get(item.variant_id) as
          | { minimum_price_minor: number | null }
          | undefined;
        const minimumPrice =
          item.minimum_price_minor === undefined
            ? existingMinimum?.minimum_price_minor
            : item.minimum_price_minor;
        if (
          minimumPrice !== null &&
          minimumPrice !== undefined &&
          price.price_minor < minimumPrice
        ) {
          throw new Error(
            `Selling price for ${item.name} is below its configured minimum`,
          );
        }
      }
      const baseQuantity = item.quantity * item.qty_in_base;
      if (!Number.isSafeInteger(baseQuantity)) {
        throw new Error(`Invalid base quantity for ${item.name}`);
      }
      const batchId = randomUUID();
      batchClientIds.push(batchId);
      database!
        .prepare(`
        INSERT INTO batches (
          client_id, variant_client_id, batch_no, expiry_date,
          cost_price_minor, quantity, source_receipt
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
        .run(
          batchId,
          item.variant_id,
          item.batch_no ?? null,
          item.expiry_date ?? null,
          Math.round(item.unit_cost / item.qty_in_base),
          baseQuantity,
          receiptId,
        );
      database!
        .prepare(
          'UPDATE variants SET stock_quantity = stock_quantity + ? WHERE client_id = ?',
        )
        .run(baseQuantity, item.variant_id);
      for (const price of item.sell_prices ?? []) {
        if (price.unit_id) {
          const update = database!
            .prepare(
              'UPDATE variant_units SET price_minor = ?, is_sellable = 1 WHERE client_id = ? AND variant_client_id = ?',
            )
            .run(price.price_minor, price.unit_id, item.variant_id);
          if (update.changes !== 1) {
            throw new Error(
              `Could not update the selling price for ${item.name}`,
            );
          }
          savedUnitClientId = price.unit_id;
        } else {
          const unitName = price.unit_name!.trim();
          const unitQuantity = price.qty_in_base!;
          const existingUnit = database!
            .prepare(
              'SELECT client_id FROM variant_units WHERE variant_client_id = ? AND lower(name) = lower(?)',
            )
            .get(item.variant_id, unitName) as
            | { client_id: string }
            | undefined;
          const unitOfSameSize =
            existingUnit ??
            (unitQuantity === 1
              ? (database!
                  .prepare(
                    'SELECT client_id FROM variant_units WHERE variant_client_id = ? AND qty_in_base = 1 LIMIT 1',
                  )
                  .get(item.variant_id) as { client_id: string } | undefined)
              : undefined);
          const unitClientId =
            unitOfSameSize?.client_id ?? price.unit_client_id ?? randomUUID();
          if (unitOfSameSize) {
            database!
              .prepare(
                'UPDATE variant_units SET name = ?, qty_in_base = ?, price_minor = ?, is_sellable = 1 WHERE client_id = ? AND variant_client_id = ?',
              )
              .run(
                unitName,
                unitQuantity,
                price.price_minor,
                unitClientId,
                item.variant_id,
              );
          } else {
            database!
              .prepare(`
                INSERT INTO variant_units (
                  client_id, variant_client_id, name, qty_in_base,
                  price_minor, is_sellable, is_default
                ) VALUES (?, ?, ?, ?, ?, 1, 0)
              `)
              .run(
                unitClientId,
                item.variant_id,
                unitName,
                unitQuantity,
                price.price_minor,
              );
          }
          database!
            .prepare(
              'UPDATE variant_units SET is_default = CASE WHEN client_id = ? THEN 1 ELSE 0 END WHERE variant_client_id = ?',
            )
            .run(unitClientId, item.variant_id);
          savedUnitClientId = unitClientId;
        }
      }
      if (item.minimum_price_minor !== undefined) {
        database!
          .prepare(
            'UPDATE variants SET minimum_price_minor = ? WHERE client_id = ?',
          )
          .run(item.minimum_price_minor, item.variant_id);
      }
      if (item.mrp_minor !== undefined) {
        database!
          .prepare('UPDATE variants SET mrp_minor = ? WHERE client_id = ?')
          .run(item.mrp_minor, item.variant_id);
      }
      database!
        .prepare(`
        INSERT INTO stock_receipt_items (
          client_id, receipt_client_id, variant_client_id, batch_client_id,
          unit_name, quantity, base_quantity, unit_cost_minor, line_cost_minor
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
        .run(
          randomUUID(),
          receiptId,
          item.variant_id,
          batchId,
          item.unit_name,
          item.quantity,
          baseQuantity,
          item.unit_cost,
          item.quantity * item.unit_cost,
        );
      database!
        .prepare(`
        INSERT INTO stock_movements (
          client_id, variant_client_id, batch_client_id, type, quantity,
          reference_type, reference_client_id, created_at
        ) VALUES (?, ?, ?, 'stock_in', ?, 'receipt', ?, ?)
      `)
        .run(
          randomUUID(),
          item.variant_id,
          batchId,
          baseQuantity,
          receiptId,
          new Date().toISOString(),
        );
    }

    const nextSequence =
      (
        database!
          .prepare(
            'SELECT COALESCE(MAX(local_sequence), 0) AS sequence FROM outbox',
          )
          .get() as { sequence: number }
      ).sequence + 1;
    database!
      .prepare(`
      INSERT INTO outbox (
        command_id, command_type, payload_json, local_sequence,
        related_entity_uuid, state, created_at
      ) VALUES (?, 'stock.receipt', ?, ?, ?, 'queued', ?)
    `)
      .run(
        randomUUID(),
        JSON.stringify({
          ...input,
          items: input.items.map((item, index) => ({
            ...item,
            batch_client_id: batchClientIds[index],
          })),
        }),
        nextSequence,
        receiptId,
        new Date().toISOString(),
      );
    return {
      client_id: receiptId,
      receipt_reference: reference,
      total,
      unit_client_id: savedUnitClientId,
    };
  })();
});
