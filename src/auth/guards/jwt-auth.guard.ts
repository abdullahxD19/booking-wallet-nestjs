import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AccessTokenPayload } from '../auth.service.js';

// @Injectable() عشان NestJS تقدر تدير الكلاس ده وتحقن جواه (Inject) حاجات تانية
@Injectable()
// implements CanActivate بتفرض علينا نكتب دالة اسمها canActivate جوه الكلاس
export class JwtAuthGuard implements CanActivate {
    constructor(
        // بنطلب JwtService عشان نفك التوكين ونتأكد إن التوقيع بتاعها سليم
        private readonly jwtService: JwtService,
        // بنطلب Reflector عشان نعرف نقرأ الستيكر (@Public) من فوق الـ Routes
        private readonly reflector: Reflector,
    ) {}

    // الدالة دي بتشتغل أوتوماتيك قبل أي Route، ولازم ترجع Promise<boolean>
    async canActivate(context: ExecutionContext): Promise<boolean> {
        // 1. بنستخدم Reflector عشان ندور على الستيكر اللي اسمه IS_PUBLIC_KEY ('isPublic')
        // getAllAndOverride بتبص في مكانين بالترتيب:
        //   - الأول: context.getHandler() = فوق الدالة نفسها (مثلاً login)
        //   - التاني: context.getClass()   = فوق الكلاس كله (AuthController)
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);

        // لو لقينا الستيكر فعلاً (يعني @Public() موجودة) ← عدّي الطلب على طول وماتسألش عن توكين
        if (isPublic) {
            return true;
        }

        // 2. بما إن NestJS ممكن تشتغل HTTP أو WebSockets،
        // سطر switchToHttp().getRequest() بيطلع لنا كائن الـ request بتاع Express
        const request = context.switchToHttp().getRequest<Request>();

        // بننده دالة مساعدة (تحت) عشان تقص التوكين من الهيدر Authorization: Bearer <token>
        const token = this.extractTokenFromHeader(request);

        // لو اليوزر مبعتش توكين أصلاً ← ارفض الطلب فوراً بـ 401
        if (!token) {
            throw new UnauthorizedException('Missing access token');
        }

        // 3. التحقق من صحة التوكين
        try {
            // verifyAsync بتتأكد من حاجتين مع بعض:
            //   - إن التوكين متوقعة بالـ JWT_SECRET بتاعنا ومحدش لعب فيها
            //   - وإن تاريخ انتهائها (15 دقيقة) لسه مخلصش
            // ولو كل حاجة تمام، بترجع الـ payload (اللي هو sub, tenantId, role)
            const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
                token,
            );

            // 4. بنلزق الـ payload جوه request.user
            // (عملنا 'as Request & { user: AccessTokenPayload }' عشان TypeScript ترضى وتفهم إننا زودنا خاصية user على request)
            (request as Request & { user: AccessTokenPayload }).user = payload;
        } catch {
            // لو verifyAsync فشلت (توكين مضروب أو منتهي) ← ارفض الطلب بـ 401
            throw new UnauthorizedException('Invalid or expired access token');
        }

        // 5. لو وصلنا لحد هنا يبقى التوكين سليم 100% ← افتح الباب وعدّي الطلب
        return true;
    }

    // دالة مساعدة خاصة بالـ Guard بس عشان تفصل كلمة "Bearer" عن التوكين
    private extractTokenFromHeader(request: Request): string | undefined {
        // request.headers.authorization بيكون شكلها: "Bearer eyJhbGci..."
        // .split(' ') بتقسمها لنصين في array: ['Bearer', 'eyJhbGci...']
        // ولو الهيدر مش موجود خالص، ?? [] بتخليها array فاضية عشان متعملش crash
        const [type, token] = request.headers.authorization?.split(' ') ?? [];

        // لو أول كلمة هي فعلاً 'Bearer' رجّع التوكين، غير كده رجّع undefined
        return type === 'Bearer' ? token : undefined;
    }
}