import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';

/** Servisi (kao u db.js) vraćaju true za uspjeh – klijent dobiva JSON { "success": true } */
@Injectable()
export class BooleanResultInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map((v) => (typeof v === 'boolean' ? { success: v } : v)));
  }
}
