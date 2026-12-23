import { HttpException, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { userIdOf, type OperationName } from '../../shared/access.ts';
import type { App } from '../../shared/app.ts';

export const APP = Symbol('APP');
export const Operation = Reflector.createDecorator<OperationName>();

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP) private readonly app: App,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const operation = this.reflector.get(Operation, context.getHandler());
    if (!operation) throw new Error('This route has no @Operation');

    const request = context.switchToHttp().getRequest();
    const userId = userIdOf(request.headers.session);
    const decision = await this.app.rbac.checkOperation(userId, operation);
    if (!decision.allowed) {
      throw new HttpException({ code: decision.code, missing: decision.missing }, decision.httpStatus);
    }
    request.userId = userId;
    return true;
  }
}
