import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database/database.service';
import { IS_PUBLIC, isRole, MIN_ROLE, Role, ROLE_RANK } from './decorators';

/**
 * Globalni guard: svaki zahtjev mora imati važeći "Authorization: Bearer <accessToken>"
 * (osim ruta označenih s @Public). Provjerava i da korisnik još postoji, da je aktivan
 * i da token nije izdan prije zadnje promjene lozinke (token_version).
 * Na kraju provjerava ulogu (@MinRole; bez oznake GET smije svatko, izmjene samo admin).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService, private readonly db: DatabaseService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Niste prijavljeni.');
    let payload: { sub: number; username: string; ver: number; typ?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Token nije valjan ili je istekao.');
    }
    if (payload.typ !== 'access') throw new UnauthorizedException('Token nije valjan.');
    const u = await this.db.get(
      'SELECT id, username, is_active, token_version, role FROM users WHERE id = ?',
      payload.sub,
    );
    if (!u || !u.is_active) throw new UnauthorizedException('Korisnik ne postoji ili je deaktiviran.');
    if (payload.ver !== u.token_version) throw new UnauthorizedException('Lozinka je promijenjena – prijavite se ponovno.');
    const role: Role = isRole(u.role) ? u.role : 'viewer';
    req.user = { id: u.id, username: u.username, role, isAdmin: role === 'admin' };

    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    const required = this.reflector.getAllAndOverride<Role>(MIN_ROLE, [ctx.getHandler(), ctx.getClass()]) ?? (readOnly ? 'viewer' : 'admin');
    if (ROLE_RANK[role] < ROLE_RANK[required]) {
      throw new ForbiddenException(required === 'admin' ? 'Za ovu radnju potrebna su administratorska prava.' : 'Nemate ovlasti za ovu radnju (samo pregled).');
    }
    return true;
  }
}
