import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Client } from '../clients/entities/client.entity';
import { ClientsService } from '../clients/clients.service';
import { ClientPipelineService } from '../clients/client-pipeline.service';
import { staffClientWhere } from '../clients/staff-client-scope.util';
import type { RequestUser } from '../auth/strategies/jwt.strategy';
import {
  ChaseLogsService,
  chaseRowKey,
  type ChaseBusinessSummary,
  type ChaseLogSummary,
} from '../chase-logs/chase-logs.service';
import { currentChaseQuarter, type QuarterInfo } from '../chase/chase-template-vars.util';
import type { HmrcFraudRequestContext } from '../hmrc/fraud-prevention.types';
import {
  derivePipelineStatus,
  resolvePipelineStatus,
  type PipelineStatus,
} from './pipeline-status';

export type DashboardClientRow = {
  id: string;
  /** Unique year-table/kanban key: clientId::businessId */
  rowKey: string;
  businessId: string | null;
  businessName: string;
  name: string;
  invitationStatus: string;
  authorisedAt: string | null;
  /** Canonical pipeline status for year table / kanban */
  pipelineStatus: PipelineStatus;
  /** @deprecated use pipelineStatus — kept briefly for older clients */
  status: PipelineStatus;
  /** @deprecated use pipelineStatus */
  stage: PipelineStatus;
  /** e.g. "Q4" */
  quarter: string;
  /** e.g. "7 May 2026" */
  deadline: string;
  /** positive = days remaining, negative = days overdue */
  daysLeft: number;
  chase: string;
  chaseCount: number;
  /** True when pipeline is records-received or later (except pending/not-started). */
  records: boolean;
  type: string[];
  q1: string;
  q2: string;
  q3: string;
  q4: string;
};

export type DashboardSummary = {
  currentTaxYear: string;
  currentQuarter: string;
  currentDeadline: string;
  metrics: {
    total: number;
    pendingInvites: number;
    notStarted: number;
    chased: number;
    recordsReceived: number;
    readyForReview: number;
    submitted: number;
  };
  clients: DashboardClientRow[];
};

