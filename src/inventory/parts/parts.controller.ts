import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AuthUser, CurrentUser, MinRole } from '../../auth/decorators';
import { toPartFilter } from '../../common/query';
import { AppPaths } from '../../common/app-paths';
import { StockService } from '../stock/stock.service';
import { PartsService } from './parts.service';

class OeNumberDto {
  @ApiProperty({ example: '5Q0 698 151' }) oe_number: string;
  @ApiPropertyOptional({ example: 'VW' }) brand?: string;
}
class PartLocationDto {
  @ApiPropertyOptional({ description: 'Id retka iz GET /parts/:id – potreban samo za promjenu naziva lokacije' }) id?: number;
  @ApiProperty({ example: 'A-01-03', description: 'Prazno = bez lokacije' }) location: string;
  @ApiProperty({ example: 3 }) quantity: number;
}
class PartDto {
  @ApiPropertyOptional({ example: '0 986 494 721' }) article_no?: string;
  @ApiProperty({ example: 'Kočione pločice, prednje' }) name: string;
  @ApiProperty() category_id: number;
  @ApiPropertyOptional({ nullable: true }) manufacturer_id?: number | null;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional() ean?: string;
  @ApiPropertyOptional() price?: number;
  @ApiPropertyOptional({ description: 'Promjena količine se bilježi u povijesti zalihe' }) quantity?: number;
  @ApiPropertyOptional() min_quantity?: number;
  @ApiPropertyOptional({ description: 'Za dio na jednoj lokaciji; za više lokacija koristiti locations' }) location?: string;
  @ApiPropertyOptional({ type: [PartLocationDto], description: 'Količine po lokaciji (cijeli popis). Ako se pošalje, quantity i location se zanemaruju, a ukupna količina je zbroj.' }) locations?: PartLocationDto[];
  @ApiPropertyOptional({ nullable: true, description: 'Naziv datoteke iz POST /api/images' }) image?: string | null;
  @ApiPropertyOptional({ default: true, description: 'Prikaz na javnoj web stranici. Ako se ne pošalje, kod izmjene ostaje kako je bilo, a novi dio je vidljiv.' }) show_on_web?: boolean;
  @ApiPropertyOptional({ description: '{ attributeId: vrijednost }', example: { '3': 151.4 } }) attributes?: Record<string, unknown>;
  @ApiPropertyOptional({ type: [Number], description: 'Id-jevi tipova vozila' }) vehicles?: number[];
  @ApiPropertyOptional({ type: [Number], description: 'Id-jevi modela (svi motori)' }) models?: number[];
  @ApiPropertyOptional({ type: [OeNumberDto] }) oe_numbers?: OeNumberDto[];
}
export class PartFilterDto {
  @ApiPropertyOptional({ description: 'Pretraga (više riječi, bez obzira na kvačice)' }) q?: string;
  @ApiPropertyOptional({ description: 'Uključuje podkategorije' }) categoryId?: number;
  @ApiPropertyOptional() manufacturerId?: number;
  @ApiPropertyOptional() vehicleTypeId?: number;
  @ApiPropertyOptional() vehicleModelId?: number;
  @ApiPropertyOptional() vehicleMakeId?: number;
  @ApiPropertyOptional({ description: 'Id lokacije iz GET /locations; uz inStock samo dijelovi kojih na toj lokaciji ima' }) locationId?: number;
  @ApiPropertyOptional() lowStock?: boolean;
  @ApiPropertyOptional({ description: 'Samo dijelovi na zalihi (količina > 0)' }) inStock?: boolean;
  @ApiPropertyOptional({ description: 'Najniža cijena (uključivo)' }) priceMin?: number;
  @ApiPropertyOptional({ description: 'Najviša cijena (uključivo)' }) priceMax?: number;
  @ApiPropertyOptional({ description: 'true = samo dijelovi prikazani na webu, false = samo skriveni, bez = svi' }) showOnWeb?: boolean;
  @ApiPropertyOptional() excludeId?: number;
  @ApiPropertyOptional({ description: '{ attributeId: [vrijednosti] }', example: { '9': ['Ventiliran'] } }) attrFilters?: Record<string, string[]>;
  @ApiPropertyOptional({ enum: ['name', 'article', 'manufacturer', 'price_asc', 'price_desc', 'qty_asc', 'newest'] }) sort?: string;
  @ApiPropertyOptional({ default: 50, maximum: 500 }) limit?: number;
  @ApiPropertyOptional({ default: 0 }) offset?: number;
}
class ShowOnWebDto {
  @ApiProperty({ example: false }) show_on_web: boolean;
}
class AdjustDto {
  @ApiProperty({ description: 'Pozitivno = ulaz, negativno = izlaz', example: 5 }) delta: number;
  @ApiPropertyOptional({ description: 'Obavezno samo ako je dio na više lokacija; kod ulaza može biti nova' }) location?: string;
  @ApiPropertyOptional() note?: string;
}
class CountDto {
  @ApiProperty({ description: 'Prebrojana količina (inventura)', example: 12 }) counted: number;
  @ApiPropertyOptional({ description: 'Lokacija koja je prebrojana; obavezno samo ako je dio na više lokacija' }) location?: string;
  @ApiPropertyOptional() note?: string;
}
class TransferDto {
  @ApiPropertyOptional({ example: 'A-01-03', description: 'Obavezno samo ako je dio na više lokacija' }) from?: string;
  @ApiProperty({ example: 'Dvorište' }) to: string;
  @ApiProperty({ example: 2 }) quantity: number;
  @ApiPropertyOptional() note?: string;
}
class RelationDto {
  @ApiProperty() relatedPartId: number;
  @ApiProperty({ enum: ['alternative', 'kit', 'accessory', 'replaced_by'] }) type: string;
  @ApiPropertyOptional() note?: string;
}

