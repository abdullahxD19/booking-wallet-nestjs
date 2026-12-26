import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';

@Module({
    providers: [AuthService],
    imports: [
        JwtModule.registerAsync({
            global: true,
            useFactory: () => {
                const secret = process.env.JWT_SECRET;
                if (!secret) {
                    throw new Error('JWT_SECRET environment variable is missing');
                }
                return {
                    secret,
                    signOptions: {
                    expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN ?? '15m') as any,
                    },
                };
            },
        }),
    ],
    controllers:[AuthController],
    exports: [AuthService, JwtModule],
})
export class AuthModule {}