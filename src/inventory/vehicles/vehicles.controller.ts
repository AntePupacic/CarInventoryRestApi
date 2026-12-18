import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { VehiclesService } from './vehicles.service';

class ManufacturerDto {
  @ApiProperty({ example: 'Bosch' }) name: string;
  @ApiPropertyOptional({ example: 'Njemačka' }) country?: string;
}
class MakeDto {
  @ApiProperty({ example: 'Volkswagen' }) name: string;
}
class ModelDto {
  @ApiPropertyOptional({ description: 'Obavezno kod kreiranja' }) make_id?: number;
  @ApiProperty({ example: 'Golf VII (5G1)' }) name: string;
  @ApiPropertyOptional() year_from?: number;
  @ApiPropertyOptional() year_to?: number;
}
class TypeDto {
  @ApiPropertyOptional({ description: 'Obavezno kod kreiranja' }) model_id?: number;
  @ApiProperty({ example: '1.6 TDI' }) name: string;
  @ApiPropertyOptional({ example: 'CLHA' }) engine_code?: string;
  @ApiPropertyOptional({ example: 'Dizel' }) fuel?: string;
  @ApiPropertyOptional() power_kw?: number;
  @ApiPropertyOptional() ccm?: number;
  @ApiPropertyOptional() year_from?: number;
  @ApiPropertyOptional() year_to?: number;
}

@ApiTags('manufacturers')
@ApiBearerAuth()
@Controller('manufacturers')
export class ManufacturersController {
  constructor(private readonly svc: VehiclesService) {}

  @Get()
  list() {
    return this.svc.listManufacturers();
  }

  @Post()
  async create(@Body() d: ManufacturerDto) {
    return { id: await this.svc.saveManufacturer({ ...d, id: undefined }) };
  }

  @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() d: ManufacturerDto) {
    return { id: await this.svc.saveManufacturer({ ...d, id }) };
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteManufacturer(id);
  }
}

@ApiTags('vehicles')
@ApiBearerAuth()
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly svc: VehiclesService) {}

  // ---------- marke ----------
  @Get('makes')
  listMakes() {
    return this.svc.listMakes();
  }

  @Post('makes')
  async createMake(@Body() d: MakeDto) {
    return { id: await this.svc.saveMake({ ...d, id: undefined }) };
  }

  @Put('makes/:id')
  async updateMake(@Param('id', ParseIntPipe) id: number, @Body() d: MakeDto) {
    return { id: await this.svc.saveMake({ ...d, id }) };
  }

  @Delete('makes/:id')
  deleteMake(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteMake(id);
  }

  // ---------- modeli ----------
  @Get('makes/:makeId/models')
  listModels(@Param('makeId', ParseIntPipe) makeId: number) {
    return this.svc.listModels(makeId);
  }

  @Post('models')
  async createModel(@Body() d: ModelDto) {
    return { id: await this.svc.saveModel({ ...d, id: undefined }) };
  }

  @Put('models/:id')
  async updateModel(@Param('id', ParseIntPipe) id: number, @Body() d: ModelDto) {
    return { id: await this.svc.saveModel({ ...d, id }) };
  }

  @Delete('models/:id')
  deleteModel(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteModel(id);
  }

  // ---------- tipovi / motori ----------
  @Get('models/:modelId/types')
  listTypes(@Param('modelId', ParseIntPipe) modelId: number) {
    return this.svc.listTypes(modelId);
  }

  @Get('types/:id')
  getType(@Param('id', ParseIntPipe) id: number) {
    return this.svc.getVehicleType(id);
  }

  @Post('types')
  async createType(@Body() d: TypeDto) {
    return { id: await this.svc.saveType({ ...d, id: undefined }) };
  }

  @Put('types/:id')
  async updateType(@Param('id', ParseIntPipe) id: number, @Body() d: TypeDto) {
    return { id: await this.svc.saveType({ ...d, id }) };
  }

  @Delete('types/:id')
  deleteType(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteType(id);
  }
}
