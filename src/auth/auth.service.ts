import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { PG_POOL } from "../database/database.module.js";
import { JwtService } from "@nestjs/jwt";
import type { Pool } from "pg";
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from "crypto";

export interface AccessTokenPayload {
    sub: string;
    tenantId: string;
    role: 'member' | 'admin' | 'owner';
}

export interface RegisterInput {
    tenantName: string;
    tenantSlug: string;
    email: string;
    password: string;
}

export interface AuthResult {
    user: {
        id: string;
        email: string;
        role: 'member' | 'admin' | 'owner';
        tenantId: string;
        tenantSlug: string;
    };
    accessToken: string;
    refreshToken: string;
    refreshTokenExpiresAt: Date;
}

export interface LoginInput {
    tenantSlug: string;
    email: string;
    password: string;
}

@Injectable()
export class AuthService {
    constructor(
        @Inject(PG_POOL) private readonly pool: Pool,
        private readonly jwtService: JwtService,
    ) {}

    private generateRefreshToken(): string {
        return randomBytes(32).toString('hex');
    }

    private hashToken(rawToken: string): string {
        return createHash('sha256').update(rawToken).digest('hex');
    }

    private signAccessToken(payload: AccessTokenPayload): Promise<string> {
        return this.jwtService.signAsync(payload);
    }

    async register(input: RegisterInput): Promise<AuthResult>{
        const client = await this.pool.connect();
        try{
            await client.query("BEGIN");
            
            // 1. إنشاء الشركة (Tenant)
            const tenantResult = await client.query<{id: string, slug: string}>(
                `INSERT INTO tenants (name, slug) VALUES ($1 , $2)
                RETURNING id, slug`,
                [input.tenantName, input.tenantSlug.toLowerCase()],
            ); 

            const tenant = tenantResult.rows[0]

            // 2. عمل Hash للباسورد بـ argon2id وإنشاء أول مستخدم كـ owner
            const passwordHash = await argon2.hash(input.password, {
                type: argon2.argon2id,
            });

            const userResult = await client.query<{
                id: string, 
                email: string, 
                role: 'member' | 'admin' | 'owner'
            }>(
                `INSERT INTO users (tenant_id, email, password_hash, role)
                VALUES ($1, $2, $3, 'owner')
                RETURNING id, email, role`,
                [tenant.id, input.email.toLowerCase(), passwordHash]
            )

            const user = userResult.rows[0];

            // 3. توليد Refresh Token وحفظ الـ SHA-256 hash بتاعه في الداتابيز
            const rawRefreshToken = this.generateRefreshToken();
            const refreshTokenHash = this.hashToken(rawRefreshToken);
            const familyId = randomUUID();
            const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 أيام

            await client.query(
                `INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
                VALUES ($1, $2, $3, $4, $5)`,
                [user.id, tenant.id, familyId, refreshTokenHash, expiresAt],
            );

            await client.query('COMMIT');

            // 4. توقيع Access Token قصير العمر
            const accessToken = await this.signAccessToken({
                sub: user.id,
                tenantId: tenant.id,
                role: user.role,
            });

            return {
                user: {
                    id: user.id,
                    email: user.email,
                    role: user.role,
                    tenantId: tenant.id,
                    tenantSlug: tenant.slug,
                },
                accessToken,
                refreshToken: rawRefreshToken,
                refreshTokenExpiresAt: expiresAt,
            };
        }catch(error: any){
            await client.query('ROLLBACK');
            // كود 23505 في PostgreSQL معناه Unique violation (مثلاً slug مكرر)
            if (error?.code === '23505') {
                throw new ConflictException('Tenant slug or email already exists');
            }
            throw error;
        }finally{
            client.release();
        }
    }

    async login(input: LoginInput): Promise<AuthResult> {
        const userResult = await this.pool.query<{
            id: string;
            email: string;
            password_hash: string;
            role: 'member' | 'admin' | 'owner';
            is_active: boolean;
            tenant_id: string;
            tenant_slug:string;
            tenant_status: 'active' | 'suspended';
        }>(
            `SELECT 
            u.id,
            u.email,
            u.password_hash,
            u.role,
            u.is_active,
            t.id AS tenant_id,
            t.slug AS tenant_slug,
            t.status AS tenant_status
            FROM users u
            INNER JOIN tenants t
            ON t.id = u.tenant_id
            WHERE t.slug = $1 AND u.email = $2
            LIMIT 1`,
            [input.tenantSlug.toLowerCase(), input.email.toLowerCase()],
        );
            
        const user = userResult.rows[0];
        // 2. رسالة خطأ عامة عشان منكشفش للمهاجم هل الإيميل ولا الشركة ولا الباسورد هما الغلط
        if(!user || !user.is_active || user.tenant_status !== "active"){
            throw new UnauthorizedException('Invalid credentials');
        }

        // 3. التحقق من الباسورد بـ argon2.verify
        const isPasswordValid = await argon2.verify(
            user.password_hash,
            input.password,
        )

        if(!isPasswordValid){
            throw new UnauthorizedException('Invalid credentials');
        }

        // 4. توليد Refresh Token وحفظ الـ SHA-256 hash بتاعه في الداتابيز
        const rawRefreshToken = this.generateRefreshToken();
        const refreshTokenHash = this.hashToken(rawRefreshToken);
        const familyId = randomUUID();
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 أيام

        await this.pool.query(
            `INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
            VALUES ($1, $2, $3, $4, $5)`,
            [user.id, user.tenant_id, familyId, refreshTokenHash, expiresAt],
        );

        // 5. توقيع Access Token قصير العمر
        const accessToken = await this.signAccessToken({
            sub: user.id,
            tenantId: user.tenant_id,
            role: user.role,
        });

        return {
            user: {
                id: user.id,
                email: user.email,
                role: user.role,
                tenantId: user.tenant_id,
                tenantSlug: user.tenant_slug,
            },
            accessToken,
            refreshToken: rawRefreshToken,
            refreshTokenExpiresAt: expiresAt,
        };
    }

