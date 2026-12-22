import { BadRequestException } from '@nestjs/common';
import type { PartFilter } from '../inventory/parts/parts.service';
import { toBool } from '../database/sql';

const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
const bool = (v: unknown) => v === true || v === 'true' || v === '1' || v === 1;

/**
 * Filter dijelova iz query stringa (GET) ili tijela (POST).
 * attrFilters u query stringu: JSON, npr. attrFilters={"12":["Ventiliran"]}
 */
export function toPartFilter(src: Record<string, any> = {}): PartFilter {
  let attrFilters = src.attrFilters;
  if (typeof attrFilters === 'string' && attrFilters.trim()) {
    try {
      attrFilters = JSON.parse(attrFilters);
    } catch {
      throw new BadRequestException('attrFilters mora biti JSON objekt, npr. {"12":["Ventiliran"]}.');
    }
  }
  if (attrFilters && (typeof attrFilters !== 'object' || Array.isArray(attrFilters))) {
    throw new BadRequestException('attrFilters mora biti objekt { attributeId: [vrijednosti] }.');
  }
  return {
    q: src.q ? String(src.q) : undefined,
    categoryId: num(src.categoryId),
    manufacturerId: num(src.manufacturerId),
    vehicleTypeId: num(src.vehicleTypeId),
    vehicleModelId: num(src.vehicleModelId),
    vehicleMakeId: num(src.vehicleMakeId),
    locationId: num(src.locationId),
    lowStock: bool(src.lowStock),
    inStock: bool(src.inStock),
    priceMin: num(src.priceMin),
    priceMax: num(src.priceMax),
    showOnWeb: toBool(src.showOnWeb),
    excludeId: num(src.excludeId),
    attrFilters: attrFilters || {},
    sort: src.sort ? String(src.sort) : undefined,
    limit: num(src.limit),
    offset: num(src.offset),
  };
}
