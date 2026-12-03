BEGIN;
CREATE TABLE IF NOT EXISTS users (
 user_id BIGSERIAL PRIMARY KEY,
 name VARCHAR(50) NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 50),
 account VARCHAR(100) NOT NULL CHECK (account ~ '^[a-z0-9_]{3,100}$'),
 password_hash VARCHAR(255) NOT NULL CHECK (password_hash ~ '^\$2[aby]\$'),
 role VARCHAR(20) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','ADMIN')),
 status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_live_account ON users(account) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS listings (
 listing_id BIGSERIAL PRIMARY KEY,
 seller_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
 name VARCHAR(150) NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
 author VARCHAR(100) NOT NULL CHECK (length(btrim(author)) BETWEEN 1 AND 100),
 price INTEGER NOT NULL CHECK (price > 0),
 condition VARCHAR(30) NOT NULL CHECK (condition IN ('LIKE_NEW','GOOD','ACCEPTABLE')),
 status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','WAITING','SOLD','CANCELLED','REMOVED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
 order_id BIGSERIAL PRIMARY KEY,
 buyer_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
 listing_id BIGINT NOT NULL REFERENCES listings(listing_id) ON DELETE RESTRICT,
 contact_email VARCHAR(254) NOT NULL CHECK (length(contact_email) BETWEEN 3 AND 254),
 status VARCHAR(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('ACTIVE','QUEUED','COMPLETED','CANCELLED','EXPIRED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 activated_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, closed_at TIMESTAMPTZ,
 CHECK ((activated_at IS NULL AND expires_at IS NULL) OR (activated_at IS NOT NULL AND expires_at = activated_at + interval '24 hours')),
 CHECK (status <> 'QUEUED' OR (activated_at IS NULL AND expires_at IS NULL)),
 CHECK (status NOT IN ('ACTIVE','COMPLETED','EXPIRED') OR (activated_at IS NOT NULL AND expires_at IS NOT NULL)),
 CHECK ((status IN ('COMPLETED','CANCELLED','EXPIRED')) = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_order ON orders(listing_id) WHERE status='ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_completed_order ON orders(listing_id) WHERE status='COMPLETED';
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_active_queued ON orders(buyer_id,listing_id) WHERE status IN ('ACTIVE','QUEUED');
CREATE INDEX IF NOT EXISTS idx_orders_listing_queue ON orders(listing_id,created_at ASC,order_id ASC) WHERE status IN ('ACTIVE','QUEUED');
CREATE INDEX IF NOT EXISTS idx_orders_expiration ON orders(expires_at,listing_id) WHERE status='ACTIVE';
CREATE INDEX IF NOT EXISTS idx_orders_listing ON orders(listing_id,order_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id,created_at DESC,order_id DESC);
CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller_id,listing_id);
CREATE INDEX IF NOT EXISTS idx_listings_public ON listings(created_at DESC,listing_id DESC) WHERE status IN ('AVAILABLE','WAITING');
-- Deferred checks permit atomic transitions, but prohibit inconsistent committed states.
CREATE OR REPLACE FUNCTION check_listing_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lid BIGINT; st TEXT; a INT; q INT; c INT;
BEGIN
 lid := COALESCE(NEW.listing_id, OLD.listing_id);
 SELECT status INTO st FROM listings WHERE listing_id=lid;
 SELECT count(*) FILTER (WHERE status='ACTIVE'), count(*) FILTER (WHERE status='QUEUED'), count(*) FILTER (WHERE status='COMPLETED') INTO a,q,c FROM orders WHERE listing_id=lid;
 IF (st='AVAILABLE' AND (a+q+c<>0)) OR (st='WAITING' AND (a<>1 OR c<>0)) OR (st='SOLD' AND (c<>1 OR a+q<>0)) OR (st IN ('CANCELLED','REMOVED') AND a+q+c<>0) THEN
  RAISE EXCEPTION 'inconsistent listing %', lid USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS listings_consistency ON listings;
CREATE CONSTRAINT TRIGGER listings_consistency AFTER INSERT OR UPDATE ON listings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_listing_consistency();
DROP TRIGGER IF EXISTS orders_consistency ON orders;
CREATE CONSTRAINT TRIGGER orders_consistency AFTER INSERT OR UPDATE OR DELETE ON orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_listing_consistency();
CREATE OR REPLACE FUNCTION preserve_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'physical deletion is prohibited' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='listings' AND OLD.status IN ('SOLD','CANCELLED','REMOVED') AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'terminal listing is immutable' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='orders' THEN
 IF (OLD.created_at<>NEW.created_at OR OLD.buyer_id<>NEW.buyer_id OR OLD.listing_id<>NEW.listing_id OR (OLD.status IN ('COMPLETED','CANCELLED','EXPIRED') AND NEW IS DISTINCT FROM OLD)) THEN RAISE EXCEPTION 'order history is immutable' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS preserve_listings ON listings;
CREATE TRIGGER preserve_listings BEFORE UPDATE OR DELETE ON listings FOR EACH ROW EXECUTE FUNCTION preserve_history();
DROP TRIGGER IF EXISTS preserve_orders ON orders;
CREATE TRIGGER preserve_orders BEFORE UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION preserve_history();
DROP TRIGGER IF EXISTS preserve_users ON users;
CREATE TRIGGER preserve_users BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION preserve_history();
COMMIT;
