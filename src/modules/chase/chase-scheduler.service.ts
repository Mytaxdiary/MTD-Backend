import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/entities/tenant.entity';
import { ChaseService } from './chase.service';
import { ChaseLogsService } from '../chase-logs/chase-logs.service';
import { ChaseTemplatesService } from '../chase-templates/chase-templates.service';
import { EmailConnectionsService } from '../email-connections/email-connections.service';
import { chaseGreetingName, renderTemplate } from './chase-template-vars.util';
import { normalizeChaseMode } from '../clients/chase-mode.util';

const DEFAULT_CHASE_FREQUENCY_DAYS = 7;
const MIN_CHASE_FREQUENCY_DAYS = 1;
const MAX_CHASE_FREQUENCY_DAYS = 30;

/**
 * How many days after the obligation period ends we start auto-chasing.
 * Day 1 = the day after the period closes (e.g. 6 Jul for Q1 ending 5 Jul).
 * We also keep chasing until the deadline passes (daysOverdue > 0).
 */
const PERIOD_END_TRIGGER_DAYS = 1;

function isFirmAutoChaseOn(tenant: Tenant): boolean {
  return tenant.autoChaseEnabled === true || Number(tenant.autoChaseEnabled) === 1;
}

function firmChaseFrequencyDays(tenant: Tenant): number {
  const days = Number(tenant.chaseFrequencyDays);
  if (
    Number.isInteger(days) &&
    days >= MIN_CHASE_FREQUENCY_DAYS &&
    days <= MAX_CHASE_FREQUENCY_DAYS
  ) {
    return days;
  }
  return DEFAULT_CHASE_FREQUENCY_DAYS;
}

@Injectable()
export class ChaseSchedulerService {
  private readonly logger = new Logger(ChaseSchedulerService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly chaseService: ChaseService,
    private readonly chaseLogsService: ChaseLogsService,
    private readonly chaseTemplatesService: ChaseTemplatesService,
    private readonly emailConnectionsService: EmailConnectionsService,
    private readonly configService: ConfigService,
  ) {
    if (!this.isChaseCronEnabled()) {
      this.logger.log('Auto-chase cron is disabled (set CHASE_CRON_ENABLED=true to run)');
    }
  }

  private isChaseCronEnabled(): boolean {
    return this.configService.get<string>('CHASE_CRON_ENABLED') === 'true';
  }

  /**
   * Runs every day at 08:00 UTC.
   * For every tenant, identifies clients that need chasing and auto-sends the appropriate template.
   *
   * Auto-trigger rules:
   *   Overdue  (daysOverdue >= 1): send on day 1, then again after the firm frequency
   *   Period ended (daysSincePeriodEnd >= 1): send once, then again after the firm frequency
   *
   * Skips a firm when auto chase is off.
   * Skips a client unless that client is set to auto.
   * Skips a period that was chased within the firm frequency in days.
   */
  @Cron(CronExpression.EVERY_DAY_AT_8AM)
  async runDailyChase(): Promise<void> {
    if (!this.isChaseCronEnabled()) {
      this.logger.log('Auto-chase scheduler skipped (CHASE_CRON_ENABLED is not true)');
      return;
    }

    this.logger.log('Auto-chase scheduler started');

    const tenants = await this.tenantRepo.find();
    if (tenants.length === 0) {
      this.logger.log('No tenants found — skipping auto-chase');
      return;
    }

    let totalSent = 0;
    let totalSkipped = 0;

    for (const tenant of tenants) {
      try {
        const { sent, skipped } = await this.processTenant(tenant);
        totalSent += sent;
        totalSkipped += skipped;
      } catch (err) {
        this.logger.error(`Auto-chase failed for tenant ${tenant.id}`, err);
      }
    }

    this.logger.log(
      `Auto-chase complete — sent: ${totalSent}, skipped (manual/cooldown/no-trigger): ${totalSkipped}`,
    );
  }

  // ─── Per-tenant logic ──────────────────────────────────────────────────────

