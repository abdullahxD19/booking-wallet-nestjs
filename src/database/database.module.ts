import { Global, Module } from "@nestjs/common";
import { Pool } from 'pg';

export const PG_POOL = 'PG_POOL';

@Global()
@Module({
    providers: [
        {
            provide: PG_POOL,
            useFactory: () => {
                return new Pool({
                    host: 'localhost',
                    port: 5432,
                    user: 'postgres',
                    password: 'password',
                    database: 'booking_wallet',
                });
            },
        },
    ],
    exports: [PG_POOL],
})
export class DatabaseModule {}