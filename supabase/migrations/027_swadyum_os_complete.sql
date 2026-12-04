-- 027_swadyum_os_complete.sql
-- Swadyum OS Master Migration:
--   1. Security Hardening (private whatsapp_media policy cleanup, admin audit logs, login lockouts, TOTP MFA, scoped API keys)
--   2. Store/GST/Shipping Config & AES-256 Encrypted Integration Vault
--   3. Universal Colored Tags (Contacts, Orders, Chats)
--   4. Full WhatsApp Media, Read Receipts, 24h Window & Email Alerts
--   5. 2D Workflow Canvas + Broadcast Campaigns
--   6. Smart Coupons, UGC Reviews + Admin Reply, GST Invoices
--   7. Paid-Triggered Idempotent Inventory Deduction & Auto-Restock
-- Safe & idempotent (re-runnable).

BEGIN;

-- =====================================================================
-- 1. STORAGE SECURITY: Lock down whatsapp_media completely
-- =====================================================================
UPDATE storage.buckets SET public = false WHERE id = 'whatsapp_media';

DROP POLICY IF EXISTS "Public can view whatsapp_media" ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media_public_read" ON storage.objects;
DROP POLICY IF EXISTS "Public read access to whatsapp_media bucket" ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media_admin_read" ON storage.objects;

CREATE POLICY "whatsapp_media_admin_read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'whatsapp_media' AND public.is_admin());

-- =====================================================================
-- 2. STORE SETTINGS (GST, FSSAI, Shipping Thresholds, COD, Security)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.store_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    store_name TEXT NOT NULL DEFAULT 'Swadyum',
    tagline TEXT DEFAULT 'Authentic Bihari Pickles',
    support_email TEXT DEFAULT 'support@swadyum.store',
    support_phone TEXT DEFAULT '+91 9999999999',
    business_state TEXT NOT NULL DEFAULT 'Bihar',
    gstin TEXT DEFAULT '',
    fssai_number TEXT DEFAULT '',
    default_hsn TEXT NOT NULL DEFAULT '20019000',
    gst_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 12.00,
    cod_enabled BOOLEAN NOT NULL DEFAULT false,
    cod_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    free_shipping_threshold NUMERIC(10,2) NOT NULL DEFAULT 799,
    flat_shipping_fee NUMERIC(10,2) NOT NULL DEFAULT 50,
    idle_timeout_minutes INTEGER NOT NULL DEFAULT 30,
    require_mfa_for_admins BOOLEAN NOT NULL DEFAULT false,
    admin_email_allowlist TEXT[] NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.store_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can read safe store checkout settings" ON public.store_settings;
