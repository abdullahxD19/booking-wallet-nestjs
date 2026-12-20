import { Injectable, Inject } from "@nestjs/common";
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { PG_POOL } from "../database/database.module.js";
import { REDIS_CLIENT } from "../redis/redis.module.js";

@Injectable()
export class HealthService {
    constructor (
        @Inject(PG_POOL) private readonly pool: Pool,
        @Inject(REDIS_CLIENT) private readonly redis: Redis,
    ) {}

    async check() {
        let postgresStatus = 'up';
        let redisStatus = 'up';

        try {
            await this.pool.query("SELECT 1");
        } catch {
            let postgresStatus = 'down';
        }

        try {
            await this.redis.ping();
        } catch {
            let redisStatus = 'down';
        }

        return {
            status: (postgresStatus === 'up' && redisStatus === 'up')? 'ok': 'error',
            postgresStatus,
            redisStatus,
        };
    }
}