import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';

@Module({
    providers: [AuthService],
    imports: [
        JwtModule.register({
            global: true,
            secret: process.env.JWT_SECRET,
            signOptions: {
                expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN || '15m') as any,
            },
        }),
    ],
    controllers:[AuthController],
    exports: [AuthService],
})
export class AuthModule {}