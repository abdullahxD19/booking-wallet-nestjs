import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { PG_POOL } from "../database/database.module.js";
import { JwtService } from "@nestjs/jwt";
import type { Pool } from "pg";
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from "crypto";

export interface AccessTokenPayload {
    sub: string,
    tenantId: string,
    role: 'member' | 'admin' | 'owner',
}

export interface RegisterInput {
    tenantName: string,
    tenantSlug: string,
    email: string,
    password: string,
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
}