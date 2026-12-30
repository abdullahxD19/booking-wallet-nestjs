import {
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { CreateServiceDto } from './dto/create-service.dto.js'; 
import { UpdateServiceDto } from './dto/update-service.dto.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import type { Redis } from 'ioredis';

// شكل الخدمة اللي راجعة من السيرفس (بعد تحويل snake_case لـ camelCase)
export interface ServiceRecord {
    id: string;
    tenantId: string;
    name: string;
    durationMinutes: number;
    priceCents: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt?: Date;
}

@Injectable()
export class ServicesService {
    constructor(
        @Inject(PG_POOL) private readonly pool: Pool,
        @Inject(REDIS_CLIENT) private readonly redis: Redis,
    ) {}

    private getCacheKey(tenantId: string): string {
        return `services:tenant:${tenantId}`;
    }

    async create(tenantId: string, dto: CreateServiceDto): Promise<ServiceRecord> {
        try {
            const result = await this.pool.query<ServiceRecord>(
            `INSERT INTO services (tenant_id, name, duration_minutes, price_cents)
            VALUES ($1, $2, $3, $4)
            RETURNING id, tenant_id AS "tenantId", name, duration_minutes AS "durationMinutes",
                      price_cents AS "priceCents", is_active AS "isActive", created_at AS "createdAt"`,
            [tenantId, dto.name, dto.durationMinutes, dto.priceCents],
            );

            // مسح الكاش عشان أول GET بعد التغيير تجيب الداتا الجديدة من Postgres
            await this.redis.del(this.getCacheKey(tenantId));

            return result.rows[0];

        } catch (err: any) {
            if (err?.code === '23505') {
                throw new ConflictException('Service with this name already exists');
            }
            throw err;
        }
    }

    async findAllByTenant(tenantId: string): Promise<ServiceRecord[]> {
        const cacheKey = this.getCacheKey(tenantId);

        // 1. نفحص Redis الأول
        const cached = await this.redis.get(cacheKey);
        if (cached) {
            return JSON.parse(cached) as ServiceRecord[];
        }

        // 2. Cache Miss: نجيبها من Postgres
        const result = await this.pool.query<ServiceRecord>(
            `SELECT id, tenant_id AS "tenantId", name, duration_minutes AS "durationMinutes",
                    price_cents AS "priceCents", is_active AS "isActive", created_at AS "createdAt"
            FROM services
            WHERE tenant_id = $1 AND is_active = TRUE
            ORDER BY created_at DESC`,
            [tenantId],
        );

        // 3. نخزن النتيجة في Redis لمدة 300 ثانية
        await this.redis.set(cacheKey, JSON.stringify(result.rows), 'EX', 300);

        return result.rows;
    }

    async update(
        tenantId: string,
        serviceId: string,
        dto: UpdateServiceDto,
    ): Promise<ServiceRecord> {
        // منع ضرب الداتابيز أو تحديث updated_at على الفاضي لو مبعتش أي حقل يتعدل
        if (
            dto.name === undefined &&
            dto.durationMinutes === undefined &&
            dto.priceCents === undefined &&
            dto.isActive === undefined
        ) {
            throw new BadRequestException('No fields provided to update');
        }
        const result = await this.pool.query<ServiceRecord>(
            `UPDATE services
            SET name = COALESCE($1, name),
                duration_minutes = COALESCE($2, duration_minutes),
                price_cents = COALESCE($3, price_cents),
                is_active = COALESCE($4, is_active),
                updated_at = NOW()
            WHERE id = $5 AND tenant_id = $6
            RETURNING id, tenant_id AS "tenantId", name, duration_minutes AS "durationMinutes",
                      price_cents AS "priceCents", is_active AS "isActive",
                      created_at AS "createdAt", updated_at AS "updatedAt"`,
            [
                dto.name ?? null,
                dto.durationMinutes ?? null,
                dto.priceCents ?? null,
                dto.isActive ?? null,
                serviceId,
                tenantId,
            ],
        );

        if (result.rowCount === 0) {
            throw new NotFoundException('Service not found');
        }

        // مسح الكاش عشان أول GET بعد التغيير تجيب الداتا الجديدة من Postgres
        await this.redis.del(this.getCacheKey(tenantId));

        return result.rows[0];
    }
}