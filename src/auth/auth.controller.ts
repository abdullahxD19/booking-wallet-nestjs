import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    Post,
    Req,
    Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
    AuthService,
    type LoginInput,
    type RegisterInput,
} from './auth.service.js';
import { Public } from './decorators/public.decorator.js';

const REFRESH_COOKIE_NAME = 'refresh_token';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    private setRefreshCookie(res: Response, token: string, expiresAt: Date) {
        res.cookie(REFRESH_COOKIE_NAME, token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/auth',
            expires: expiresAt,
        });
    }

    private clearRefreshCookie(res: Response) {
        res.clearCookie(REFRESH_COOKIE_NAME, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/auth',
        })
    }
    
    @Public()
    @Post('register')
    async register(
        @Body() body: RegisterInput,
        @Res({ passthrough: true }) res: Response,
    ) {
        const result = await this.authService.register(body);
        this.setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);

        return {
            user: result.user,
            accessToken: result.accessToken,
        };
    }

    @Public()
    @Post('login')
    @HttpCode(HttpStatus.OK)
    async login(
        @Body() body: LoginInput,
        @Res({ passthrough: true }) res: Response,
    ) {
        const result = await this.authService.login(body);
        this.setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);

        return {
            user: result.user,
            accessToken: result.accessToken,
        };
    }

    @Public()
    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    async refresh(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as
            | string
            | undefined;

        try {
            const result = await this.authService.refresh(rawRefreshToken ?? '');
            this.setRefreshCookie(
                res,
                result.refreshToken,
                result.refreshTokenExpiresAt,
            );

            return {
                user: result.user,
                accessToken: result.accessToken,
            };
        } catch (error) {
            // لو الـ Refresh فشل (منتهي أو اتسرق)، نمسح الـ Cookie من المتصفح فوراً
            this.clearRefreshCookie(res);
            throw error;
        }
    }

    @Public()
    @Post('logout')
    @HttpCode(HttpStatus.OK)
    async logout(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as
            | string
            | undefined;

        await this.authService.logout(rawRefreshToken);
        this.clearRefreshCookie(res);

        return { ok: true };
    }
};