import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { API_PORT } from '../demo.ts';
import { AccessController } from './access.controller.ts';
import { AccessGuard, STORE } from './access.guard.ts';
import { FEATURES } from './access.ts';
import { featureController } from './feature.controller.ts';
import { createStore } from './store.ts';

@Module({
  controllers: [AccessController, ...FEATURES.map(featureController)],
  providers: [
    { provide: STORE, useFactory: createStore },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
class AppModule {}

const server = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
await server.listen(API_PORT, '127.0.0.1');
