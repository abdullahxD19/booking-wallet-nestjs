import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PG_POOL } from '../src/database/database.module.js';
import { REDIS_CLIENT } from '../src/redis/redis.module.js';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';

describe('Services & Bookings (e2e)', () => {
    let app: INestApplication;
    let pool: Pool;
    let redis: Redis;

    const tenantSlug = `test-clinic-${Date.now()}`;
    const startAt = '2027-01-15T10:00:00.000Z';
    let ownerToken: string;
    let serviceId: string;
    let tenantId: string;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [AppModule],
        }).compile();

        app = moduleRef.createNestApplication();
        app.use(cookieParser());
        app.useGlobalPipes(
            new ValidationPipe({
                whitelist: true,
                forbidNonWhitelisted: true,
                transform: true,
            }),
        );
        await app.init();

        pool = moduleRef.get<Pool>(PG_POOL);
        redis = moduleRef.get<Redis>(REDIS_CLIENT);

        // تسجيل tenant جديد (الـ user الأول بياخد role = 'owner')
        const registerRes = await request(app.getHttpServer())
            .post('/auth/register')
            .send({
                tenantName: 'Test Clinic',
                tenantSlug,
                email: `owner-${Date.now()}@test.com`,
                password: 'Password123!',
            })
            .expect(201);

        ownerToken = registerRes.body.accessToken;
        tenantId = registerRes.body.user.tenantId;

        // إنشاء خدمة جديدة بمدة 30 دقيقة
        const serviceRes = await request(app.getHttpServer())
            .post('/services')
            .set('Authorization', `Bearer ${ownerToken}`)
            .send({
                name: 'Consultation',
                durationMinutes: 30,
                priceCents: 15000,
            })
            .expect(201);

        serviceId = serviceRes.body.id;
    });

    afterAll(async () => {
        // تنظيف بيانات الـ test من Postgres و Redis
        await redis.del(`services:tenant:${tenantId}`);
        await pool.query('DELETE FROM bookings WHERE tenant_id = $1', [tenantId]);
        await pool.query('DELETE FROM services WHERE tenant_id = $1', [tenantId]);
        await pool.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
        await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
        await app.close();
    });

    it('prevents double booking under 10 concurrent requests', async () => {
        const requests = Array.from({ length: 10 }, () =>
            request(app.getHttpServer())
                .post('/bookings')
                .set('Authorization', `Bearer ${ownerToken}`)
                .send({ serviceId, startAt }),
        );

        const responses = await Promise.all(requests);
        const statuses = responses.map((r) => r.status);

        const createdCount = statuses.filter((s) => s === 201).length;
        const conflictCount = statuses.filter((s) => s === 409).length;

        expect(createdCount).toBe(1);
        expect(conflictCount).toBe(9);
    });

    it('caches services in Redis and invalidates on update', async () => {
        const cacheKey = `services:tenant:${tenantId}`;

        // أول GET: يحط النتيجة في Redis
        await request(app.getHttpServer())
            .get('/services')
            .set('Authorization', `Bearer ${ownerToken}`)
            .expect(200);

        const cachedAfterGet = await redis.get(cacheKey);
        expect(cachedAfterGet).not.toBeNull();

        // PATCH: يمسح الكاش
        await request(app.getHttpServer())
            .patch(`/services/${serviceId}`)
            .set('Authorization', `Bearer ${ownerToken}`)
            .send({ priceCents: 20000 })
            .expect(200);

        const cachedAfterUpdate = await redis.get(cacheKey);
        expect(cachedAfterUpdate).toBeNull();
    });
});