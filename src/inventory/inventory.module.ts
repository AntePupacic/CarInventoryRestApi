import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { AppPaths } from '../common/app-paths';
import { CatalogController } from './catalog/catalog.controller';
import { CatalogService } from './catalog/catalog.service';
import { AttributesController, CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { DonorVehiclesController } from './donor-vehicles/donor-vehicles.controller';
import { DonorVehiclesService } from './donor-vehicles/donor-vehicles.service';
import { ExportController } from './export/export.controller';
import { LocationsController } from './locations/locations.controller';
import { PartsController, RelationsController } from './parts/parts.controller';
import { PartsService } from './parts/parts.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { VehiclePartsController } from './vehicle-parts/vehicle-parts.controller';
import { VehiclePartsService } from './vehicle-parts/vehicle-parts.service';
import { ManufacturersController, VehiclesController } from './vehicles/vehicles.controller';
import { VehiclesService } from './vehicles/vehicles.service';

@Module({
  controllers: [
    CategoriesController, AttributesController, ManufacturersController, VehiclesController,
    PartsController, RelationsController, VehiclePartsController, DonorVehiclesController, StockController, ExportController, CatalogController, LocationsController,
  ],
  providers: [AppPaths, CategoriesService, VehiclesService, StockService, PartsService, VehiclePartsService, DonorVehiclesService, CatalogService],
  exports: [AppPaths, CatalogService],
})
export class InventoryModule implements OnApplicationBootstrap {
  constructor(private readonly catalog: CatalogService, private readonly stock: StockService, private readonly paths: AppPaths) {}

  /** Kreiranje tablica i punjenje baze pri pokretanju (kao db.init() u desktop aplikaciji) */
  async onApplicationBootstrap() {
    await this.catalog.initDatabase();
    await this.stock.backfillLocations();
    this.catalog.removeDemoImages(this.paths.imagesDir);
  }
}
