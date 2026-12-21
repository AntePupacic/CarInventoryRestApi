import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database/database.service';
import { isRole, Role } from './decorators';
import { DUMMY_HASH, hashPassword, randomToken, sha256, verifyPassword } from './password';

const MAX_FAILS = 5; // nakon 5 neuspjelih pokušaja…
const LOCK_SECONDS = 30; // …prijava se zaključava na 30 s (kao u desktop aplikaciji)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly refreshDays: number;

  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService, config: ConfigService) {
    this.refreshDays = Number(config.get('REFRESH_TTL_DAYS', 7));
  }

  private async issueTokens(user: { id: number; username: string }, client: ClientInfo, replacesId?: number) {
    const { token_version } = await this.db.get('SELECT token_version FROM users WHERE id = ?', user.id);
    const accessToken = await this.jwt.signAsync({ sub: user.id, username: user.username, ver: token_version, typ: 'access' });
    const refreshToken = randomToken();
    const r = await this.db.run(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip)
       VALUES (?, ?, now() + make_interval(days => ?::int), ?, ?)`,
      user.id, sha256(refreshToken), this.refreshDays, client.userAgent?.slice(0, 300), client.ip,
    );
    if (replacesId) await this.db.run('UPDATE refresh_tokens SET replaced_by = ? WHERE id = ?', r.lastInsertRowid, replacesId);
    const decoded: any = this.jwt.decode(accessToken);
    return {
      tokenType: 'Bearer',
      accessToken,
      expiresIn: decoded.exp - decoded.iat,
      refreshToken,
      refreshExpiresInDays: this.refreshDays,
      user: { id: user.id, username: user.username },
    };
  }

  async login(username: string, password: string, client: ClientInfo) {
    const u = await this.db.get(
      `SELECT *, (locked_until > now()) AS locked, ceil(extract(epoch FROM locked_until - now()))::int AS wait
       FROM users WHERE lower(username) = lower(?)`,
      String(username || '').trim(),
    );
    if (u?.locked) {
      throw new HttpException(`Previše neuspjelih pokušaja. Pokušajte ponovno za ${u.wait} s.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const ok = verifyPassword(password || '', u ? u.password_hash : DUMMY_HASH);
    if (!u || !ok || !u.is_active) {
      if (u) {
        await this.db.run(
          `UPDATE users SET failed_attempts = CASE WHEN failed_attempts + 1 >= ? THEN 0 ELSE failed_attempts + 1 END,
             locked_until = CASE WHEN failed_attempts + 1 >= ? THEN now() + make_interval(secs => ?) ELSE locked_until END
           WHERE id = ?`,
          MAX_FAILS, MAX_FAILS, LOCK_SECONDS, u.id,
        );
      }
      await sleep(400);
      throw new UnauthorizedException('Pogrešno korisničko ime ili lozinka.');
    }
    const prev = u.last_login;
    await this.db.run('UPDATE users SET last_login = LOCALTIMESTAMP(0), failed_attempts = 0, locked_until = NULL WHERE id = ?', u.id);
    const tokens = await this.issueTokens(u, client);
    return { ...tokens, user: { ...tokens.user, last_login: prev, role: u.role, is_admin: u.role === 'admin' } };
  }

  /** Zamjena refresh tokena za novi par (rotacija). Ponovna upotreba starog tokena opoziva sve sesije korisnika. */
  async refresh(refreshToken: string, client: ClientInfo) {
    if (!refreshToken) throw new UnauthorizedException('Nedostaje refresh token.');
    let reusedBy: number | null = null;
    const result = await this.db.tx(async () => {
      const t = await this.db.get(
        `SELECT t.*, u.username, u.is_active FROM refresh_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? FOR UPDATE OF t`,
        sha256(refreshToken),
      );
      if (!t) throw new UnauthorizedException('Refresh token nije valjan.');
      if (t.revoked_at) {
        // token je već iskorišten/opozvan – moguća krađa: opozovi sve sesije tog korisnika (izvan ove transakcije)
        reusedBy = t.user_id;
        return null;
      }
      if (new Date(t.expires_at) <= new Date() || !t.is_active) throw new UnauthorizedException('Refresh token je istekao.');
      await this.db.run('UPDATE refresh_tokens SET revoked_at = now() WHERE id = ?', t.id);
      return this.issueTokens({ id: t.user_id, username: t.username }, client, t.id);
    });
    if (reusedBy !== null) {
      await this.revokeAll(reusedBy);
      throw new UnauthorizedException('Refresh token je opozvan – prijavite se ponovno.');
    }
    return result;
  }

  /** Opoziva sve refresh tokene i poništava sve izdane access tokene korisnika */
  private async revokeAll(userId: number) {
    await this.db.tx(async () => {
      await this.db.run('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = ? AND revoked_at IS NULL', userId);
      await this.db.run('UPDATE users SET token_version = token_version + 1 WHERE id = ?', userId);
    });
  }

  /** Odjava: opoziva zadani refresh token, ili sve sesije korisnika ako token nije poslan / all=true */
  async logout(userId: number, refreshToken?: string, all = false) {
    if (refreshToken && !all) {
      await this.db.run('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = ? AND token_hash = ? AND revoked_at IS NULL', userId, sha256(refreshToken));
    } else {
      await this.revokeAll(userId); // odjava sa svih uređaja – i access tokeni odmah prestaju vrijediti
    }
    return true;
  }

  async me(userId: number) {
    return this.db.get(`SELECT id, username, role, (role = 'admin') AS is_admin, created_at, last_login FROM users WHERE id = ?`, userId);
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string, client: ClientInfo) {
    const u = await this.db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!u) throw new BadRequestException('Korisnik ne postoji.');
    if (!verifyPassword(currentPassword || '', u.password_hash)) throw new BadRequestException('Trenutna lozinka nije ispravna.');
    newPassword = String(newPassword || '');
    if (newPassword.length < 6) throw new BadRequestException('Nova lozinka mora imati najmanje 6 znakova.');
    if (newPassword === currentPassword) throw new BadRequestException('Nova lozinka mora biti različita od trenutne.');
    await this.db.tx(async () => {
      // token_version + 1 poništava sve ranije izdane access tokene; refresh tokeni se opozivaju
      await this.db.run('UPDATE users SET password_hash = ?, password_changed_at = now() WHERE id = ?', hashPassword(newPassword), userId);
      await this.revokeAll(userId);
    });
    // novi par tokena za trenutnu sesiju
    return this.issueTokens(u, client);
  }

  // ---------- korisnici (upravlja njima samo administrator – @MinRole('admin') na UsersController) ----------
  async listUsers() {
    return this.db.all(`SELECT id, username, is_active, role, (role = 'admin') AS is_admin, created_at, last_login FROM users ORDER BY lower(username)`);
  }

  async createUser(username: string, password: string, role: unknown = 'worker') {
    if (!isRole(role)) throw new BadRequestException('Nepoznata uloga (admin, worker ili viewer).');
    username = String(username || '').trim();
    if (!username) throw new BadRequestException('Korisničko ime je obavezno.');
    if (String(password || '').length < 6) throw new BadRequestException('Lozinka mora imati najmanje 6 znakova.');
    if (await this.db.get('SELECT 1 AS x FROM users WHERE lower(username) = lower(?)', username)) {
      throw new ConflictException('Korisnik s tim imenom već postoji.');
    }
    const r = await this.db.run('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', username, hashPassword(password), role);
    return { id: r.lastInsertRowid, username, role };
  }

  /** Promjena uloge. Admin ne može sam sebi oduzeti prava, a mora ostati barem jedan aktivni administrator. */
  async setUserRole(actorId: number, userId: number, role: unknown) {
    if (!isRole(role)) throw new BadRequestException('Nepoznata uloga (admin, worker ili viewer).');
    if (actorId === userId && role !== 'admin') throw new BadRequestException('Ne možete sami sebi oduzeti administratorska prava.');
    return this.db.tx(async () => {
      await this.db.exec('SELECT pg_advisory_xact_lock(424243)'); // dvije istodobne promjene ne smiju ukloniti zadnjeg admina
      const u = await this.db.get<{ role: Role }>('SELECT role FROM users WHERE id = ?', userId);
      if (!u) throw new BadRequestException('Korisnik ne postoji.');
      if (u.role === role) return true;
      await this.db.run('UPDATE users SET role = ? WHERE id = ?', role, userId);
      await this.assertActiveAdminLeft();
      await this.revokeAll(userId); // korisnik se ponovno prijavljuje pa aplikacija odmah prikazuje nova prava
      return true;
    });
  }

  private async assertActiveAdminLeft() {
    if (!(await this.db.get(`SELECT 1 AS x FROM users WHERE role = 'admin' AND is_active`))) {
      throw new BadRequestException('Mora ostati barem jedan aktivni administrator.');
    }
  }

  async setUserActive(actorId: number, userId: number, active: boolean) {
    if (actorId === userId && !active) throw new BadRequestException('Ne možete deaktivirati sami sebe.');
    return this.db.tx(async () => {
      await this.db.exec('SELECT pg_advisory_xact_lock(424243)');
      const r = await this.db.run('UPDATE users SET is_active = ?::boolean WHERE id = ?', active ? 'true' : 'false', userId);
      if (!r.rowCount) throw new BadRequestException('Korisnik ne postoji.');
      if (!active) {
        await this.assertActiveAdminLeft();
        await this.revokeAll(userId);
      }
      return true;
    });
  }
}
