import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { DatabaseError } from 'pg';

/**
 * Jedinstven oblik grešaka: { statusCode, message, error }.
 * Greške iz PostgreSQL-a (ograničenja, krivi tip) pretvaraju se u 400/404/409 umjesto 500.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (e instanceof HttpException) {
      const body = e.getResponse();
      res.status(e.getStatus()).json(typeof body === 'string' ? { statusCode: e.getStatus(), message: body } : body);
      return;
    }
    if (e instanceof DatabaseError) {
      const map: Record<string, [number, string]> = {
        '23505': [HttpStatus.CONFLICT, 'Zapis s tim vrijednostima već postoji.'],
        '23503': [HttpStatus.BAD_REQUEST, 'Povezani zapis ne postoji ili se još koristi.'],
        '23502': [HttpStatus.BAD_REQUEST, 'Nedostaje obavezna vrijednost.'],
        '23514': [HttpStatus.BAD_REQUEST, 'Neispravna vrijednost.'],
        '22P02': [HttpStatus.BAD_REQUEST, 'Neispravan format vrijednosti.'],
        '22003': [HttpStatus.BAD_REQUEST, 'Vrijednost je izvan dopuštenog raspona.'],
        '22007': [HttpStatus.BAD_REQUEST, 'Neispravan datum.'],
        '22008': [HttpStatus.BAD_REQUEST, 'Neispravan datum.'],
      };
      const m = map[e.code as string];
      if (m) {
        res.status(m[0]).json({ statusCode: m[0], message: m[1], detail: e.detail || e.message });
        return;
      }
    }
    this.logger.error(e?.message, e?.stack);
    res.status(500).json({ statusCode: 500, message: 'Interna greška poslužitelja.' });
  }
}
