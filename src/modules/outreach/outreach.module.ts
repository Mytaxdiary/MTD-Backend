import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OUTREACH_ENTITIES } from './entities';
import { OutreachController } from './outreach.controller';
import { OutreachCalcomWebhookController } from './outreach-calcom-webhook.controller';
import { OutreachService } from './outreach.service';

/**
 * Prospect outreach CRM — schema + admin APIs.
 * Auth: existing platform admin JWT (@AuthAudience('admin')).
 * Cal.com webhooks: public controller (signature via CALCOM_WEBHOOK_SECRET).
 */
@Module({
  imports: [TypeOrmModule.forFeature(OUTREACH_ENTITIES)],
  controllers: [OutreachController, OutreachCalcomWebhookController],
  providers: [OutreachService],
  exports: [TypeOrmModule, OutreachService],
})
export class OutreachModule {}
