import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CategoriesService } from './categories.service';

class CategoryDto {
  @ApiProperty({ example: 'Kočione pločice' }) name: string;
  @ApiPropertyOptional({ nullable: true, description: 'Nadređena kategorija (null = glavna)' }) parent_id?: number | null;
  @ApiPropertyOptional({ description: 'Ako se izostavi kod kreiranja, dodaje se na kraj' }) sort_order?: number;
}
class CategoryAttributesDto {
  @ApiProperty({ type: [Number] }) attributeIds: number[];
}
class AttributeDto {
  @ApiProperty({ example: 'Promjer' }) name: string;
  @ApiPropertyOptional({ example: 'mm' }) unit?: string;
  @ApiProperty({ enum: ['text', 'number', 'select', 'bool'] }) data_type: string;
  @ApiPropertyOptional({ type: [String], description: 'Moguće vrijednosti za data_type=select' }) options?: string[];
}

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly svc: CategoriesService) {}

  @Get()
  list() {
    return this.svc.listCategories();
  }

  @Post()
  async create(@Body() d: CategoryDto) {
    return { id: await this.svc.saveCategory({ ...d, id: undefined }) };
  }

  @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() d: CategoryDto) {
    return { id: await this.svc.saveCategory({ ...d, id }) };
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteCategory(id);
  }

  @Get(':id/path')
  path(@Param('id', ParseIntPipe) id: number) {
    return this.svc.categoryPath(id);
  }

  /** Vlastite + naslijeđene karakteristike */
  @Get(':id/effective-attributes')
  effective(@Param('id', ParseIntPipe) id: number) {
    return this.svc.effectiveAttributes(id);
  }

  /** Id-jevi karakteristika dodijeljenih izravno kategoriji */
  @Get(':id/attributes')
  attributeIds(@Param('id', ParseIntPipe) id: number) {
    return this.svc.categoryAttributeIds(id);
  }

  @Put(':id/attributes')
  setAttributes(@Param('id', ParseIntPipe) id: number, @Body() d: CategoryAttributesDto) {
    return this.svc.setCategoryAttributes(id, d?.attributeIds || []);
  }
}

@ApiTags('attributes')
@ApiBearerAuth()
@Controller('attributes')
export class AttributesController {
  constructor(private readonly svc: CategoriesService) {}

  @Get()
  list() {
    return this.svc.listAttributes();
  }

  @Post()
  async create(@Body() d: AttributeDto) {
    return { id: await this.svc.saveAttribute({ ...d, id: undefined }) };
  }

  @Put(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() d: AttributeDto) {
    return { id: await this.svc.saveAttribute({ ...d, id }) };
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteAttribute(id);
  }
}