function formatChaseText(lastChaseAt: Date | null, lastStatus: string | null): string {
  if (!lastChaseAt) return 'Not chased';
  const daysAgo = Math.floor((Date.now() - lastChaseAt.getTime()) / 86_400_000);
  if (lastStatus === 'responded') return 'Client responded';
  if (lastStatus === 'bounced') return 'Bounced';
  const ago = daysAgo === 0 ? 'today' : `${daysAgo}d ago`;
  if (lastStatus === 'opened') return `Chased ${ago} (opened)`;
  return `Chased ${ago}`;
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function businessLabel(b: {
  tradingName?: string;
  typeOfBusiness?: string;
  businessId: string;
}): string {
  return b.tradingName?.trim() || b.typeOfBusiness?.replace(/-/g, ' ') || b.businessId;
}

function persistedStatusForBusiness(
  persisted: string | null | undefined,
  submitted: boolean,
): string | null | undefined {
  if (submitted) return 'submitted';
  // A submitted client status must not force every business row to Submitted.
  if (persisted === 'submitted') return null;
  return persisted;
}

function deriveQDots(
  isAuthorised: boolean,
  currentQNum: number,
  pipelineStatus: PipelineStatus,
  daysOverdue: number,
): { q1: string; q2: string; q3: string; q4: string } {
  if (!isAuthorised) {
    return { q1: 'N/A', q2: 'N/A', q3: 'N/A', q4: 'N/A' };
  }
  const dots: Record<string, string> = {
    q1: 'pending',
    q2: 'pending',
    q3: 'pending',
    q4: 'pending',
  };
  const key = `q${currentQNum}`;
  if (pipelineStatus === 'submitted') dots[key] = 'filed';
  else if (daysOverdue > 0) dots[key] = 'overdue';
  else if (
    pipelineStatus === 'chased' ||
    pipelineStatus === 'records-received' ||
    pipelineStatus === 'ready-for-review'
  ) {
    dots[key] = 'ready';
  }
  return dots as { q1: string; q2: string; q3: string; q4: string };
}

/** Run async tasks with a fixed concurrency limit. */
async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @InjectRepository(Client)
    private readonly clientRepo: Repository<Client>,
    private readonly chaseLogsService: ChaseLogsService,
    private readonly clientsService: ClientsService,
    private readonly clientPipelineService: ClientPipelineService,
  ) {}

  async getSummary(
    tenantId: string,
    actor?: RequestUser | null,
    fraudContext?: HmrcFraudRequestContext | null,
  ): Promise<DashboardSummary> {
    const where = staffClientWhere(tenantId, actor, {}, { excludePortalOnly: true });
    const clients = await this.clientRepo.find({
      where,
      order: { createdAt: 'ASC' },
    });

    const quarter = currentChaseQuarter();
    const currentQNum = parseInt(quarter.label.charAt(1), 10); // "Q4 2025–26" → 4
    const daysOverdue = quarter.daysOverdue;

    const now = new Date();
    const taxYearStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const currentTaxYear = `${taxYearStart}-${String(taxYearStart + 1).slice(2)}`;

    const clientIds = clients.map((c) => c.id);
    const summaryMap =
      clientIds.length > 0
        ? await this.chaseLogsService.summaryForClients(
            tenantId,
            clientIds,
            quarter.periodStartDate,
          )
        : new Map();

    const authorised = clients.filter((c) => !!c.authorisedAt);
    const businessesByClient = new Map<
      string,
      Array<{ businessId: string; typeOfBusiness: string; tradingName?: string }>
    >();
    await mapPool(authorised, 3, async (client) => {
      const businesses = await this.clientsService.listBusinessIncomeSources(
        tenantId,
        client.id,
        fraudContext,
      );
      businessesByClient.set(client.id, businesses);
    });

    const submittedBusinessKeys = await this.findSubmittedBusinessKeys(
      tenantId,
      authorised,
      quarter,
      fraudContext,
    );
    const submittedClientIds = new Set(
      authorised
        .filter((client) => {
          const businesses = businessesByClient.get(client.id) ?? [];
          if (businesses.length === 0) {
            return [...submittedBusinessKeys].some((key) => key.startsWith(`${client.id}::`));
          }
          return businesses.every((b) =>
            submittedBusinessKeys.has(chaseRowKey(client.id, b.businessId)),
          );
        })
        .map((client) => client.id),
    );

    if (submittedClientIds.size > 0) {
      await this.clientPipelineService.markSubmittedMany(tenantId, [...submittedClientIds]);
      const refreshed = await this.clientRepo.find({
        where,
        order: { createdAt: 'ASC' },
      });
      clients.splice(0, clients.length, ...refreshed);
    }

    const businessTargets = [
      ...clients.flatMap((c) =>
        (businessesByClient.get(c.id) ?? []).map((b) => ({
          clientId: c.id,
          businessId: b.businessId,
        })),
      ),
      // Legacy chase logs stored without a businessId still apply to every business row.
      ...clients.map((c) => ({ clientId: c.id, businessId: null as string | null })),
    ];
    const businessChaseMap: Map<string, ChaseBusinessSummary> =
      businessTargets.length > 0
        ? await this.chaseLogsService.summaryForBusinesses(
            tenantId,
            businessTargets,
            quarter.periodStartDate,
          )
        : new Map();

    const rows: DashboardClientRow[] = [];
    for (const c of clients) {
      const isAuthorised = !!c.authorisedAt;
      const clientChase = summaryMap.get(c.id);
      const businesses = businessesByClient.get(c.id) ?? [];
      const sources =
        businesses.length > 0
          ? businesses
          : [{ businessId: '', typeOfBusiness: '', tradingName: undefined }];

      for (const business of sources) {
        const businessId = business.businessId || null;
        const businessChase = businessId
          ? businessChaseMap.get(chaseRowKey(c.id, businessId))
          : undefined;
        const legacyChase = businessChaseMap.get(chaseRowKey(c.id, null));
        const chaseSource: ChaseBusinessSummary | ChaseLogSummary | undefined = businessId
          ? (businessChase?.chaseCount ?? 0) > 0
            ? businessChase
            : legacyChase
          : clientChase;
        const lastChaseAt: Date | null = chaseSource?.lastChaseAt ?? null;
        const lastStatus = chaseSource?.lastStatus ?? null;
        const chaseCount = chaseSource?.chaseCount ?? 0;
        const submitted = businessId
          ? submittedBusinessKeys.has(chaseRowKey(c.id, businessId))
          : [...submittedBusinessKeys].some((key) => key.startsWith(`${c.id}::`));

        const derived = derivePipelineStatus({
          isAuthorised,
          submitted,
          chasedThisQuarter: chaseCount > 0,
        });
        const pipelineStatus = resolvePipelineStatus(
          persistedStatusForBusiness(c.pipelineStatus, submitted),
          derived,
        );

        rows.push({
          id: c.id,
          rowKey: chaseRowKey(c.id, businessId),
          businessId,
          businessName: business.businessId ? businessLabel(business) : '',
          name: c.name,
          invitationStatus: c.invitationStatus,
          authorisedAt: c.authorisedAt?.toISOString() ?? null,
          pipelineStatus,
          status: pipelineStatus,
          stage: pipelineStatus,
          quarter: `Q${currentQNum}`,
          deadline: isAuthorised ? quarter.deadlineFormatted : 'N/A',
          daysLeft: isAuthorised ? -daysOverdue : 0,
          chase: formatChaseText(lastChaseAt, lastStatus),
          chaseCount,
          records:
            pipelineStatus === 'records-received' ||
            pipelineStatus === 'ready-for-review' ||
            pipelineStatus === 'submitted',
          type: business.typeOfBusiness ? [business.typeOfBusiness] : [],
          ...deriveQDots(isAuthorised, currentQNum, pipelineStatus, daysOverdue),
        });
      }
    }

    const count = (s: PipelineStatus) => rows.filter((r) => r.pipelineStatus === s).length;

    return {
      currentTaxYear,
      currentQuarter: `Q${currentQNum}`,
      currentDeadline: quarter.deadlineFormatted,
      metrics: {
        total: rows.length,
        pendingInvites: count('pending-invite'),
        notStarted: count('not-started'),
        chased: count('chased'),
        recordsReceived: count('records-received'),
        readyForReview: count('ready-for-review'),
        submitted: count('submitted'),
      },
      clients: rows,
    };
  }

  /**
   * Best-effort: mark businesses whose current-quarter I&E obligation is fulfilled on HMRC.
   * Failures are ignored so the dashboard still loads from auth + chase data.
   */
  private async findSubmittedBusinessKeys(
    tenantId: string,
    authorised: Client[],
    quarter: QuarterInfo,
    fraudContext?: HmrcFraudRequestContext | null,
  ): Promise<Set<string>> {
    const submitted = new Set<string>();
    if (authorised.length === 0) return submitted;

    // Without browser fraud headers, skip HMRC (do not call bare).
    if (!fraudContext?.client?.deviceId) {
      this.logger.debug('Dashboard submitted check skipped — missing fraud context');
      return submitted;
    }

    const fromDate = ymd(quarter.periodStartDate);
    const toDate = ymd(quarter.periodEndDate);
    const periodEndYmd = ymd(quarter.periodEndDate);

    await mapPool(authorised, 3, async (client) => {
      try {
        const res = await this.clientsService.getIncomeAndExpenditureObligations(
          tenantId,
          client.id,
          { fromDate, toDate },
          fraudContext,
        );
        for (const group of res.obligations ?? []) {
          const match = (group.obligationDetails ?? []).find(
            (d) =>
              d.periodEndDate === periodEndYmd && (d.status === 'fulfilled' || !!d.receivedDate),
          );
          if (match) submitted.add(chaseRowKey(client.id, group.businessId));
        }
      } catch (err) {
        this.logger.debug(`Dashboard submitted check skipped for ${client.id}: ${String(err)}`);
      }
    });

    return submitted;
  }
}