  private async processTenant(tenant: Tenant): Promise<{ sent: number; skipped: number }> {
    if (!isFirmAutoChaseOn(tenant)) {
      this.logger.log(`Auto-chase skipped for tenant ${tenant.id} (firm auto chase is off)`);
      return { sent: 0, skipped: 0 };
    }

    if (!(await this.emailConnectionsService.isFirmMailboxConnected(tenant.id))) {
      this.logger.log(`Auto-chase skipped for tenant ${tenant.id} (firm mailbox is not connected)`);
      return { sent: 0, skipped: 0 };
    }

    const clients = await this.chaseService.listAllNeedsChasing(tenant.id);
    if (clients.length === 0) return { sent: 0, skipped: 0 };

    const templates = await this.chaseTemplatesService.list(tenant.id);
    const now = new Date();
    const frequencyDays = firmChaseFrequencyDays(tenant);

    const firmName = tenant.firmName ?? 'Your accountancy firm';
    const agentName = tenant.contactName ?? 'Your accountant';

    let sent = 0;
    let skipped = 0;

    for (const client of clients) {
      if (normalizeChaseMode(client.chaseMode) !== 'auto') {
        skipped++;
        continue;
      }

      // ── Decide whether this open period needs a chase today ─────────────────

      const isOverdue = client.daysOverdue >= 1;
      // Trigger as soon as the obligation period ends (day 1 after period close)
      const isPeriodEnded = client.daysSincePeriodEnd >= PERIOD_END_TRIGGER_DAYS;

      if (!isOverdue && !isPeriodEnded) {
        skipped++;
        continue;
      }

      // ── Frequency check — skip if this period was chased within the firm wait ─
      if (client.lastChase) {
        const lastChaseDate = new Date(client.lastChase);
        const daysSince = Math.floor((now.getTime() - lastChaseDate.getTime()) / 86_400_000);
        if (daysSince < frequencyDays) {
          skipped++;
          continue;
        }
      }

      // ── Pick template ────────────────────────────────────────────────────────
      const template = this.pickTemplate(templates, client.workflowType, isOverdue);

      if (!template) {
        this.logger.warn(
          `No suitable template found for client ${client.id} (workflowType=${client.workflowType}, overdue=${isOverdue})`,
        );
        skipped++;
        continue;
      }

      // ── Render template variables from the row’s obligation ─────────────────
      const vars = {
        name: client.greetingName ?? chaseGreetingName(client.name, client.preferredName),
        business: client.business,
        business_name: client.businessName ?? client.business,
        quarter: client.quarter,
        deadline: client.deadline,
        agent_name: agentName,
        firm_name: firmName,
      };

      const subject = renderTemplate(template.subject, vars);
      const body = renderTemplate(template.body, vars);

      // ── Create chase log + send email ────────────────────────────────────────
      try {
        await this.chaseLogsService.create(tenant.id, {
          clientId: client.id,
          businessId: client.businessId ?? undefined,
          businessName: client.businessName ?? undefined,
          periodStartDate: client.periodStartDate ?? undefined,
          periodEndDate: client.periodEndDate ?? undefined,
          dueDate: client.dueDate ?? undefined,
          quarterLabel: client.quarter,
          templateId: template.id,
          channel: 'email',
          subject,
          body,
        });
        sent++;
        this.logger.debug(
          `Auto-chase sent to client ${client.id} business ${client.businessId ?? 'n/a'} period ${client.periodStartDate ?? 'n/a'} (tenant ${tenant.id}): "${subject}"`,
        );
      } catch (err) {
        this.logger.error(
          `Auto-chase send failed for client ${client.id} (tenant ${tenant.id})`,
          err,
        );
        skipped++;
      }
    }

    return { sent, skipped };
  }

  /**
   * Picks the best default template based on workflow type and urgency.
   *
   * Priority:
   *   bookkeeping + overdue  → "Bookkeeping overdue"
   *   bookkeeping + upcoming → "Bookkeeping reminder"
   *   data-request + overdue → "Data request (urgent)"
   *   data-request + upcoming→ "Data request (gentle)"
   *   general / unknown      → first available default template
   */
  private pickTemplate(
    templates: {
      id: string;
      name: string;
      type: string;
      subject: string;
      body: string;
      isDefault: boolean;
    }[],
    workflowType: string,
    isOverdue: boolean,
  ) {
    const defaults = templates.filter((t) => t.isDefault);

    if (workflowType === 'bookkeeping') {
      const target = isOverdue ? 'Bookkeeping overdue' : 'Bookkeeping reminder';
      const match = defaults.find((t) => t.name === target);
      if (match) return match;
      // Fallback to any bookkeeping default
      return defaults.find((t) => t.type === 'bookkeeping') ?? defaults[0] ?? null;
    }

    if (workflowType === 'data-request') {
      const target = isOverdue ? 'Data request (urgent)' : 'Data request (gentle)';
      const match = defaults.find((t) => t.name === target);
      if (match) return match;
      return defaults.find((t) => t.type === 'data-request') ?? defaults[0] ?? null;
    }

    // Unknown workflow type — use first available default
    return defaults[0] ?? null;
  }
}
