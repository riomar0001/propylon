import { HttpException, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RbacDeniedError } from 'propylon';
import type { OperationName } from './access.ts';
import type { Store } from './store.ts';

export const STORE = Symbol('STORE');
export const Operation = Reflector.createDecorator<OperationName>();

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(STORE) private readonly store: Store,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const operation = this.reflector.get(Operation, context.getHandler());
    // Without this check, a route with a forgotten decorator would be open to everyone.
    if (!operation) throw new Error('This route has no @Operation');

    const request = context.switchToHttp().getRequest();
    request.userId = this.store.getUserId(request.headers.authorization);
    try {
      await this.store.rbac.assertAllowed(request.userId, operation);
      return true;
    } catch (error) {
      if (error instanceof RbacDeniedError) throw new HttpException(error.payload, error.httpStatus);
      throw error;
    }
  }
}
