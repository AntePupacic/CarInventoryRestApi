import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, MinRole } from '../../auth/decorators';
import { DonorVehiclesService } from './donor-vehicles.service';

class DonorVehicleDto {
  @ApiPropertyOptional({ example: 'vw golf 7 1.6 tdi', description: 'Vozilo tekstom (ili vehicleTypeId / vehicleModelId)' }) vehicle?: string;
  @ApiPropertyOptional() vehicleTypeId?: number;
  @ApiPropertyOptional() vehicleModelId?: number;
  @ApiPropertyOptional({ example: 'WVWZZZAUZFW123456' }) vin?: string;
  @ApiPropertyOptional({ example: 2015 }) year?: number;
  @ApiPropertyOptional({ example: 210000 }) mileage_km?: number;
  @ApiPropertyOptional({ example: 'Siva metalik' }) color?: string;
  @ApiPropertyOptional({ enum: ['Ručni', 'Automatski', 'DSG / dvostruko kvačilo', 'CVT'] }) transmission?: string;
  @ApiPropertyOptional({ enum: ['Vozno', 'Nevozno', 'Havarirano', 'Djelomično rastavljeno', 'Rastavljeno'] }) condition?: string;
  @ApiPropertyOptional({ description: 'Zadano iz tipa vozila' }) fuel?: string;
  @ApiPropertyOptional({ description: 'Zadano iz tipa vozila' }) engine_code?: string;
  @ApiPropertyOptional({ description: 'Zadano iz tipa vozila' }) power_kw?: number;
  @ApiPropertyOptional({ example: 1500 }) price?: number;
  @ApiPropertyOptional({ example: 'Dvorište B' }) location?: string;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional({ description: 'Naziv datoteke iz POST /api/images' }) image?: string;
  @ApiPropertyOptional({ description: 'Zadano: "Auto za dijelove – <vozilo> (<godina>)"' }) name?: string;
}

class HarvestedPartDto {
  @ApiPropertyOptional({ description: 'Postojeći dio koji se veže uz vozilo (tada ostala polja nisu potrebna)' }) partId?: number;
  @ApiPropertyOptional({ example: 'Alternator' }) name?: string;
  @ApiPropertyOptional() category_id?: number;
  @ApiPropertyOptional() article_no?: string;
  @ApiPropertyOptional() manufacturer_id?: number;
  @ApiPropertyOptional() price?: number;
  @ApiPropertyOptional({ default: 1 }) quantity?: number;
  @ApiPropertyOptional() location?: string;
  @ApiPropertyOptional({ description: 'Zadano: "Skinuto s vozila za dijelove: <naziv>"' }) description?: string;
  @ApiPropertyOptional() image?: string;
  @ApiPropertyOptional({ description: '{ attributeId: vrijednost } – "Stanje dijela" je zadano "Rabljeno"' }) attributes?: Record<string, unknown>;
  @ApiPropertyOptional({ type: [Number], description: 'Zadano: vozila donora' }) vehicles?: number[];
  @ApiPropertyOptional({ type: [Number], description: 'Zadano: modeli donora' }) models?: number[];
  @ApiPropertyOptional() note?: string;
}

@ApiTags('donor-vehicles')
@ApiBearerAuth()
@Controller('donor-vehicles')
export class DonorVehiclesController {
  constructor(private readonly svc: DonorVehiclesService) {}

  @Get()
  @ApiQuery({ name: 'q', required: false, description: 'Pretraga (naziv, VIN, lokacija, boja…)' })
  @ApiQuery({ name: 'inStock', required: false, description: 'true = samo vozila na zalihi' })
  list(@Query('q') q?: string, @Query('inStock') inStock?: string) {
    return this.svc.list({ q, inStock: inStock === 'true' || inStock === '1' });
  }

  /** Unos vozila za dijelove, npr. { "vehicle": "vw 7 1.6tdi", "vin": "...", "year": 2015, "mileage_km": 210000, "price": 1500 } */
  @Post()
  @MinRole('worker')
  create(@Body() d: DonorVehicleDto, @CurrentUser() u: AuthUser) {
    return this.svc.create({ ...(d || {}) }, u.username);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  /** Dio skinut s vozila (novi dio ili { partId } postojećeg) */
  @Post(':id/parts')
  @MinRole('worker')
  addPart(@Param('id', ParseIntPipe) id: number, @Body() d: HarvestedPartDto, @CurrentUser() u: AuthUser) {
    return this.svc.addPart(id, { ...(d || {}) } as any, u.username);
  }

  @Delete(':id/parts/:partId')
  removePart(@Param('id', ParseIntPipe) id: number, @Param('partId', ParseIntPipe) partId: number) {
    return this.svc.removePart(id, partId);
  }
}
