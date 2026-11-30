import {
  BadRequestException,
  Controller,
  Headers,
  Logger,
  Post,
  Req,
  UnauthorizedException,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { OutreachService } from './outreach.service';

/**
 * Cal.com webhooks — no JWT.
 * Signature: HMAC-SHA256 hex of raw body in `x-cal-signature-256` (when CALCOM_WEBHOOK_SECRET is set).
 * Path: POST /api/v1/outreach/webhooks/calcom
 * Writes CRM demo touchpoints / tasks via OutreachService.handleCalcomWebhook.
 */
@ApiExcludeController()
@Controller('outreach/webhooks')
export class OutreachCalcomWebhookController {
  private readonly logger = new Logger(OutreachCalcomWebhookController.name);

  constructor(private readonly outreach: OutreachService) {}

  @Post('calcom')
  async handleCalcom(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-cal-signature-256') signature: string | undefined,
  ) {
    const rawBody = req.rawBody;
    if (!rawBody || !Buffer.isBuffer(rawBody)) {
      throw new BadRequestException('Missing raw body for Cal.com webhook');
    }

    const secret = (process.env.CALCOM_WEBHOOK_SECRET || '').trim();
    if (secret) {
      if (!this.verifySignature(rawBody, signature, secret)) {
        throw new UnauthorizedException('Invalid Cal.com webhook signature');
      }
    } else {
      this.logger.warn(
        'CALCOM_WEBHOOK_SECRET is empty — accepting unsigned Cal.com webhooks (dev only)',
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid JSON body');
    }

    return this.outreach.handleCalcomWebhook(body);
  }

  private verifySignature(
    rawBody: Buffer,
    signatureHeader: string | undefined,
    secret: string,
  ): boolean {
    if (!signatureHeader || signatureHeader === 'no-secret-provided') return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const received = Buffer.from(signatureHeader.trim().toLowerCase(), 'utf8');
    const computed = Buffer.from(expected, 'utf8');
    if (received.length !== computed.length) return false;
    return timingSafeEqual(received, computed);
  }
}
