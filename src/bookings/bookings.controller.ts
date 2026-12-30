import {
    Body,
    Controller,
    Get,
    Param,
    Patch,
    Post,
    Req,
} from '@nestjs/common';
import {
    BookingsService,
} from './bookings.service.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';

@Controller('bookings')
export class BookingsController {
    constructor(private readonly bookingsService: BookingsService) {}

    // أي يوزر مسجّل دخول في الشركة يقدر يحجز ميعاد
    @Post()
    create(@Req() req: any, @Body() dto: CreateBookingDto) {
        return this.bookingsService.create(
            req.user.tenantId,
            req.user.sub,
            dto,
        );
    }

    // عرض الحجوزات الخاصة بالشركة الحالية
    @Get()
    findAll(@Req() req: any) {
        return this.bookingsService.findAllByTenant(req.user.tenantId);
    }

    // إلغاء حجز (بيفرّغ الميعاد فوراً بسبب شرط WHERE في EXCLUDE constraint)
    @Patch(':id/cancel')
    cancel(@Req() req: any, @Param('id') id: string) {
        return this.bookingsService.cancel(req.user.tenantId, id);
    }
}