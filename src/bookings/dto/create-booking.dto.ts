import { IsISO8601, IsUUID } from 'class-validator';

export class CreateBookingDto {
    @IsUUID()
    serviceId!: string;

    @IsISO8601()
    startAt!: string;
}