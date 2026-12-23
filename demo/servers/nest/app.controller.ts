import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { App, Reply } from '../../shared/app.ts';
import { APP, Operation } from './access.guard.ts';

type SignedIn = Request & { userId: string };

const send = (res: Response, { status, body }: Reply) => res.status(status).json(body);

@Controller()
export class AppController {
  constructor(@Inject(APP) private readonly app: App) {}

  @Get('me')
  @Operation('profile')
  async profile(@Req() req: SignedIn, @Res() res: Response) {
    send(res, await this.app.profile(req.userId));
  }

  @Get('feature')
  @Operation('manageFeature')
  async getFeature(@Req() req: SignedIn, @Res() res: Response) {
    send(res, await this.app.getFeature(req.userId));
  }

  @Put('feature')
  @Operation('manageFeature')
  async setFeature(@Req() req: SignedIn, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.app.setFeature(req.userId, body));
  }

  @Get('invoices')
  @Operation('listInvoices')
  list(@Res() res: Response) {
    send(res, this.app.listInvoices());
  }

  @Post('invoices')
  @Operation('createInvoice')
  create(@Res() res: Response) {
    send(res, this.app.createInvoice());
  }

  @Patch('invoices/:id')
  @Operation('payInvoice')
  pay(@Param('id') id: string, @Res() res: Response) {
    send(res, this.app.payInvoice(id));
  }

  @Delete('invoices/:id')
  @Operation('deleteInvoice')
  remove(@Param('id') id: string, @Res() res: Response) {
    send(res, this.app.deleteInvoice(id));
  }
}
