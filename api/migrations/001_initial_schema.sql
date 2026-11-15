CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE staff_role AS ENUM ('manager', 'checkout_staff');
CREATE TYPE price_tax_mode AS ENUM ('inclusive', 'exclusive');
CREATE TYPE stock_movement_type AS ENUM ('adjustment', 'sale', 'return', 'import');

CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  currency char(3),
  tax_rate numeric(7, 4),
  tax_mode price_tax_mode,
  live_sales_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  CHECK (tax_rate IS NULL OR tax_rate >= 0 AND tax_rate <= 100)
);

CREATE TABLE stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, name)
);

CREATE TABLE staff_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  clerk_user_id text NOT NULL,
  role staff_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, clerk_user_id),
  UNIQUE (business_id, id)
);

CREATE TABLE staff_store_assignments (
  business_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  store_id uuid NOT NULL,
  PRIMARY KEY (business_id, membership_id, store_id),
  FOREIGN KEY (business_id, membership_id)
    REFERENCES staff_memberships(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, store_id)
    REFERENCES stores(business_id, id) ON DELETE CASCADE
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  sku text NOT NULL CHECK (length(trim(sku)) > 0),
  category text NOT NULL DEFAULT 'Uncategorized',
  price numeric(19, 4) NOT NULL CHECK (price >= 0),
  discount_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  reorder_at integer NOT NULL DEFAULT 0 CHECK (reorder_at >= 0),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, sku)
);
CREATE UNIQUE INDEX products_business_sku_normalized
  ON products (business_id, upper(trim(sku)));

CREATE TABLE product_barcodes (
  business_id uuid NOT NULL,
  product_id uuid NOT NULL,
  barcode text NOT NULL CHECK (length(trim(barcode)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, barcode),
  FOREIGN KEY (business_id, product_id)
    REFERENCES products(business_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX product_barcodes_one_per_product
  ON product_barcodes (business_id, product_id);
CREATE UNIQUE INDEX product_barcodes_business_normalized
  ON product_barcodes (business_id, upper(trim(barcode)));

CREATE TABLE location_stock (
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, store_id, product_id),
  FOREIGN KEY (business_id, store_id)
    REFERENCES stores(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, product_id)
    REFERENCES products(business_id, id) ON DELETE CASCADE
);

CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  product_id uuid NOT NULL,
  movement_type stock_movement_type NOT NULL,
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  actor_clerk_user_id text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id)
    REFERENCES stores(business_id, id),
  FOREIGN KEY (business_id, product_id)
    REFERENCES products(business_id, id)
);
CREATE INDEX stock_movements_business_created
  ON stock_movements (business_id, created_at DESC);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  store_id uuid,
  actor_clerk_user_id text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id)
    REFERENCES stores(business_id, id)
);

CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  store_id uuid NOT NULL,
  actor_clerk_user_id text NOT NULL,
  item_count integer NOT NULL CHECK (item_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id)
    REFERENCES stores(business_id, id)
);
