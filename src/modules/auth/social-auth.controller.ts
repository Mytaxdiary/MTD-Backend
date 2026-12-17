import {
  Controller,
  Get,
  Delete,
  Query,
  Req,
  Res,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AuthAudience } from '../../common/decorators/auth-audience.decorator';
import type { RequestUser } from './strategies/jwt.strategy';
import { SocialAuthService, type SocialCallbackResult } from './social-auth.service';
import {
  clearMfaChallengeCookie,
  MFA_COOKIE,
  setAuthCookies,
  setMfaChallengeCookie,
} from './auth-cookies.helper';

interface AuthRequest extends ExpressRequest {
  user: RequestUser;
}

@ApiTags('Auth')
@Controller('auth')
export class SocialAuthController {
  constructor(
    private readonly socialAuthService: SocialAuthService,
    private readonly configService: ConfigService,
  ) {}

  @Get('google/start')
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start Login with Google',
    description: 'Saves OAuth state/PKCE, then redirects the browser to Google. Firm login only.',
  })
  @ApiQuery({ name: 'returnPath', required: false, description: 'Safe relative path after login' })
  async googleStart(
    @Query('returnPath') returnPath: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    await this.startLogin('google', returnPath, res);
  }

  @Get('microsoft/start')
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start Login with Microsoft',
    description:
      'Saves OAuth state/PKCE, then redirects the browser to Microsoft. Firm login only.',
  })
  @ApiQuery({ name: 'returnPath', required: false, description: 'Safe relative path after login' })
  async microsoftStart(
    @Query('returnPath') returnPath: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    await this.startLogin('microsoft', returnPath, res);
  }

  @Get('google/link')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('firm')
  @ApiBearerAuth('access-token')
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Link Google to the logged-in firm user',
    description: 'Redirects to Google. On return, stores the link. Platform admins are blocked.',
  })
  @ApiQuery({ name: 'returnPath', required: false })
  async googleLink(
    @Request() req: AuthRequest,
    @Query('returnPath') returnPath: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    await this.startLink('google', req.user.userId, returnPath, res);
  }

  @Get('microsoft/link')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('firm')
  @ApiBearerAuth('access-token')
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Link Microsoft to the logged-in firm user',
    description: 'Redirects to Microsoft. On return, stores the link. Platform admins are blocked.',
  })
  @ApiQuery({ name: 'returnPath', required: false })
  async microsoftLink(
    @Request() req: AuthRequest,
    @Query('returnPath') returnPath: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    await this.startLink('microsoft', req.user.userId, returnPath, res);
  }

  @Get('social-accounts')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('firm')
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List linked social login providers for the current firm user' })
  listSocialAccounts(@Request() req: AuthRequest) {
    return this.socialAuthService.listLinkedProviders(req.user.userId);
  }

  @Delete('social-accounts/google')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('firm')
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Unlink Google from the current firm user',
    description: 'Blocked if Google is the only login method and the user has no password.',
  })
  unlinkGoogle(@Request() req: AuthRequest) {
    return this.socialAuthService.unlinkGoogle(req.user.userId);
  }

  @Delete('social-accounts/microsoft')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('firm')
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Unlink Microsoft from the current firm user',
    description: 'Blocked if Microsoft is the only login method and the user has no password.',
  })
  unlinkMicrosoft(@Request() req: AuthRequest) {
    return this.socialAuthService.unlinkMicrosoft(req.user.userId);
  }

  @Get('google/callback')
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Google OAuth callback',
    description: 'Exchanges code, then redirects to the frontend. Never puts tokens in the URL.',
  })
  async googleCallback(
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.socialAuthService.handleGoogleCallback(query);
    this.redirectAfterCallback(result, res);
  }

  @Get('microsoft/callback')
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Microsoft OAuth callback',
    description: 'Exchanges code, then redirects to the frontend. Never puts tokens in the URL.',
  })
  async microsoftCallback(
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.socialAuthService.handleMicrosoftCallback(query);
    this.redirectAfterCallback(result, res);
  }

  @Get('mfa/pending')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Read MFA challenge after social login',
    description: 'Returns mfaToken from httpOnly cookie (if present), then clears the cookie.',
  })
  @ApiOkResponse({ description: '{ requiresMfa, mfaToken? }' })
  pendingMfa(@Req() req: ExpressRequest, @Res({ passthrough: true }) res: Response) {
    const raw = req.cookies?.[MFA_COOKIE] as string | undefined;
    if (!raw) {
      return { requiresMfa: false };
    }
    clearMfaChallengeCookie(res);
    return { requiresMfa: true, mfaToken: raw };
  }

  private async startLogin(
    provider: 'google' | 'microsoft',
    returnPath: string | undefined,
    res: Response,
  ): Promise<void> {
    const configured =
      provider === 'google'
        ? this.socialAuthService.isGoogleConfigured()
        : this.socialAuthService.isMicrosoftConfigured();

    if (!configured) {
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl('/login', { social_error: 'not_configured' }),
      );
      return;
    }

    try {
      const url =
        provider === 'google'
          ? await this.socialAuthService.buildGoogleAuthorizeUrl({
              purpose: 'login',
              returnPath,
            })
          : await this.socialAuthService.buildMicrosoftAuthorizeUrl({
              purpose: 'login',
              returnPath,
            });
      res.redirect(302, url);
    } catch {
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl('/login', { social_error: 'failed' }),
      );
    }
  }

  private async startLink(
    provider: 'google' | 'microsoft',
    userId: string,
    returnPath: string | undefined,
    res: Response,
  ): Promise<void> {
    const settingsSecurity = '/settings?section=security';
    const configured =
      provider === 'google'
        ? this.socialAuthService.isGoogleConfigured()
        : this.socialAuthService.isMicrosoftConfigured();

    if (!configured) {
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl(settingsSecurity, {
          social_error: 'not_configured',
        }),
      );
      return;
    }

    try {
      const url =
        provider === 'google'
          ? await this.socialAuthService.buildGoogleAuthorizeUrl({
              purpose: 'link',
              userId,
              returnPath: returnPath || settingsSecurity,
            })
          : await this.socialAuthService.buildMicrosoftAuthorizeUrl({
              purpose: 'link',
              userId,
              returnPath: returnPath || settingsSecurity,
            });
      res.redirect(302, url);
    } catch {
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl(settingsSecurity, { social_error: 'failed' }),
      );
    }
  }

  private redirectAfterCallback(result: SocialCallbackResult, res: Response): void {
    if (result.kind === 'session') {
      setAuthCookies(res, this.configService, result.accessToken, result.refreshToken);
      clearMfaChallengeCookie(res);
      const params: Record<string, string> = { social: 'ok' };
      if (result.isNewOwnerSignup) params.social_signup = '1';
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl('/auth/social-callback', params),
      );
      return;
    }

    if (result.kind === 'mfa') {
      setMfaChallengeCookie(res, this.configService, result.mfaToken);
      const params: Record<string, string> = { social: 'mfa' };
      if (result.isNewOwnerSignup) params.social_signup = '1';
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl('/auth/social-callback', params),
      );
      return;
    }

    if (result.kind === 'linked') {
      res.redirect(
        302,
        this.socialAuthService.frontendRedirectUrl(result.returnPath, { social: 'linked' }),
      );
      return;
    }

    const path = result.returnPath.startsWith('/settings') ? result.returnPath : '/login';
    res.redirect(
      302,
      this.socialAuthService.frontendRedirectUrl(path, { social_error: result.code }),
    );
  }
}
