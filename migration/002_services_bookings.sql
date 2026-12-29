-- تفعيل btree_gist عشان نقدر ندمج شرط التساوي (=) مع شرط التداخل الزمني (&&) في Index واحد
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE services (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- منع تكرار نفس اسم الخدمة جوه نفس الشركة
    CONSTRAINT uq_services_tenant_name UNIQUE (tenant_id, name)
);

CREATE TABLE bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    service_id UUID NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- ضمان إن وقت النهاية دايماً بعد وقت البداية
    CONSTRAINT chk_bookings_time_range CHECK (end_at > start_at),

    -- منع الـ Double Booking على مستوى الداتابيز نفسها
    CONSTRAINT ex_bookings_no_overlap EXCLUDE USING gist (
        tenant_id WITH =,
        service_id WITH =,
        tstzrange(start_at, end_at, '[)') WITH &&
    ) WHERE (status IN ('pending', 'confirmed'))
);

-- فهارس لتسريع استعلامات الخدمات والحجوزات جوه كل شركة
CREATE INDEX idx_services_tenant_active ON services(tenant_id, is_active);
CREATE INDEX idx_bookings_tenant_service_start ON bookings(tenant_id, service_id, start_at);
CREATE INDEX idx_bookings_tenant_user ON bookings(tenant_id, user_id);