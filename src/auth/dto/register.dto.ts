import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

export class RegisterDto {
    @IsString()
    @MinLength(2)
    tenantName!: string;

    @IsString()
    @Matches(/^[a-z0-9-]+$/, {
        message: 'tenantSlug must contain only lowercase letters, numbers, and hyphens',
    })
    tenantSlug!: string;

    @IsEmail()
    email!: string;

    @IsString()
    @MinLength(8)
    password!: string;
}