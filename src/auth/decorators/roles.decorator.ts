import { SetMetadata } from '@nestjs/common';

// نوع الأدوار المسموح بيها في المشروع عشان TypeScript تمنعنا نغلط في الإملاء
export type UserRole = 'owner' | 'admin' | 'member';

// المفتاح (اسم الستيكر) اللي هنلزق بيه الأدوار على الـ Route
export const ROLES_KEY = 'roles';

// دالة بتاخد دور أو أكتر (مثلاً @Roles('owner', 'admin'))
// وبتلزقهم كـ Array في الـ Metadata باسم 'roles'
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);