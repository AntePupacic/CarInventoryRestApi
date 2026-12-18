import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export interface AuthUser {
  id: number;
  username: string;
  /** administrator (bogdan) – jedini smije upravljati korisnicima */
  isAdmin: boolean;
}

export const IS_PUBLIC = 'isPublic';
/** Ruta dostupna bez prijave (samo login i refresh) */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Prijavljeni korisnik iz JWT-a */
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);