DROP POLICY IF EXISTS "Admins manage store_settings" ON public.store_settings;
CREATE POLICY "Admins manage store_settings" ON public.store_settings
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- =====================================================================
-- 3. ENCRYPTED INTEGRATION VAULT (WhatsApp, Brevo, Resend, SMTP, Velocity)
--    Service-role only! Never directly readable from browser Supabase client.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.integration_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider TEXT NOT NULL UNIQUE CHECK (provider IN ('whatsapp', 'email_brevo', 'email_resend', 'email_smtp', 'velocity', 'razorpay')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    encrypted_secrets TEXT,
    key_last_four TEXT,
    test_status TEXT DEFAULT 'not_tested',
    last_tested_at TIMESTAMPTZ,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.integration_credentials ENABLE ROW LEVEL SECURITY;
-- Intentionally NO anon or authenticated policy: backend service_role only.

-- =====================================================================
-- 4. ANTI-HACKER SECURITY: 2FA MFA, Login Lockouts, Audit Logs, API Keys
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.admin_mfa_secrets (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    encrypted_secret TEXT NOT NULL,
    is_enabled BOOLEAN NOT NULL DEFAULT false,
    recovery_codes_hashes TEXT[] NOT NULL DEFAULT '{}',
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_mfa_secrets ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_login_attempts (
    email TEXT PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_ip TEXT
);
ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID,
    actor_email TEXT,
    actor_type TEXT NOT NULL DEFAULT 'admin' CHECK (actor_type IN ('admin', 'api_key', 'mcp', 'system')),
    action TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    ip_address TEXT,
    user_agent TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins read audit logs" ON public.admin_audit_logs
    FOR SELECT TO authenticated USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.admin_api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    scopes TEXT[] NOT NULL DEFAULT '{}',
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_api_keys ENABLE ROW LEVEL SECURITY;

-- =====================================================================
-- 5. UNIVERSAL COLORED TAGS (Contacts, Orders, Chats)
-- =====================================================================
ALTER TABLE public.customer_tags ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'general';

CREATE TABLE IF NOT EXISTS public.entity_tag_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag_id UUID NOT NULL REFERENCES public.customer_tags(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('contact', 'order', 'chat')),
    entity_id TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tag_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_entity_tags_lookup ON public.entity_tag_assignments(entity_type, entity_id);
ALTER TABLE public.entity_tag_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage entity tags" ON public.entity_tag_assignments;
CREATE POLICY "Admins manage entity tags" ON public.entity_tag_assignments
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- =====================================================================
-- 6. WHATSAPP MEDIA, READ TICKS, 24H SESSION WINDOW
-- =====================================================================
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS media_path TEXT;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS media_mime TEXT;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS media_filename TEXT;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS caption TEXT;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS meta_message_id TEXT;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'sent';
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS interactive_payload JSONB;
CREATE INDEX IF NOT EXISTS idx_wa_messages_meta_id ON public.whatsapp_messages(meta_message_id) WHERE meta_message_id IS NOT NULL;

ALTER TABLE public.whatsapp_chats ADD COLUMN IF NOT EXISTS last_inbound_at TIMESTAMPTZ;
ALTER TABLE public.whatsapp_chats ADD COLUMN IF NOT EXISTS email TEXT;

-- Update trigger so last_inbound_at is tracked on inbound WhatsApp messages
CREATE OR REPLACE FUNCTION public.sync_whatsapp_chat()
RETURNS TRIGGER AS $$
DECLARE
  v_chat_id UUID;
  v_customer_id UUID;
  v_display_name TEXT;
  v_normalized_phone TEXT;
  v_phone_val TEXT;
BEGIN
  v_phone_val := COALESCE(NULLIF(NEW.sender_phone, ''), NEW.phone, '');
  v_normalized_phone := regexp_replace(v_phone_val, '\D', '', 'g');

  SELECT id INTO v_chat_id FROM public.whatsapp_chats WHERE regexp_replace(phone, '\D', '', 'g') = v_normalized_phone LIMIT 1;

  IF v_chat_id IS NULL OR (SELECT customer_id FROM public.whatsapp_chats WHERE id = v_chat_id) IS NULL THEN
    SELECT id INTO v_customer_id FROM public.profiles WHERE regexp_replace(phone, '\D', '', 'g') = v_normalized_phone LIMIT 1;
  ELSE
    SELECT customer_id INTO v_customer_id FROM public.whatsapp_chats WHERE id = v_chat_id;
  END IF;

  IF NEW.direction = 'inbound' AND COALESCE(NEW.sender_name, NEW.name) IS NOT NULL AND COALESCE(NEW.sender_name, NEW.name) != 'Unknown Sender' THEN
    v_display_name := COALESCE(NEW.sender_name, NEW.name);
  ELSIF v_customer_id IS NOT NULL THEN
    SELECT name INTO v_display_name FROM public.profiles WHERE id = v_customer_id;
  END IF;

  IF v_chat_id IS NULL THEN
    INSERT INTO public.whatsapp_chats (
      customer_id, phone, display_name, last_message, last_message_at, last_inbound_at, unread_count, status
    ) VALUES (
      v_customer_id, v_phone_val, COALESCE(v_display_name, v_phone_val), COALESCE(NEW.message_body, NEW.message), NEW.created_at,
      CASE WHEN NEW.direction = 'inbound' THEN NEW.created_at ELSE NULL END,
      CASE WHEN NEW.direction = 'inbound' THEN 1 ELSE 0 END, 'New'
    ) RETURNING id INTO v_chat_id;
  ELSE
    UPDATE public.whatsapp_chats
    SET
      last_message = COALESCE(NEW.message_body, NEW.message, last_message),
      last_message_at = NEW.created_at,
      last_inbound_at = CASE WHEN NEW.direction = 'inbound' THEN NEW.created_at ELSE last_inbound_at END,
      display_name = COALESCE(v_display_name, display_name),
      customer_id = COALESCE(v_customer_id, customer_id),
      unread_count = CASE WHEN NEW.direction = 'inbound' THEN unread_count + 1 ELSE unread_count END,
      status = CASE WHEN NEW.direction = 'inbound' AND status IN ('Resolved', 'Waiting Customer') THEN 'Open' ELSE status END,
      updated_at = now()
    WHERE id = v_chat_id;
  END IF;

  NEW.chat_id := v_chat_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- =====================================================================
-- 7. WORKFLOW CANVAS, MANDATORY EMAIL ALERTS & BROADCAST CAMPAIGNS
-- =====================================================================
ALTER TABLE public.automations ADD COLUMN IF NOT EXISTS canvas_nodes JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.automations ADD COLUMN IF NOT EXISTS canvas_edges JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.automations ADD COLUMN IF NOT EXISTS description TEXT;

ALTER TABLE public.automation_steps DROP CONSTRAINT IF EXISTS automation_steps_step_type_check;
ALTER TABLE public.automation_steps ADD CONSTRAINT automation_steps_step_type_check
    CHECK (step_type IN ('Send Email', 'Send WhatsApp', 'Wait', 'Condition', 'Add Customer Tag', 'Remove Customer Tag', 'Generate Coupon', 'Send Coupon', 'Webhook', 'End Automation'));

ALTER TABLE public.notification_settings ADD COLUMN IF NOT EXISTS email_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.notification_settings ADD COLUMN IF NOT EXISTS email_template_id UUID REFERENCES public.email_templates(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.broadcast_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
    segment_tag_ids UUID[] NOT NULL DEFAULT '{}',
    template_id TEXT,
    template_name TEXT,
    status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Scheduled', 'Sending', 'Completed', 'Failed')),
    scheduled_at TIMESTAMPTZ,
    total_recipients INTEGER NOT NULL DEFAULT 0,
    sent_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);
ALTER TABLE public.broadcast_campaigns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage broadcast_campaigns" ON public.broadcast_campaigns;
CREATE POLICY "Admins manage broadcast_campaigns" ON public.broadcast_campaigns
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- =====================================================================
-- 8. GST INVOICES, SMART COUPONS & UGC REVIEWS
-- =====================================================================
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS gst_number TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS fssai_number TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS hsn_code TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tax_mode TEXT DEFAULT 'bill_of_supply';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS shipping_charges NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Generated';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS pdf_url TEXT;

ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS min_cart_value NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS usage_limit INTEGER;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS times_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS max_discount NUMERIC(10,2);
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS first_order_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS per_user_limit INTEGER;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS free_shipping BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS show_on_checkout BOOLEAN NOT NULL DEFAULT false;

-- Sync legacy coupon columns if they exist
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='coupons' AND column_name='min_order_value') THEN
        EXECUTE 'UPDATE public.coupons SET min_cart_value = COALESCE(min_cart_value, min_order_value, 0) WHERE min_cart_value = 0 AND min_order_value > 0';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='coupons' AND column_name='max_uses') THEN
        EXECUTE 'UPDATE public.coupons SET usage_limit = COALESCE(usage_limit, max_uses) WHERE usage_limit IS NULL AND max_uses IS NOT NULL';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='coupons' AND column_name='used_count') THEN
        EXECUTE 'UPDATE public.coupons SET times_used = GREATEST(COALESCE(times_used, 0), COALESCE(used_count, 0))';
    END IF;
