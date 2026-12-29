import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';

export interface BookingRecord {
    id: string;
    tenantId: string;
    serviceId: string;
    userId: string;
    startAt: Date;
    endAt: Date;
    status: 'pending' | 'confirmed' | 'cancelled';
    createdAt: Date;
    updatedAt?: Date;
}

@Injectable()
export class BookingsService {
    constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

    async create(
        tenantId: string,
        userId: string,
        dto: CreateBookingDto,
    ): Promise<BookingRecord> {
        // 1. نتأكد إن startAt تاريخ سليم
        const startDate = new Date(dto.startAt);
        if (Number.isNaN(startDate.getTime())) {
            throw new BadRequestException('Invalid startAt date');
        }

        // 2. نجيب مدة الخدمة من الداتابيز ونتأكد إنها موجودة ونشطة وتابعة لنفس الـ tenant
        const serviceResult = await this.pool.query<{ durationMinutes: number }>(
            `SELECT duration_minutes AS "durationMinutes"
            FROM services
            WHERE id = $1 AND tenant_id = $2 AND is_active = TRUE`,
            [dto.serviceId, tenantId],
        );

        if (serviceResult.rowCount === 0) {
            throw new NotFoundException('Active service not found');
        }

        // 3. نحسب endAt أوتوماتيك من duration_minutes
        const durationMs = serviceResult.rows[0].durationMinutes * 60 * 1000;
        const endDate = new Date(startDate.getTime() + durationMs);

        try {
            const result = await this.pool.query<BookingRecord>(
                `INSERT INTO bookings (tenant_id, service_id, user_id, start_at, end_at, status)
                VALUES ($1, $2, $3, $4, $5, 'confirmed')
                RETURNING id, tenant_id AS "tenantId", service_id AS "serviceId",
                          user_id AS "userId", start_at AS "startAt", end_at AS "endAt",
                          status, created_at AS "createdAt"`,
                [tenantId, dto.serviceId, userId, startDate.toISOString(), endDate.toISOString()],
            );
            return result.rows[0];
        } catch (err: any) {
            // كود 23P01 في Postgres هو exclusion_violation (تداخل في الميعاد لنفس الشركة ونفس الخدمة)
            if (err?.code === '23P01') {
                throw new ConflictException('This time slot is already booked');
            }
            throw err;
        }
    }

    async findAllByTenant(tenantId: string): Promise<BookingRecord[]> {
        const result = await this.pool.query<BookingRecord>(
            `SELECT id, tenant_id AS "tenantId", service_id AS "serviceId",
                    user_id AS "userId", start_at AS "startAt", end_at AS "endAt",
                    status, created_at AS "createdAt", updated_at AS "updatedAt"
            FROM bookings
            WHERE tenant_id = $1
            ORDER BY start_at ASC`,
            [tenantId],
        );
        return result.rows;
    }

    async cancel(
        tenantId: string,
        bookingId: string,
    ): Promise<BookingRecord> {
        const result = await this.pool.query<BookingRecord>(
            `UPDATE bookings
            SET status = 'cancelled', updated_at = NOW()
            WHERE id = $1 AND tenant_id = $2 AND status <> 'cancelled'
            RETURNING id, tenant_id AS "tenantId", service_id AS "serviceId",
                      user_id AS "userId", start_at AS "startAt", end_at AS "endAt",
                      status, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [bookingId, tenantId],
        );

        if (result.rowCount === 0) {
            throw new NotFoundException('Booking not found or already cancelled');
        }

        return result.rows[0];
    }
}