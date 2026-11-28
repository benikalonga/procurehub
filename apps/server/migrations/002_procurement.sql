-- Procure-to-pay bounded context. Suppliers are identified by codes; contact data lives elsewhere.

CREATE TABLE IF NOT EXISTS suppliers (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  currency CHAR(3) NOT NULL,
  payment_terms_days SMALLINT NOT NULL DEFAULT 30,
  status ENUM('ACTIVE', 'BLOCKED') NOT NULL DEFAULT 'ACTIVE'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS budgets (
  cost_center VARCHAR(32) NOT NULL,
  fiscal_year SMALLINT NOT NULL,
  currency CHAR(3) NOT NULL,
  amount BIGINT NOT NULL,
  committed BIGINT NOT NULL DEFAULT 0,
  actual BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (cost_center, fiscal_year, currency)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS approval_policy (
  currency CHAR(3) NOT NULL,
  level TINYINT UNSIGNED NOT NULL,
  role VARCHAR(32) NOT NULL,
  min_amount BIGINT NOT NULL,
  PRIMARY KEY (currency, level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS requisitions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  req_no VARCHAR(20) NOT NULL,
  cost_center VARCHAR(32) NOT NULL,
  fiscal_year SMALLINT NOT NULL,
  currency CHAR(3) NOT NULL,
  justification VARCHAR(500) NOT NULL,
  needed_by DATE NOT NULL,
  req_lines JSON NOT NULL,
  total BIGINT NOT NULL,
  required_levels JSON NOT NULL,
  req_status ENUM('PENDING', 'APPROVED', 'REJECTED', 'ORDERED') NOT NULL DEFAULT 'PENDING',
  requested_by VARCHAR(64) NOT NULL,
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_req_no (req_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS requisition_decisions (
  requisition_id CHAR(36) NOT NULL,
  level TINYINT UNSIGNED NOT NULL,
  decision ENUM('APPROVE', 'REJECT') NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  comment VARCHAR(300) NULL,
  decided_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (requisition_id, level),
  CONSTRAINT fk_decision_req FOREIGN KEY (requisition_id) REFERENCES requisitions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  po_no VARCHAR(20) NOT NULL,
  requisition_id CHAR(36) NOT NULL,
  supplier_code VARCHAR(32) NOT NULL,
  currency CHAR(3) NOT NULL,
  total BIGINT NOT NULL,
  expected_date DATE NOT NULL,
  po_status ENUM('ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED') NOT NULL DEFAULT 'ISSUED',
  issued_by VARCHAR(64) NOT NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_po_no (po_no),
  UNIQUE KEY uq_po_requisition (requisition_id),
  CONSTRAINT fk_po_req FOREIGN KEY (requisition_id) REFERENCES requisitions (id),
  CONSTRAINT fk_po_supplier FOREIGN KEY (supplier_code) REFERENCES suppliers (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS po_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  line_no SMALLINT UNSIGNED NOT NULL,
  description VARCHAR(200) NOT NULL,
  qty INT NOT NULL,
  unit_price BIGINT NOT NULL,
  received_qty INT NOT NULL DEFAULT 0,
  invoiced_qty INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_poline_po FOREIGN KEY (po_id) REFERENCES purchase_orders (id),
  CONSTRAINT chk_poline_qty CHECK (received_qty <= qty AND invoiced_qty <= received_qty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS goods_receipts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  receipt_lines JSON NOT NULL,
  received_by VARCHAR(64) NOT NULL,
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_receipt_po FOREIGN KEY (po_id) REFERENCES purchase_orders (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS supplier_invoices (
  id CHAR(36) NOT NULL PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  supplier_invoice_ref VARCHAR(40) NOT NULL,
  invoice_lines JSON NOT NULL,
  match_result JSON NOT NULL,
  total BIGINT NOT NULL,
  invoice_status ENUM('APPROVED_FOR_PAYMENT', 'ON_HOLD') NOT NULL,
  due_date DATE NOT NULL,
  captured_by VARCHAR(64) NOT NULL,
  captured_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_supplier_invoice (po_id, supplier_invoice_ref),
  CONSTRAINT fk_invoice_po FOREIGN KEY (po_id) REFERENCES purchase_orders (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
