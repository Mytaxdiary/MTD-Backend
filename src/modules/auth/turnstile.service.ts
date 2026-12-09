import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

type SiteverifyResponse = {
  success?: boolean;
  'error-codes'?: string[];
};

@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);

  constructor(private readonly configService: ConfigService) {}

  isEnabled(): boolean {
    return Boolean(this.configService.get<string>('turnstile.secretKey'));
  }

  /**
   * When Turnstile is configured, require a valid captchaToken.
   * When secret is empty, no-op (keeps tests / temporary local disable working).
   */
  async assertValid(captchaToken: string | undefined | null, remoteIp?: string): Promise<void> {
    if (!this.isEnabled()) return;

    const token = (captchaToken || '').trim();
    if (!token) {
      throw new BadRequestException('Please complete the CAPTCHA and try again.');
    }

    const secret = this.configService.get<string>('turnstile.secretKey')!;
    const verifyUrl =
      this.configService.get<string>('turnstile.verifyUrl') ||
      'https://challenges.cloudflare.com/turnstile/v0/siteverify';

    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', token);
    if (remoteIp) body.set('remoteip', remoteIp);

    let data: SiteverifyResponse;
    try {
      const res = await fetch(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      data = (await res.json()) as SiteverifyResponse;
    } catch (err) {
      this.logger.error(`Turnstile siteverify request failed: ${String(err)}`);
      throw new BadRequestException('CAPTCHA verification failed. Please try again.');
    }

    if (!data.success) {
      this.logger.warn(`Turnstile rejected token: ${(data['error-codes'] || []).join(', ')}`);
      throw new BadRequestException('CAPTCHA check failed. Please try again.');
    }
  }
}
