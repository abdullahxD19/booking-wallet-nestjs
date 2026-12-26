import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ROLES_KEY, type UserRole } from '../decorators/roles.decorator.js';
import type { AccessTokenPayload } from '../auth.service.js';

@Injectable()
export class RolesGuard implements CanActivate {
    // بنطلب Reflector عشان نعرف نقرأ ستيكر @Roles من فوق الـ Route
    constructor(private readonly reflector: Reflector) {}

    canActivate(context: ExecutionContext): boolean {
        // 1. بنقرأ الأدوار المطلوبة للـ Route ده (فوق الدالة الأول، وبعدين فوق الكلاس)
        const requiredRoles = this.reflector.getAllAndOverride<
            UserRole[] | undefined
        >(ROLES_KEY, [context.getHandler(), context.getClass()]);

        // لو مفيش @Roles() محطوطة على الـ Route أصلاً، أو الـ array فاضية:
        // يعني أي يوزر مسجّل دخول مسموح له ← عدّيه
        if (!requiredRoles || requiredRoles.length === 0) {
            return true;
        }

        // 2. بنجيب كائن الـ request ونطلع منه بيانات اليوزر اللي JwtAuthGuard حطها في request.user
        const request = context.switchToHttp().getRequest<Request>();
        const user = (request as Request & { user?: AccessTokenPayload }).user;

        // 3. لو لأي سبب مفيش user أصلاً أو دوره مش موجود ضمن الأدوار المطلوبة ← 403 Forbidden
        if (!user || !requiredRoles.includes(user.role as UserRole)) {
            throw new ForbiddenException(
                'You do not have permission to perform this action',
            );
        }

        // 4. دوره موجود ضمن المسموح بيهم ← افتح الباب وعدّيه
        return true;
    }
}