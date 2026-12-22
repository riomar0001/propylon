import {
  HttpException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { rbac } from './access.js';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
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
