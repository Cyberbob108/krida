import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsIn, IsString, MinLength, MaxLength } from 'class-validator';
import { Response } from 'express';
import { AuthService, AdminRole } from './auth.service';
import { ADMIN_COOKIE_NAME, AuthenticatedRequest, JwtAuthGuard, Roles } from './auth.guard';
import { loadConfig } from '../config/env';

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string;
}

class CreateAdminDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  displayName!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @IsIn(['SUPER_ADMIN', 'HOST'])
  role!: AdminRole;
}

@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, user } = await this.authService.login(dto.email, dto.password);
    const config = loadConfig();
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const secure = config.cookieSecure === 'auto' ? isHttps : config.cookieSecure;

    res.cookie(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    });

    return { user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    return { user: req.user };
  }

  @Post('admins')
  @UseGuards(JwtAuthGuard)
  @Roles('SUPER_ADMIN')
  async createAdmin(@Req() req: AuthenticatedRequest, @Body() dto: CreateAdminDto) {
    return this.authService.createAdmin(req.user!, dto);
  }
}
