import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Putanje na disku (mapa slika dijelova) */
@Injectable()
export class AppPaths {
  readonly imagesDir: string;

  constructor(config: ConfigService) {
    this.imagesDir = path.resolve(config.get('IMAGES_DIR', './data/images'));
    fs.mkdirSync(this.imagesDir, { recursive: true });
  }
}
