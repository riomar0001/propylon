import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { createApp } from '../../shared/app.ts';
import { portOf } from '../../shared/backends.ts';
import { AccessGuard, APP } from './access.guard.ts';
import { AppController } from './app.controller.ts';

@Module({
  controllers: [AppController],
  providers: [
    { provide: APP, useFactory: createApp },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
class AppModule {}

const server = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
await server.listen(portOf('nest'), '127.0.0.1');
