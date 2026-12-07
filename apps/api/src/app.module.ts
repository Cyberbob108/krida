import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { loadConfig } from './config/env';
import { SecureLogger } from './common/logger';
import { DatabaseService } from './database/database.service';
import { RedisService } from './redis/redis.service';
import { AuditService } from './audit/audit.service';
import { AuthService } from './auth/auth.service';
import { JwtAuthGuard } from './auth/auth.guard';
import { AuthController } from './auth/auth.controller';
import { QuizzesService } from './quizzes/quizzes.service';
import { QuizzesController } from './quizzes/quizzes.controller';
import { EventsService } from './events/events.service';
import { EventsController } from './events/events.controller';
import { QuizEngineService } from './quiz-engine/quiz-engine.service';
import { QuizEngineGateway } from './quiz-engine/quiz-engine.gateway';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      useFactory: () => {
        const cfg = loadConfig();
        return [
          {
            ttl: cfg.throttleTtlMs,
            limit: cfg.throttleLimit,
          },
        ];
      },
    }),
    JwtModule.registerAsync({
      useFactory: () => {
        const cfg = loadConfig();
        return {
          secret: cfg.jwtSecret,
          signOptions: { expiresIn: cfg.jwtExpiresIn as any },
        };
      },
    }),
  ],
  controllers: [AuthController, QuizzesController, EventsController, HealthController],
  providers: [
    SecureLogger,
    DatabaseService,
    RedisService,
    AuditService,
    AuthService,
    JwtAuthGuard,
    QuizzesService,
    EventsService,
    QuizEngineService,
    QuizEngineGateway,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
  exports: [DatabaseService, RedisService, AuthService, QuizzesService, EventsService, QuizEngineService],
})
export class AppModule {}
