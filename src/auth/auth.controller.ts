import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService, ClientInfo } from './auth.service';
import { AuthUser, CurrentUser, MinRole, Public, ROLES } from './decorators';

class LoginDto {
  @ApiProperty({ example: 'bogdan' }) username: string;
  @ApiProperty({ example: 'bogdan123' }) password: string;
}
class RefreshDto {
  @ApiProperty() refreshToken: string;
}
class LogoutDto {
  @ApiPropertyOptional({ description: 'Refresh token sesije koja se odjavljuje' }) refreshToken?: string;
  @ApiPropertyOptional({ description: 'Odjavi sve sesije korisnika' }) all?: boolean;
}
class ChangePasswordDto {
  @ApiProperty() currentPassword: string;
  @ApiProperty({ minLength: 6 }) newPassword: string;
}
class CreateUserDto {
  @ApiProperty() username: string;
  @ApiProperty({ minLength: 6 }) password: string;
  @ApiPropertyOptional({ enum: ROLES, default: 'worker' }) role?: string;
}
class SetRoleDto {
  @ApiProperty({ enum: ROLES }) role: string;
}
class SetActiveDto {
  @ApiProperty() active: boolean;
}

const client = (req: Request): ClientInfo => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() d: LoginDto, @Req() req: Request) {
    return this.auth.login(d?.username, d?.password, client(req));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() d: RefreshDto, @Req() req: Request) {
    return this.auth.refresh(d?.refreshToken, client(req));
  }

  @ApiBearerAuth()
  @MinRole('viewer')
  @Post('logout')
  @HttpCode(200)
  logout(@CurrentUser() u: AuthUser, @Body() d: LogoutDto) {
    return this.auth.logout(u.id, d?.refreshToken, !!d?.all);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.auth.me(u.id);
  }

  @ApiBearerAuth()
  @MinRole('viewer')
  @Post('change-password')
  @HttpCode(200)
  changePassword(@CurrentUser() u: AuthUser, @Body() d: ChangePasswordDto, @Req() req: Request) {
    return this.auth.changePassword(u.id, d?.currentPassword, d?.newPassword, client(req));
  }
}

/** Upravljanje korisnicima i ulogama smije samo administrator (i za čitanje). */
@ApiTags('users')
@ApiBearerAuth()
@MinRole('admin')
@Controller('users')
export class UsersController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  list() {
    return this.auth.listUsers();
  }

  @Post()
  create(@Body() d: CreateUserDto) {
    return this.auth.createUser(d?.username, d?.password, d?.role ?? 'worker');
  }

  @Patch(':id/role')
  setRole(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() d: SetRoleDto) {
    return this.auth.setUserRole(u.id, id, d?.role);
  }

  @Patch(':id/active')
  setActive(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() d: SetActiveDto) {
    return this.auth.setUserActive(u.id, id, !!d?.active);
  }
}
