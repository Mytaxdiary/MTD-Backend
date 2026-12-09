import type { Response } from 'express';
import type { ConfigService } from '@nestjs/config';
import { parseDurationToMs } from '../../common/helpers/duration.helper';

export const ACCESS_COOKIE = 'mtd_at';
export const REFRESH_COOKIE = 'mtd_rt';
/** Short-lived MFA challenge JWT after social login (httpOnly — not in query string). */
export const MFA_COOKIE = 'mtd_mfa';

function baseCookieOptions(configService: ConfigService) {
  const isProd = configService.get<string>('app.env') === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? ('none' as const) : ('lax' as const),
    path: '/',
  };
}

export function setAuthCookies(
  res: Response,
  configService: ConfigService,
  accessToken: string,
  refreshToken: string,
): void {
  const cookieOptions = baseCookieOptions(configService);
  const accessMaxAge = parseDurationToMs(
    configService.get<string>('auth.jwtExpiresIn') ?? '15m',
    900_000,
  );
  const refreshMaxAge = parseDurationToMs(
    configService.get<string>('auth.refreshTokenExpiresIn') ?? '7d',
    604_800_000,
  );

  res.cookie(ACCESS_COOKIE, accessToken, { ...cookieOptions, maxAge: accessMaxAge });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions, maxAge: refreshMaxAge });
}

export function clearAuthCookies(res: Response): void {
  const opts = { httpOnly: true, path: '/' };
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, opts);
}

export function setMfaChallengeCookie(
  res: Response,
  configService: ConfigService,
  mfaToken: string,
): void {
  res.cookie(MFA_COOKIE, mfaToken, {
    ...baseCookieOptions(configService),
    maxAge: 5 * 60_000,
  });
}

export function clearMfaChallengeCookie(res: Response): void {
  res.clearCookie(MFA_COOKIE, { httpOnly: true, path: '/' });
}
