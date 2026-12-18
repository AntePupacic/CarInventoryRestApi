import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database/database.service';
import { IS_PUBLIC } from './decorators';

/**
 * Globalni guard: svaki zahtjev mora imati važeći "Authorization: Bearer <accessToken>"
 * (osim ruta označenih s @Public). Provjerava i da korisnik još postoji, da je aktivan
 * i da token nije izdan prije zadnje promjene lozinke (token_version).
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
      'SELECT id, username, is_active, token_version, is_admin FROM users WHERE id = ?',
      payload.sub,
    );
    if (!u || !u.is_active) throw new UnauthorizedException('Korisnik ne postoji ili je deaktiviran.');
    if (payload.ver !== u.token_version) throw new UnauthorizedException('Lozinka je promijenjena – prijavite se ponovno.');
    req.user = { id: u.id, username: u.username, isAdmin: !!u.is_admin };
    return true;
  }
}
