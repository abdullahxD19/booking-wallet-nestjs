import {
    Body,
    Controller,
    Get,
    Param,
    Patch,
    Post,
    Req,
    UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import {
    ServicesService,
} from './services.service.js';
import { CreateServiceDto } from './dto/create-service.dto.js'; 
import { UpdateServiceDto } from './dto/update-service.dto.js';

@Controller('services')
export class ServicesController {
    constructor(private readonly servicesService: ServicesService) {}

    // الـ owner والـ admin بس هم اللي يقدروا يضيفوا خدمات جديدة
    @Post()
    @UseGuards(RolesGuard)
    @Roles('owner', 'admin')
    create(@Req() req: any, @Body() dto: CreateServiceDto) {
        // بنجيب tenantId من التوكين (req.user) مش من الـ body عشان نعزل بيانات كل شركة
        return this.servicesService.create(req.user.tenantId, dto);
    }

    // أي يوزر مسجّل دخول في الشركة يقدر يشوف الخدمات النشطة
    @Get()
    findAll(@Req() req: any) {
        return this.servicesService.findAllByTenant(req.user.tenantId);
    }

    // تعديل أو إيقاف خدمة للـ owner والـ admin فقط
    @Patch(':id')
    @UseGuards(RolesGuard)
    @Roles('owner', 'admin')
    update(
        @Req() req: any,
        @Param('id') id: string,
        @Body() dto: UpdateServiceDto,
    ) {
        return this.servicesService.update(req.user.tenantId, id, dto);
    }
}