import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller('api/health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async check() {
    await this.db.query('SELECT 1');
    return {
      status: 'ok',
      service: 'mymitraa-live-quiz-api',
      timestamp: new Date().toISOString(),
    };
  }
}
