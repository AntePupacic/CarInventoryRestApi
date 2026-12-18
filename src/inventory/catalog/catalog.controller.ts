import { Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CatalogService } from './catalog.service';

/** Uvoz ugrađenih kataloga – samo DODAJE ono što nedostaje, ništa ne briše */
@ApiTags('catalog')
@ApiBearerAuth()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post('categories/import')
  @HttpCode(200)
  importCategories() {
    return this.catalog.importCategoryCatalog();
  }

  @Post('vehicles/import')
  @HttpCode(200)
  importVehicles() {
    return this.catalog.importVehicleCatalog();
  }

  @Post('parts/import')
  @HttpCode(200)
  importParts() {
    return this.catalog.importPartCatalog();
  }
}
