import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Res, type Type } from '@nestjs/common';
import type { Response } from 'express';
import { send } from './access.controller.ts';
import { Operation, STORE } from './access.guard.ts';
import type { FeatureKey } from './access.ts';
import type { Store } from './store.ts';

/** The five features have the same routes, so one factory builds a controller for each. */
export function featureController(feature: FeatureKey): Type {
  @Controller(`api/${feature}`)
  class FeatureController {
    constructor(@Inject(STORE) readonly store: Store) {}

    @Get()
    @Operation(`${feature}.view`)
    list(@Res() res: Response) {
      send(res, this.store.listItems(feature));
    }

    @Post()
    @Operation(`${feature}.create`)
    create(@Body() body: unknown, @Res() res: Response) {
      send(res, this.store.createItem(feature, body));
    }

    @Put(':id')
    @Operation(`${feature}.edit`)
    update(@Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
      send(res, this.store.updateItem(feature, id, body));
    }

    @Delete(':id')
    @Operation(`${feature}.delete`)
    remove(@Param('id') id: string, @Res() res: Response) {
      send(res, this.store.deleteItem(feature, id));
    }
  }
  return FeatureController;
}
