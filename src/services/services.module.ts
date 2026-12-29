import { Module } from '@nestjs/common';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';

@Module({
    controllers: [ServicesController],
    providers: [ServicesService],
    // بنعمل export للسيرفس عشان نقدر نستخدمها جوه BookingsModule قدام لو احتجنا
    exports: [ServicesService],
})
export class ServicesModule {}