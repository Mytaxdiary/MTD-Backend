import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Query,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
  ApiOkResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { AuthAudience } from '../../common/decorators/auth-audience.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { HealthService } from './health.service';
import { MailService } from '../mail/mail.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Readiness check',
    description: 'Returns API uptime and database connectivity status.',
  })
  @ApiOkResponse({
    description: 'API is running. status="degraded" means DB is unreachable.',
    schema: {
      example: {
        status: 'ok',
        message: 'API is running',
        uptime: 42,
        timestamp: '2026-04-22T10:00:00.000Z',
        checks: {
          database: { status: 'ok', message: 'Connected', responseTimeMs: 3 },
        },
      },
    },
  })
  check() {
    return this.healthService.check();
  }

  /**
   * Case B capacity probe: skips rate limits so autocannon can stress Nest + DB.
   * Requires LOAD_TEST_SECRET and header x-load-test-secret. Disabled when secret unset.
   */
  @SkipThrottle({ default: true, auth: true })
  @Get('load-test')
  @ApiOperation({
    summary: '[LOAD TEST] Skip-throttle health probe (secret header required)',
    description:
      'Same checks as /health but skips ThrottlerGuard. Send header x-load-test-secret matching LOAD_TEST_SECRET.',
  })
  @ApiHeader({
    name: 'x-load-test-secret',
    required: true,
    description: 'Must match LOAD_TEST_SECRET env',
  })
  async loadTest(@Headers('x-load-test-secret') secretHeader: string | undefined) {
    const expected = (this.configService.get<string>('app.loadTestSecret') || '').trim();
    if (!expected) {
      throw new ServiceUnavailableException('Load-test route disabled (LOAD_TEST_SECRET not set)');
    }
    if (!this.secretsMatch(secretHeader, expected)) {
      throw new UnauthorizedException('Invalid load-test secret');
    }
    const body = await this.healthService.check();
    return { ...body, loadTest: true };
  }

  private secretsMatch(provided: string | undefined, expected: string): boolean {
    if (!provided) return false;
    const a = createHash('sha256').update(provided).digest();
    const b = createHash('sha256').update(expected).digest();
    return timingSafeEqual(a, b);
  }

  /**
   * Debug mail check — platform admin only.
   * Disabled in production (use staging/local). Public callers get 401/403.
   * Use locally: GET /health/mail?to=you@example.com with admin Bearer token.
   */
  @Get('mail')
  @UseGuards(JwtAuthGuard)
  @AuthAudience('admin')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: '[DEBUG] Check mail config and optionally send a test email (admin, non-production)',
  })
  @ApiQuery({ name: 'to', required: false, description: 'Send a test email to this address' })
  async checkMail(@Query('to') to: string | undefined) {
    const nodeEnv = this.configService.get<string>('app.env');
    if (nodeEnv === 'production') {
      throw new ForbiddenException('Mail debug route is not available in production');
    }

    const mailHost = this.configService.get<string>('mail.host');
    const mailUser = this.configService.get<string>('mail.user');
    const mailFrom = this.configService.get<string>('mail.from');
    const frontendUrl = this.configService.get<string>('app.frontendUrl');

    const config = {
      nodeEnv,
      isProd: false,
      mailConfigured: !!mailHost,
      mailHost: mailHost ?? '(not set)',
      mailUser: mailUser ? `${mailUser.slice(0, 3)}***` : '(not set)',
      mailFrom: mailFrom ?? '(not set)',
      frontendUrl: frontendUrl ?? '(not set)',
    };

    let testEmailResult: string | null = null;

    if (to) {
      try {
        await this.mailService.sendWelcomeEmail(to, 'Debug Test');
        testEmailResult = `Test email sent to ${to}`;
      } catch (err: unknown) {
        testEmailResult = `Failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    return {
      config,
      testEmail: to ? testEmailResult : 'Pass ?to=email to send a test email',
    };
  }
}
