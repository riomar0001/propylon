import { Controller, Delete, Get, Param } from '@nestjs/common';
import { Operation } from './access.guard.js';

@Controller('invoices')
export class AppController {
  @Get()
  @Operation('listInvoices')
  list() {
    return [{ id: '1', total: 120 }];
  }

  @Delete(':id')
  @Operation('deleteInvoice')
  remove(@Param('id') id: string) {
    return { deleted: id };
  }
}
