import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AccessTokenPayload } from '../auth.service.js';

// createParamDecorator بتخلينا نعمل Parameter Decorator مخصص زي @Body() و @Req() بالظبط
export const CurrentUser = createParamDecorator(
    // _data: أي قيمة بتتبعت جوه القوس (مثلاً @CurrentUser('sub')) - مش محتاجينها هنا فحطينا _ في أولها
    // ctx: هو الـ ExecutionContext اللي شايل الـ request بتاع الطلب الحالي
    (_data: unknown, ctx: ExecutionContext): AccessTokenPayload => {
        const request = ctx.switchToHttp().getRequest<Request>();
        return (request as Request & { user: AccessTokenPayload }).user;
    },
);