import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

/**
 * Uloge korisnika (od najviše prema najnižoj):
 *  - admin  – sve, uključujući konfiguraciju (kategorije, karakteristike, vozila…), uređivanje/brisanje dijelova i korisnike
 *  - worker – djelatnik: pregled, dodavanje novih dijelova i promjena količine (zaliha, vozila za dijelove)
 *  - viewer – samo pregled
 */
export type Role = 'admin' | 'worker' | 'viewer';
export const ROLES: readonly Role[] = ['admin', 'worker', 'viewer'];
export const ROLE_RANK: Record<Role, number> = { viewer: 0, worker: 1, admin: 2 };
export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);

export interface AuthUser {
  id: number;
  username: string;
  role: Role;
  /** role === 'admin' */
  isAdmin: boolean;
}

export const IS_PUBLIC = 'isPublic';
/** Ruta dostupna bez prijave (samo login i refresh) */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const MIN_ROLE = 'minRole';
/**
 * Najniža uloga potrebna za rutu (na metodi ili kontroleru).
 * Bez oznake: GET/HEAD smije svatko prijavljen, sve ostalo (POST/PUT/PATCH/DELETE) samo admin.
 */
export const MinRole = (role: Role) => SetMetadata(MIN_ROLE, role);

/** Prijavljeni korisnik iz JWT-a */
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);
