import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { VehiclePartsOptions, VehiclePartsService } from './vehicle-parts.service';

const bool = (v: unknown) => v === true || v === 'true' || v === '1';
const toOpts = (q: Record<string, string>): VehiclePartsOptions => ({
  q: q.partQ || undefined,
  categoryId: q.categoryId ? Number(q.categoryId) : undefined,
  inStock: bool(q.inStock),
  lowStock: bool(q.lowStock),
});

const OptsQuery = () => (target: any, key: string, desc: PropertyDescriptor) => {
  ApiQuery({ name: 'partQ', required: false, description: 'Pretraga unutar dijelova vozila, npr. "pločice"' })(target, key, desc);
  ApiQuery({ name: 'categoryId', required: false, description: 'Samo ta kategorija (i podkategorije)' })(target, key, desc);
  ApiQuery({ name: 'inStock', required: false, description: 'true = samo dijelovi na zalihi' })(target, key, desc);
  ApiQuery({ name: 'lowStock', required: false, description: 'true = samo niska zaliha' })(target, key, desc);
};

/** Dijelovi po vozilu – npr. "svi dijelovi za VW Golf 7 1.6 TDI", grupirani po kategorijama */
@ApiTags('vehicle-parts')
@ApiBearerAuth()
@Controller('vehicle-parts')
export class VehiclePartsController {
  constructor(private readonly svc: VehiclePartsService) {}

  /** Vozilo upisano tekstom -> najbolje pogođeno vozilo + svi dijelovi (ostala pogođena vozila u "alternatives") */
  @Get()
  @ApiQuery({ name: 'q', required: true, description: 'Vozilo, npr. "vw golf 7 1.6 tdi", "octavia 3 2.0 tdi", "golf 7 2015"' })
  @OptsQuery()
  byQuery(@Query() q: Record<string, string>) {
    return this.svc.partsByQuery(q.q, toOpts(q));
  }

  /** Samo pretraga vozila (za odabir u sučelju): tipovi/motori i cijeli modeli s brojem dijelova */
  @Get('vehicles')
  @ApiQuery({ name: 'q', required: true, description: 'npr. "golf 7", "vw 1.6 tdi", "clha"' })
  @ApiQuery({ name: 'limit', required: false, description: 'zadano 30, najviše 200' })
  vehicles(@Query('q') q: string, @Query('limit') limit?: string) {
    return this.svc.searchVehicles(q, Number(limit) || 30);
  }

  /** Svi dijelovi za odabrani tip vozila (motor) – uključujući dijelove koji pašu na cijeli model */
  @Get('types/:id')
  @OptsQuery()
  forType(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    return this.svc.partsForType(id, toOpts(q));
  }

  /** Svi dijelovi za model (svi motori) */
  @Get('models/:id')
  @OptsQuery()
  forModel(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    return this.svc.partsForModel(id, toOpts(q));
  }
}
