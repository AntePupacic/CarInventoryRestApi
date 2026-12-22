import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { StockService } from '../stock/stock.service';

class LocationDto {
  @ApiProperty({ example: 'A-01-03' }) name: string;
  @ApiPropertyOptional({ example: 'Hala, prvi red' }) note?: string;
}

/** Šifrarnik lokacija: čita ga svatko prijavljen (za odabir), uređuje samo admin */
@ApiTags('locations')
@ApiBearerAuth()
@Controller('locations')
export class LocationsController {
  constructor(private readonly stock: StockService) {}

  @Get()
  list() {
    return this.stock.listLocations();
  }

  @Post()
  async create(@Body() d: LocationDto) {
    return { id: await this.stock.saveLocation({ ...d, id: undefined }) };
  }

  /** Preimenovanje vrijedi odmah za sve dijelove na toj lokaciji */
  @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() d: LocationDto) {
    return { id: await this.stock.saveLocation({ ...d, id }) };
  }

  /** Samo prazna lokacija; ako na njoj ima zalihe -> 409 */
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.stock.deleteLocation(id);
  }
}
