import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { Response } from 'express';
import { AuthenticatedRequest, JwtAuthGuard, Roles } from '../auth/auth.guard';
import { EventsService } from './events.service';

class CreateEventDto {
  @IsUUID()
  quizId!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;
}

class JoinEventDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Event PIN must be a 6-digit code.' })
  pin!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  displayName!: string;
}

@Controller('api')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post('events')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  createEvent(@Req() req: AuthenticatedRequest, @Body() dto: CreateEventDto) {
    return this.eventsService.createEvent(req.user!, dto);
  }

  @Get('events')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  listEvents(@Req() req: AuthenticatedRequest) {
    return this.eventsService.listEvents(req.user!);
  }

  @Get('events/:id')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  getEvent(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventsService.getEventForHost(req.user!, id);
  }

  @Post('events/:id/projector-token')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  rotateProjectorToken(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventsService.rotateProjectorToken(req.user!, id);
  }

  @Get('events/:id/results')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  getResults(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventsService.getEventResults(req.user!, id);
  }

  @Get('events/:id/export')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN', 'HOST')
  async exportResults(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('format') format: string = 'csv',
    @Res() res: Response,
  ) {
    if (format === 'json') {
      const data = await this.eventsService.getEventResults(req.user!, id);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="mitraa-quiz-${id}.json"`);
      res.send(JSON.stringify(data, null, 2));
      return;
    }

    const csv = await this.eventsService.exportResultsCsv(req.user!, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="mitraa-quiz-${id}.csv"`);
    res.send(csv);
  }

  @Post('public/join')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: () => Number(process.env.JOIN_THROTTLE_LIMIT || 400), ttl: 60_000 } })
  joinEvent(@Body() dto: JoinEventDto) {
    return this.eventsService.joinByPin(dto);
  }

  @Get('public/projector/:id')
  getProjectorSnapshot(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token: string,
  ) {
    return this.eventsService.getProjectorSnapshot(id, token);
  }
}