    async refresh(rawRefreshToken: string): Promise<AuthResult> {
        if (!rawRefreshToken) {
            throw new UnauthorizedException('Refresh token is required');
        }

        const tokenHash = this.hashToken(rawRefreshToken);
        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            // 1. البحث عن التوكين مع قفل الصف (FOR UPDATE) لمنع الـ Race Condition
            const tokenResult = await client.query<{
                id: string;
                user_id: string;
                tenant_id: string;
                family_id: string;
                expires_at: Date;
                revoked_at: Date | null;
                email: string;
                role: 'member' | 'admin' | 'owner';
                is_active: boolean;
                tenant_slug: string;
                tenant_status: 'active' | 'suspended';
            }>(
                `SELECT
                rt.id,
                rt.user_id,
                rt.tenant_id,
                rt.family_id,
                rt.expires_at,
                rt.revoked_at,
                u.email,
                u.role,
                u.is_active,
                t.slug AS tenant_slug,
                t.status AS tenant_status
                FROM refresh_tokens rt
                INNER JOIN users u ON u.id = rt.user_id
                INNER JOIN tenants t ON t.id = rt.tenant_id
                WHERE rt.token_hash = $1
                LIMIT 1
                FOR UPDATE OF rt`,
                [tokenHash],
            );

            const stored = tokenResult.rows[0];

            if (!stored) {
                await client.query('ROLLBACK');
                throw new UnauthorizedException('Invalid refresh token');
            }

            // 2. Reuse Detection: لو التوكين ده اتلغى قبل كده وحد بيحاول يستخدمه تاني!
            if (stored.revoked_at !== null) {
                await client.query(
                    `UPDATE refresh_tokens
                    SET revoked_at = NOW()
                    WHERE family_id = $1 AND revoked_at IS NULL`,
                    [stored.family_id],
                );
                // بنعمل COMMIT هنا عشان نثبّت إلغاء الـ family كلها في الداتابيز قبل ما نرمي الخطأ
                await client.query('COMMIT');
                throw new UnauthorizedException('Refresh token reuse detected');
            }

            // 3. التأكد من إن التوكين مانتهاش وإن اليوزر والشركة لسه شغالين
            if (
                stored.expires_at.getTime() <= Date.now() ||
                !stored.is_active ||
                stored.tenant_status !== 'active'
            ) {
                await client.query(
                    `UPDATE refresh_tokens
                    SET revoked_at = NOW()
                    WHERE id = $1`,
                    [stored.id],
                );
                await client.query('COMMIT');
                throw new UnauthorizedException('Refresh token expired or inactive');
            }

            // 4. الـ Rotation: إلغاء التوكين القديم
            await client.query(
                `UPDATE refresh_tokens
                SET revoked_at = NOW()
                WHERE id = $1`,
                [stored.id],
            );

            // 5. توليد Refresh Token جديد بنفس الـ family_id
            const newRawRefreshToken = this.generateRefreshToken();
            const newRefreshTokenHash = this.hashToken(newRawRefreshToken);
            const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

            await client.query(
                `INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
                VALUES ($1, $2, $3, $4, $5)`,
                [
                    stored.user_id,
                    stored.tenant_id,
                    stored.family_id,
                    newRefreshTokenHash,
                    newExpiresAt,
                ],
            );

            await client.query('COMMIT');

            // 6. إصدار Access Token جديد
            const accessToken = await this.signAccessToken({
                sub: stored.user_id,
                tenantId: stored.tenant_id,
                role: stored.role,
            });

            return {
                user: {
                    id: stored.user_id,
                    email: stored.email,
                    role: stored.role,
                    tenantId: stored.tenant_id,
                    tenantSlug: stored.tenant_slug,
                },
                accessToken,
                refreshToken: newRawRefreshToken,
                refreshTokenExpiresAt: newExpiresAt,
            };
        } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    async logout(rawRefreshToken: string | undefined): Promise<void> {
        if (!rawRefreshToken) {
        return;
        }

        const tokenHash = this.hashToken(rawRefreshToken);

        await this.pool.query(
            `UPDATE refresh_tokens
            SET revoked_at = NOW()
            WHERE token_hash = $1 AND revoked_at IS NULL`,
            [tokenHash],
        );
    }
}