const FILTER_QUERY = ['q', 'categoryId', 'manufacturerId', 'vehicleTypeId', 'vehicleModelId', 'vehicleMakeId', 'locationId', 'lowStock', 'inStock', 'priceMin', 'priceMax', 'showOnWeb', 'excludeId', 'attrFilters', 'sort', 'limit', 'offset'];
const ApiPartFilterQuery = () => (target: any, key: string, desc: PropertyDescriptor) => {
  for (const name of FILTER_QUERY) {
    ApiQuery({ name, required: false, description: name === 'attrFilters' ? 'JSON, npr. {"9":["Ventiliran"]}' : undefined })(target, key, desc);
  }
};

@ApiTags('parts')
@ApiBearerAuth()
@Controller('parts')
export class PartsController {
  constructor(private readonly parts: PartsService, private readonly stock: StockService, private readonly paths: AppPaths) {}

  @Get()
  @ApiPartFilterQuery()
  search(@Query() q: Record<string, string>) {
    return this.parts.searchParts(toPartFilter(q));
  }

  /** Isto kao GET /parts, ali filter u tijelu (pogodno za attrFilters) */
  @Post('search')
  @MinRole('viewer')
  searchPost(@Body() f: PartFilterDto) {
    return this.parts.searchParts(toPartFilter(f || {}));
  }

  @Get('facets')
  @ApiPartFilterQuery()
  facets(@Query() q: Record<string, string>) {
    return this.parts.getFacets(toPartFilter(q));
  }

  @Post('facets')
  @MinRole('viewer')
  facetsPost(@Body() f: PartFilterDto) {
    return this.parts.getFacets(toPartFilter(f || {}));
  }

  @Get('stats')
  stats() {
    return this.parts.getStats();
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.parts.getPart(id);
  }

  /** Novi dio smije dodati i djelatnik; uređivanje i brisanje postojećeg samo admin */
  @Post()
  @MinRole('worker')
  async create(@Body() d: PartDto, @CurrentUser() u: AuthUser) {
    return { id: await this.parts.savePart({ ...d, id: undefined }, u.username) };
  }

  @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() d: PartDto, @CurrentUser() u: AuthUser) {
    return { id: await this.parts.savePart({ ...d, id }, u.username) };
  }

  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const { image } = await this.parts.deletePart(id, u.username);
    if (image) fs.rm(path.join(this.paths.imagesDir, path.basename(image)), { force: true }, () => undefined);
    return true;
  }

  /** Uključi/isključi prikaz dijela na javnoj web stranici */
  @Patch(':id/web')
  setShowOnWeb(@Param('id', ParseIntPipe) id: number, @Body() d: ShowOnWebDto) {
    return this.parts.setShowOnWeb(id, d?.show_on_web);
  }

  // ---------- zaliha ----------
  @Post(':id/stock/adjust')
  @MinRole('worker')
  adjust(@Param('id', ParseIntPipe) id: number, @Body() d: AdjustDto, @CurrentUser() u: AuthUser) {
    return this.stock.adjustStock(id, d?.delta, d?.note, u.username, d?.location);
  }

  @Post(':id/stock/count')
  @MinRole('worker')
  count(@Param('id', ParseIntPipe) id: number, @Body() d: CountDto, @CurrentUser() u: AuthUser) {
    return this.stock.countStock(id, d?.counted, d?.note, u.username, d?.location);
  }

  /** Premještaj na drugu lokaciju (ukupna količina ostaje ista) */
  @Post(':id/stock/transfer')
  @MinRole('worker')
  transfer(@Param('id', ParseIntPipe) id: number, @Body() d: TransferDto, @CurrentUser() u: AuthUser) {
    return this.stock.transferStock(id, d || {}, u.username);
  }

  // ---------- veze ----------
  @Post(':id/relations')
  async addRelation(@Param('id', ParseIntPipe) id: number, @Body() d: RelationDto) {
    return { id: await this.parts.addRelation(id, Number(d?.relatedPartId), d?.type, d?.note) };
  }
}

@ApiTags('parts')
@ApiBearerAuth()
@Controller('relations')
export class RelationsController {
  constructor(private readonly parts: PartsService) {}

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.parts.deleteRelation(id);
  }
}
