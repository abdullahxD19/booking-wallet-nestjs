import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import cookieParser from 'cookie-parser';
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useGlobalPipes(
    new ValidationPipe({
      // بيمسح أي حقول زيادة اليوزر يبعتها مش متعرفة في الـ DTO
      whitelist: true,
      // بيرجع 400 Bad Request لو اليوزر بعت حقل مش مسموح بيه أصلاً
      forbidNonWhitelisted: true,
      // بيحوّل الـ plain JSON object لـ instance من الـ DTO class أوتوماتيك
      transform: true,
    }),
  );
  app.useLogger(app.get(Logger));
  app.use(cookieParser());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
