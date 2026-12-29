import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
// مكتبة cookie-parser عشان السيرفر جوه التيست يقدر يقرأ الـ HttpOnly Cookies زي main.ts بالظبط
import cookieParser from 'cookie-parser';
// supertest هي المكتبة اللي بتخلينا نبعت HTTP requests (GET, POST) جوه التيست
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { Pool } from 'pg';
import { PG_POOL } from './../src/database/database.module.js'; // عدّل المسار لو مختلف
import { ValidationPipe } from '@nestjs/common';

// describe بتجمع مجموعة تيستات ليها علاقة ببعض تحت عنوان واحد
describe('Auth & RBAC (e2e)', () => {
    let dbPool: Pool;
    // متغير هنخزن فيه نسخة التطبيق اللي هتقوم وقت التيست
    let app: INestApplication<App>;
    
    const uniqueId = Date.now();
    const ownerEmail = `owner-${uniqueId}@example.com`;
    const password = 'Password123!';
    const tenantName = `Tenant-${uniqueId}`;
    const tenantSlug = `tenant-${uniqueId}`;

    // هنخزّن فيهم التوكين والكوكي عشان نستخدمهم في تيستات me و refresh اللي جايين
    let ownerAccessToken: string;
    let ownerRefreshCookie: string;

    // beforeAll بتشتغل مرة واحدة فقط قبل ما أي تيست في الملف ده يبدأ
    beforeAll(async () => {
        // 1. بنبني موديول تجريبي بيستورد AppModule بكل الحاجات اللي فيه (Guards, Auth, DB, Redis)
        const moduleFixture: TestingModule = await Test.createTestingModule({
            imports: [AppModule],
        }).compile();

        // 2. بنحوّل الموديول ده لتطبيق NestJS حقيقي
        app = moduleFixture.createNestApplication();
        // 3. بنفعّل cookie-parser (نفس اللي عاملينه في main.ts)
        app.use(cookieParser());
        app.useGlobalPipes(
            new ValidationPipe({
                // بيمسح أي حقول زيادة اليوزر يبعتها مش متعرفة في الـ DTO
                whitelist: true,
                // بيرجع 400 Bad Request لو اليوزر بعت حقل مش مسموح بيه أصلاً
                forbidNonWhitelisted: true,
                // بيحوّل الـ plain JSON object لـ instance من الـ DTO class أوتوماتيك
                transform: true,
            }),
);
        // 4. بنشغّل التطبيق
        await app.init();
        // نجيب نفس instance بتاع PG_POOL اللي التطبيق بيستخدمه
        dbPool = app.get<Pool>(PG_POOL);
    });

    // afterAll بتشتغل مرة واحدة بعد ما كل التيستات تخلص عشان نقفل التطبيق والداتابيز بنظافة
    afterAll(async () => {
        // نمسح الـ tenant بتاع التيست بس، وبسبب ON DELETE CASCADE بيتمسح معاه الـ users والـ refresh_tokens
        if (dbPool && tenantSlug) {
            await dbPool.query('DELETE FROM tenants WHERE slug = $1', [tenantSlug]);
        }
        if (app) {
            await app.close();
        }
    });

    // أول تيست بسيط جداً: نتأكد إن /health شغالة كـ @Public وبترجع 200
    it('GET /health should be public and return 200', async () => {
        await request(app.getHttpServer())
            .get('/health')
            .expect(200);
    });

    // 2. Register: إنشاء حساب جديد والتأكد من رجوع التوكين و الـ HttpOnly Cookie
    it('POST /auth/register should create an owner, return accessToken, and set HttpOnly cookie', async () => {
        const res = await request(app.getHttpServer())
            .post('/auth/register')
            // .send() بتبعت الـ JSON ده في الـ Request Body
            .send({
                tenantName,
                tenantSlug,
                email: ownerEmail,
                password,
            })
            .expect(201);

            // نتأكد إن الـ response فيه accessToken وإن الإيميل راجع صح
            expect(res.body.accessToken).toBeDefined();
            expect(res.body.user.email).toBe(ownerEmail);

            // نقرأ الهيدر set-cookie اللي السيرفر بعته للمتصفح
            const setCookieHeader = res.headers['set-cookie'];
            expect(setCookieHeader).toBeDefined();

            // ساعات set-cookie بيرجع كـ string واحدة أو array، فبنوحّده كـ array عشان نبحث جواه بأمان
            const cookies = Array.isArray(setCookieHeader)
                ? setCookieHeader
                : [setCookieHeader];
            // ندوّر على الكوكي اللي بتبدأ بـ refresh_token=
            const refreshCookie = cookies.find((c) => c.startsWith('refresh_token='));
            expect(refreshCookie).toBeDefined();
            // نتأكد إن الكوكي محمية بـ HttpOnly عشان JavaScript متقدرش تقرأها
            expect(refreshCookie).toContain('HttpOnly');

            // نحفظ التوكين والكوكي للتيستات اللي بعدها
            ownerAccessToken = res.body.accessToken;
            // split(';')[0] بتاخد جزء "refresh_token=القيمة" بس من غير باقي الخصائص زي Path و HttpOnly
            ownerRefreshCookie = refreshCookie!.split(';')[0];
    });

    // 3. Login بباسورد غلط ← لازم يرجّع 401
    it('POST /auth/login should reject wrong password with 401', async () => {
        await request(app.getHttpServer())
            .post('/auth/login')
            .send({
                tenantSlug,
                email: ownerEmail,
                password: 'WrongPassword!',
            })
            .expect(401);
    });

    // 4. Login بالبيانات الصح ← يرجّع 200 وتوكين جديد
    it('POST /auth/login should succeed with valid credentials', async () => {
        const res = await request(app.getHttpServer())
            .post('/auth/login')
            .send({
                tenantSlug,
                email: ownerEmail,
                password,
            })
            .expect(200);

        expect(res.body.accessToken).toBeDefined();
        ownerAccessToken = res.body.accessToken;

        const setCookieHeader = res.headers['set-cookie'];
        const cookies = Array.isArray(setCookieHeader)
            ? setCookieHeader
            : [setCookieHeader];
        const refreshCookie = cookies.find((c) => c?.startsWith('refresh_token='));
        ownerRefreshCookie = refreshCookie!.split(';')[0];
    });

    // 5. GET /auth/me من غير توكين ← لازم يرجّع 401
    it('GET /auth/me should reject unauthenticated requests with 401', async () => {
        await request(app.getHttpServer())
            .get('/auth/me')
            .expect(401);
    });

    // 6. GET /auth/me بتوكين سليم ← يرجّع 200 وبيانات اليوزر من التوكين
    it('GET /auth/me should return current user payload with valid access token', async () => {
        const res = await request(app.getHttpServer())
            .get('/auth/me')
            // بنبعت الـ Access Token في الهيدر Authorization بصيغة Bearer
            .set('Authorization', `Bearer ${ownerAccessToken}`)
            .expect(200);

        expect(res.body.id).toBeDefined();
        expect(res.body.tenantId).toBeDefined();
        expect(res.body.role).toBe('owner');
    });

    // 7. POST /auth/refresh من غير cookie ← لازم يرجّع 401
    it('POST /auth/refresh should reject missing refresh cookie with 401', async () => {
        await request(app.getHttpServer())
            .post('/auth/refresh')
            .expect(401);
    });

    // 8. POST /auth/refresh بـ cookie سليمة ← يرجّع 200 و accessToken جديد و refresh_token جديد (Rotation)
    it('POST /auth/refresh should rotate refresh token and return new accessToken', async () => {
        // ownerRefreshCookie متغير شايل الـ Cookie اللي رجعت من register/login
        const res = await request(app.getHttpServer())
            .post('/auth/refresh')
            .set('Cookie', ownerRefreshCookie)
            .expect(200);

        expect(res.body.accessToken).toBeDefined();

        // نتأكد إن السيرفر بعت refresh_token جديد في Set-Cookie
        const setCookieHeader = res.headers['set-cookie'];
        expect(setCookieHeader).toBeDefined();
        const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
        const newRefreshCookie = cookies.find((c: string) => c.startsWith('refresh_token='));
        expect(newRefreshCookie).toBeDefined();

        // نخزن القديم عشان نجرب بيه الـ Reuse Detection في التيست الجاي، ونحدّث الحالي
        const oldRefreshCookie = ownerRefreshCookie;
        ownerRefreshCookie = newRefreshCookie!;
        ownerAccessToken = res.body.accessToken;

        // 9. إعادة استخدام التوكين القديم ← لازم يرجّع 401 (Reuse Detection)
        await request(app.getHttpServer())
            .post('/auth/refresh')
            .set('Cookie', oldRefreshCookie)
            .expect(401);
    });

    // 10. POST /auth/logout ← يمسح الجلسة والـ Cookie ويرجّع { ok: true }
    it('POST /auth/logout should revoke session, clear cookie, and return 200', async () => {
        // نعمل login سريع الأول عشان ناخد refresh cookie صالحة (لأن التيست اللي فات لغى السلسلة بتاعة reuse detection)
        const loginRes = await request(app.getHttpServer())
            .post('/auth/login')
            .send({
                tenantSlug,
                email: ownerEmail,
                password,
            })
            .expect(200);

        const setCookieHeader = loginRes.headers['set-cookie'];
        const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
        const cookieToLogout = cookies.find((c: string) => c.startsWith('refresh_token='))!;

        // ننفّذ logout بالـ Cookie دي
        const logoutRes = await request(app.getHttpServer())
            .post('/auth/logout')
            .set('Cookie', cookieToLogout)
            .expect(200);

        expect(logoutRes.body).toEqual({ ok: true });

        // نتأكد إن الـ Cookie اتمسحت في الهيدر (قيمتها فاضية أو منتهية الصلاحية)
        const clearedCookies = Array.isArray(logoutRes.headers['set-cookie'])
            ? logoutRes.headers['set-cookie']
            : [logoutRes.headers['set-cookie']];
        const clearedRefreshCookie = clearedCookies.find((c: string) =>
            c.startsWith('refresh_token='),
        );
        expect(clearedRefreshCookie).toBeDefined();

        // نتأكد إن التوكين اللي اتعمله logout مبقاش شغال مع /auth/refresh
        await request(app.getHttpServer())
            .post('/auth/refresh')
            .set('Cookie', cookieToLogout)
            .expect(401);
    });
});