END $$;

ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS media_urls TEXT[] DEFAULT '{}';
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS is_approved BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS admin_reply TEXT;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS admin_replied_at TIMESTAMPTZ;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS verified_purchase BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS customer_phone TEXT;
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Refresh compatibility view `public.reviews` only if it is not a base table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'reviews' AND c.relkind = 'r'
    ) THEN
        EXECUTE 'DROP VIEW IF EXISTS public.reviews';
        EXECUTE 'CREATE VIEW public.reviews AS SELECT * FROM public.product_reviews';
    END IF;
END $$;

-- =====================================================================
-- 9. INVENTORY HIERARCHY FIX: Deduct on Paid (idempotent) & Auto-Restock
-- =====================================================================
CREATE OR REPLACE FUNCTION public.trg_orders_inventory_update() RETURNS TRIGGER AS $$
DECLARE
    item RECORD;
    v_already_deducted BOOLEAN;
BEGIN
    -- Transition into Paid/Confirmed/Processing/Shipped/Delivered from Pending:
    -- Deduct physical stock once and release the checkout reservation.
    IF NEW.status IN ('Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered')
       AND OLD.status = 'Pending' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.inventory_logs
            WHERE note = ('Order ' || NEW.id) AND change_type LIKE 'Fulfillment%'
        ) INTO v_already_deducted;

        IF NOT v_already_deducted THEN
            FOR item IN SELECT variant_id, quantity FROM public.order_items WHERE order_id = NEW.id AND variant_id IS NOT NULL LOOP
                INSERT INTO public.inventory_logs (variant_id, change_type, quantity_changed, reserved_changed, note, created_by)
                VALUES (item.variant_id, 'Fulfillment (Paid)', -item.quantity, -item.quantity, 'Order ' || NEW.id, 'system');
            END LOOP;
        END IF;
    END IF;

    -- Transition to Cancelled/Failed/Refunded: restore stock if already deducted, else release reservation.
    IF NEW.status IN ('Cancelled', 'Failed', 'Refunded')
       AND OLD.status NOT IN ('Cancelled', 'Failed', 'Refunded') THEN
        SELECT EXISTS (
            SELECT 1 FROM public.inventory_logs
            WHERE note = ('Order ' || NEW.id) AND change_type LIKE 'Fulfillment%'
        ) INTO v_already_deducted;

        FOR item IN SELECT variant_id, quantity FROM public.order_items WHERE order_id = NEW.id AND variant_id IS NOT NULL LOOP
            IF v_already_deducted OR OLD.status IN ('Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered') THEN
                INSERT INTO public.inventory_logs (variant_id, change_type, quantity_changed, reserved_changed, note, created_by)
                VALUES (item.variant_id, 'Cancellation (Return)', item.quantity, 0, 'Order ' || NEW.id || ' Cancelled/Refunded', 'system');
            ELSE
                INSERT INTO public.inventory_logs (variant_id, change_type, quantity_changed, reserved_changed, note, created_by)
                VALUES (item.variant_id, 'Cancellation (Release)', 0, -item.quantity, 'Order ' || NEW.id || ' Cancelled/Failed', 'system');
            END IF;
        END LOOP;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =====================================================================
-- 10. ADMIN TRUSTED IPS (IP-based 2FA bypass after initial verification)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.admin_trusted_ips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    ip_address TEXT NOT NULL,
    label TEXT,
    user_agent TEXT,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, ip_address)
);
CREATE INDEX IF NOT EXISTS idx_admin_trusted_ips_lookup ON public.admin_trusted_ips(user_id, ip_address);
ALTER TABLE public.admin_trusted_ips ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read own trusted ips" ON public.admin_trusted_ips;
CREATE POLICY "Admins read own trusted ips" ON public.admin_trusted_ips
    FOR SELECT TO authenticated USING (user_id = auth.uid() AND public.is_admin());

COMMIT;
