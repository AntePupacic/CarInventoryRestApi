import { Body, Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { MinRole } from '../../auth/decorators';
import { toPartFilter } from '../../common/query';
import { PartFilterDto } from '../parts/parts.controller';
import { PartsService } from '../parts/parts.service';
import { MovementFilter, StockService } from '../stock/stock.service';

/* eslint-disable @typescript-eslint/no-require-imports */
const { buildWorkbook, buildMovementsWorkbook } = require('../../database/catalog/excel.js');

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const stamp = () => new Date().toISOString().slice(0, 10);

class ExportPartsDto {
  @ApiPropertyOptional({ type: PartFilterDto }) filter?: PartFilterDto;
  @ApiPropertyOptional({ description: 'Opis filtera za list "Info"' }) description?: string;
}
class MovementFilterDto {
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) from?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) to?: string;
  @ApiPropertyOptional({ enum: ['initial', 'in', 'out', 'adjust', 'count', 'transfer'] }) type?: string;
  @ApiPropertyOptional() partId?: number;
  @ApiPropertyOptional() categoryId?: number;
  @ApiPropertyOptional() q?: string;
}
class ExportMovementsDto {
  @ApiPropertyOptional({ type: MovementFilterDto }) filter?: MovementFilterDto;
  @ApiPropertyOptional({ description: 'Opis filtera za list "Info"' }) description?: string;
}

function send(res: Response, buf: Buffer, name: string, count: number) {
  res.setHeader('Content-Type', XLSX);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('X-Row-Count', String(count));
  res.send(buf);
}

/** Izvoz u Excel (.xlsx) – datoteka se vraća u odgovoru (umjesto spremanja na disk kao u desktop aplikaciji) */
@ApiTags('export')
@ApiBearerAuth()
@Controller('export')
export class ExportController {
  constructor(private readonly parts: PartsService, private readonly stock: StockService) {}

  @Post('parts')
  @MinRole('viewer')
  @HttpCode(200)
  @ApiProduces(XLSX)
  async exportParts(@Body() d: ExportPartsDto, @Res() res: Response) {
    const data = await this.parts.exportData(toPartFilter(d?.filter || {}));
    send(res, await buildWorkbook(data, d?.description), `inventar-dijelova-${stamp()}.xlsx`, data.parts.length);
  }

  @Get('parts')
  @ApiProduces(XLSX)
  async exportPartsGet(@Query() q: Record<string, string>, @Res() res: Response) {
    const data = await this.parts.exportData(toPartFilter(q));
    send(res, await buildWorkbook(data, q.description), `inventar-dijelova-${stamp()}.xlsx`, data.parts.length);
  }

  @Post('stock-movements')
  @MinRole('viewer')
  @HttpCode(200)
  @ApiProduces(XLSX)
  async exportMovements(@Body() d: ExportMovementsDto, @Res() res: Response) {
    const rows = await this.stock.exportMovementsData((d?.filter || {}) as MovementFilter);
    send(res, await buildMovementsWorkbook(rows, d?.description), `povijest-zaliha-${stamp()}.xlsx`, rows.length);
  }
}
