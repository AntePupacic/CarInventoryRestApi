import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { StockService } from './stock.service';

@ApiTags('stock')
@ApiBearerAuth()
@Controller('stock-movements')
export class StockController {
  constructor(private readonly stock: StockService) {}

  /** Povijest zaliha (najnovije prve) + zbrojevi ulaza/izlaza za cijeli filter */
  @Get()
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (uključivo)' })
  @ApiQuery({ name: 'type', required: false, enum: ['initial', 'in', 'out', 'adjust', 'count', 'transfer'] })
  @ApiQuery({ name: 'partId', required: false })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'limit', required: false, description: 'zadano 200, najviše 2000' })
  @ApiQuery({ name: 'offset', required: false })
  list(@Query() q: Record<string, any>) {
    return this.stock.listStockMovements(q);
  }
}
