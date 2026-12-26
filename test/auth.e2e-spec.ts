import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
// مكتبة cookie-parser عشان السيرفر جوه التيست يقدر يقرأ الـ HttpOnly Cookies زي main.ts بالظبط
import cookieParser from 'cookie-parser';
// supertest هي المكتبة اللي بتخلينا نبعت HTTP requests (GET, POST) جوه التيست
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

// describe بتجمع مجموعة تيستات ليها علاقة ببعض تحت عنوان واحد
describe('Auth & RBAC (e2e)', () => {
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
        // 4. بنشغّل التطبيق
        await app.init();
    });

    // afterAll بتشتغل مرة واحدة بعد ما كل التيستات تخلص عشان نقفل التطبيق والداتابيز بنظافة
    afterAll(async () => {
        await app.close();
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
});