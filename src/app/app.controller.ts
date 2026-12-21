import { BadRequestException, Controller, Get, NotFoundException, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { diskStorage } from 'multer';
import { MinRole } from '../auth/decorators';
import { AppPaths } from '../common/app-paths';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|svg)$/i;

@ApiTags('app')
@ApiBearerAuth()
@Controller()
export class AppController {
  constructor(private readonly config: ConfigService, private readonly paths: AppPaths) {}

  @Get('app/info')
  info() {
    return {
      version: process.env.npm_package_version || '0.1.0',
      database: `${this.config.get('PGHOST', 'localhost')}:${this.config.get('PGPORT', 5432)}/${this.config.get('PGDATABASE', 'car_inventory')}`,
      imagesUrl: '/api/images/',
    };
  }

  /** Učitavanje slike dijela (multipart, polje "file"); vraća naziv datoteke za PartDto.image */
  @Post('images')
  @MinRole('worker')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, IMAGE_EXT.test(file.originalname) && /^image\//.test(file.mimetype)),
    storage: diskStorage({
      destination: (_req, _f, cb) => cb(null, path.resolve(process.env.IMAGES_DIR || './data/images')),
      filename: (_req, f, cb) => cb(null, `${Date.now()}-${path.basename(f.originalname).replace(/[^\w.\-]/g, '_')}`),
    }),
  }))
  upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Pošaljite sliku (jpg, png, webp, gif, svg) u polju "file".');
    return { image: file.filename };
  }

  /** Slika dijela (zaštićeno kao i ostatak API-ja) */
  @Get('images/:name')
  image(@Param('name') name: string, @Res() res: Response) {
    const file = path.join(this.paths.imagesDir, path.basename(name));
    if (!IMAGE_EXT.test(file) || !fs.existsSync(file)) throw new NotFoundException('Slika ne postoji.');
    if (file.toLowerCase().endsWith('.svg')) res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.sendFile(file);
  }

  /** Sigurnosna kopija baze (pg_dump, custom format – vraća se pg_restore-om) */
  @Get('app/backup')
  @MinRole('admin')
  backup(@Res() res: Response) {
    const bin = this.config.get('PG_DUMP_PATH', 'pg_dump');
    const p = spawn(bin, ['-Fc', '--no-owner',
      '-h', this.config.get('PGHOST', 'localhost'), '-p', String(this.config.get('PGPORT', 5432)),
      '-U', this.config.get('PGUSER', 'postgres'), this.config.get('PGDATABASE', 'car_inventory')], {
      env: { ...process.env, PGPASSWORD: this.config.get('PGPASSWORD') },
    });
    let started = false;
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.stdout.on('data', (chunk) => {
      if (!started) {
        started = true;
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="inventar-backup-${new Date().toISOString().slice(0, 10)}.dump"`);
      }
      res.write(chunk);
    });
    const fail = (msg: string) => { if (!res.headersSent) res.status(500).json({ statusCode: 500, message: msg }); else res.end(); };
    p.on('error', (e) => fail(`pg_dump nije pokrenut (${e.message}). Postavite PG_DUMP_PATH u .env.`));
    p.on('close', (code) => { if (code === 0 && started) res.end(); else fail(`pg_dump nije uspio: ${err.trim()}`); });
  }
}
