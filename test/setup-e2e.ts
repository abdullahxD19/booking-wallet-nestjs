// المتغيرات دي بتتحمّل مرة واحدة قبل ما أي ملف e2e test يشتغل
process.env.JWT_SECRET ??= 'test-secret-key-12345';
process.env.JWT_ACCESS_EXPIRES_IN ??= '15m';
process.env.REDIS_HOST ??= 'localhost';
process.env.REDIS_PORT ??= '6379';