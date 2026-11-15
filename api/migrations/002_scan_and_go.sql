CREATE TYPE checkout_status AS ENUM ('active', 'approval_required', 'completed', 'cancelled', 'expired');

CREATE TABLE checkout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  customer_token_hash text NOT NULL UNIQUE,
  checkout_token_hash text NOT NULL UNIQUE,
  status checkout_status NOT NULL DEFAULT 'active',
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  approved_revision integer,
  currency char(3) NOT NULL,
  tax_rate numeric(7, 4) NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_mode price_tax_mode NOT NULL,
  subtotal numeric(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount numeric(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total numeric(19, 4) NOT NULL DEFAULT 0 CHECK (total >= 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id) REFERENCES stores(business_id, id),
  UNIQUE (business_id, store_id, id)
);
CREATE INDEX checkout_sessions_expiry ON checkout_sessions(expires_at) WHERE status IN ('active', 'approval_required');

CREATE TABLE checkout_session_items (
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  checkout_session_id uuid NOT NULL,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  unit_price numeric(19, 4) NOT NULL CHECK (unit_price >= 0),
  discount_percent numeric(5, 2) NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
  line_total numeric(19, 4) NOT NULL CHECK (line_total >= 0),
  availability_status text NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'reduced', 'unavailable')),
  CHECK (quantity > 0 OR availability_status = 'unavailable'),
  PRIMARY KEY (checkout_session_id, product_id),
  FOREIGN KEY (business_id, store_id, checkout_session_id)
    REFERENCES checkout_sessions(business_id, store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, product_id) REFERENCES products(business_id, id)
);

CREATE TABLE checkout_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  checkout_session_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('customer', 'staff', 'system')),
  actor_id text,
  action text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id, checkout_session_id)
    REFERENCES checkout_sessions(business_id, store_id, id) ON DELETE CASCADE
);
CREATE INDEX checkout_events_session ON checkout_events(checkout_session_id, created_at);

CREATE TABLE sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  checkout_session_id uuid NOT NULL UNIQUE,
  staff_clerk_user_id text NOT NULL,
  payment_method text NOT NULL CHECK (payment_method = 'existing_till_manual_confirmation'),
  currency char(3) NOT NULL,
  subtotal numeric(19, 4) NOT NULL CHECK (subtotal >= 0),
  tax_amount numeric(19, 4) NOT NULL CHECK (tax_amount >= 0),
  total numeric(19, 4) NOT NULL CHECK (total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, store_id) REFERENCES stores(business_id, id),
  FOREIGN KEY (business_id, store_id, checkout_session_id)
    REFERENCES checkout_sessions(business_id, store_id, id),
  UNIQUE (business_id, store_id, id)
);
CREATE INDEX sales_business_created ON sales(business_id, created_at DESC);

CREATE TABLE sale_items (
  business_id uuid NOT NULL,
  store_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(19, 4) NOT NULL CHECK (unit_price >= 0),
  discount_percent numeric(5, 2) NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
  line_total numeric(19, 4) NOT NULL CHECK (line_total >= 0),
  PRIMARY KEY (sale_id, product_id),
  FOREIGN KEY (business_id, store_id, sale_id) REFERENCES sales(business_id, store_id, id),
  FOREIGN KEY (business_id, product_id) REFERENCES products(business_id, id)
);
