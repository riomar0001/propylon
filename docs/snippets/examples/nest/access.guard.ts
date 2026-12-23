import {
  HttpException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);

type OperationName = 'listInvoices' | 'deleteInvoice';
export const Operation = Reflector.createDecorator<OperationName>();

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const operation = this.reflector.get(
      Operation,
      context.getHandler(),
    );
    if (!operation) throw new Error('This route has no @Operation');

    const request = context.switchToHttp().getRequest();
    const userId = sessions.get(request.headers.session);
    const decision = await rbac.checkOperation(userId, operation);
    if (decision.allowed) return true;
    throw new HttpException(
      { code: decision.code },
      decision.httpStatus,
    );
  }
}
