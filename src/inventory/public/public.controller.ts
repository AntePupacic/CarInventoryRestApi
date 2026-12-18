import { Controller, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Public } from '../../auth/decorators';
import { AppPaths } from '../../common/app-paths';
import { DatabaseService } from '../../database/database.service';
import { PartsService } from '../parts/parts.service';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|svg)$/i;
const PUBLIC_SORTS = ['name', 'price_asc', 'price_desc', 'newest'];
const MAX_LIMIT = 60;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
};

/**
 * Javni (bez prijave) katalog za web stranicu: samo dijelovi kojih ima na zalihi (quantity > 0)
 * i koji su označeni za prikaz na webu (show_on_web),
 * i samo podaci koji smiju biti javni (bez količine, lokacije, min. zalihe, povijesti…).
 */
@ApiTags('public')
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly parts: PartsService, private readonly db: DatabaseService, private readonly paths: AppPaths) {}

  @Get('parts')
  @ApiQuery({ name: 'q', required: false, description: 'Pretraga (naziv, broj, OE, proizvođač, vozilo…)' })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'sort', required: false, enum: PUBLIC_SORTS })
  @ApiQuery({ name: 'limit', required: false, description: `zadano 24, najviše ${MAX_LIMIT}` })
  @ApiQuery({ name: 'offset', required: false })
  async search(@Query() q: Record<string, string>) {
    const { rows, total } = await this.parts.searchParts({
      q: q.q ? String(q.q).slice(0, 100) : undefined,
      categoryId: num(q.categoryId),
      inStock: true,
      showOnWeb: true,
      sort: PUBLIC_SORTS.includes(q.sort) ? q.sort : 'name',
      limit: Math.min(num(q.limit) || 24, MAX_LIMIT),
      offset: Math.min(num(q.offset) || 0, 100000),
    });
    return {
      total,
      rows: rows.map((r: any) => ({
        id: r.id,
        article_no: r.article_no,
        name: r.name,
        description: r.description,
        price: r.price,
        category_name: r.category_name,
        manufacturer_name: r.manufacturer_name,
        attr_summary: r.attr_summary,
        image: r.image ? `/api/public/images/${encodeURIComponent(r.image)}` : null,
      })),
    };
  }

  /** Kategorije u kojima trenutno ima dijelova na zalihi i za prikaz na webu (za filter na webu) */
  @Get('parts/categories')
  categories() {
    return this.db.all(`SELECT c.id, c.name, COUNT(*) AS count FROM parts p JOIN categories c ON c.id = p.category_id
      WHERE p.quantity > 0 AND p.show_on_web GROUP BY c.id, c.name ORDER BY lower(c.name)`);
  }

  /** Slika dijela – samo ako je koristi neki dio koji je na zalihi i prikazan na webu */
  @Get('images/:name')
  async image(@Param('name') name: string, @Res() res: Response) {
    const base = path.basename(name);
    const file = path.join(this.paths.imagesDir, base);
    const used = IMAGE_EXT.test(base) && (await this.db.get('SELECT 1 AS x FROM parts WHERE image = ? AND quantity > 0 AND show_on_web LIMIT 1', base));
    if (!used || !fs.existsSync(file)) throw new NotFoundException('Slika ne postoji.');
    if (base.toLowerCase().endsWith('.svg')) res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(file);
  }
}
