import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Operation, STORE } from './access.guard.ts';
import type { Reply, Store } from './store.ts';

/** The guard sets `userId` before the handler runs. */
type SignedIn = Request & { userId: string };

export const send = (res: Response, { status, body }: Reply) => res.status(status).json(body);

@Controller('api')
export class AccessController {
  constructor(@Inject(STORE) private readonly store: Store) {}

  @Get('accounts')
  @Operation('sign-in')
  listAccounts(@Res() res: Response) {
    send(res, this.store.listAccounts());
  }

  @Post('sign-in')
  @Operation('sign-in')
  async signIn(@Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.signIn(body));
  }

  @Get('me')
  @Operation('manage-access')
  async getProfile(@Req() req: SignedIn, @Res() res: Response) {
    send(res, await this.store.getProfile(req.userId));
  }

  @Get('users')
  @Operation('users.view')
  async listUsers(@Res() res: Response) {
    send(res, await this.store.listUsers());
  }

  @Post('users')
  @Operation('manage-access')
  async createUser(@Req() req: SignedIn, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.createUser(req.userId, body));
  }

  @Put('users/:id/status')
  @Operation('manage-access')
  async setUserStatus(@Req() req: SignedIn, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.setUserStatus(req.userId, id, body));
  }

  @Post('users/:id/roles')
  @Operation('manage-access')
  async assignRole(@Req() req: SignedIn, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.assignRole(req.userId, id, body));
  }

  @Delete('users/:id/roles/:roleId')
  @Operation('manage-access')
  async revokeRole(
    @Req() req: SignedIn,
    @Param('id') id: string,
    @Param('roleId') roleId: string,
    @Res() res: Response,
  ) {
    send(res, await this.store.revokeRole(req.userId, id, roleId));
  }

  @Get('roles')
  @Operation('manage-access')
  async listRoles(@Req() req: SignedIn, @Res() res: Response) {
    send(res, await this.store.listRoles(req.userId));
  }

  @Post('roles')
  @Operation('manage-access')
  async createRole(@Req() req: SignedIn, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.createRole(req.userId, body));
  }

  @Put('roles/:id')
  @Operation('manage-access')
  async updateRole(@Req() req: SignedIn, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.updateRole(req.userId, id, body));
  }

  @Delete('roles/:id')
  @Operation('manage-access')
  async deleteRole(@Req() req: SignedIn, @Param('id') id: string, @Res() res: Response) {
    send(res, await this.store.deleteRole(req.userId, id));
  }

  @Get('features')
  @Operation('manage-access')
  async listFeatures(@Req() req: SignedIn, @Res() res: Response) {
    send(res, await this.store.listFeatures(req.userId));
  }

  @Put('features/:id')
  @Operation('manage-access')
  async setFeatureStatus(@Req() req: SignedIn, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    send(res, await this.store.setFeatureStatus(req.userId, id, body));
  }

  @Get('audit-logs')
  @Operation('manage-access')
  async listAuditLogs(@Req() req: SignedIn, @Query('before') before: unknown, @Res() res: Response) {
    send(res, await this.store.listAuditLogs(req.userId, before));
  }
}
