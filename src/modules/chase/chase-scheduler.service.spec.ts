import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ChaseSchedulerService } from './chase-scheduler.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import { ChaseService } from './chase.service';
import { ChaseLogsService } from '../chase-logs/chase-logs.service';
import { ChaseTemplatesService } from '../chase-templates/chase-templates.service';
import { EmailConnectionsService } from '../email-connections/email-connections.service';
import type { ChaseClientDto } from './chase.service';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function chaseRow(overrides: Partial<ChaseClientDto> = {}): ChaseClientDto {
  return {
    rowKey: 'c1::b1::2026-04-06',
    id: 'c1',
    businessId: 'b1',
    businessName: 'Shop',
    typeOfBusiness: 'self-employment',
    periodStartDate: '2026-04-06',
    periodEndDate: '2026-07-05',
    dueDate: '2026-08-07',
    name: 'Jane Client',
    greetingName: 'Jane',
    business: 'QQ123456C',
    deadline: '7 August 2026',
    daysOverdue: 2,
    daysSincePeriodEnd: 10,
    quarter: 'Q1',
    lastChase: null,
    chaseCount: 0,
    status: 'not-started',
    channel: 'email',
    workflowType: 'bookkeeping',
    chaseMode: 'auto',
    ...overrides,
  };
}

describe('ChaseSchedulerService', () => {
  let service: ChaseSchedulerService;

  const tenantRepo = { find: jest.fn() };
  const chaseService = { listAllNeedsChasing: jest.fn() };
  const chaseLogsService = { create: jest.fn() };
  const chaseTemplatesService = { list: jest.fn() };
  const configService = { get: jest.fn() };
  const emailConnectionsService = { isFirmMailboxConnected: jest.fn() };

  const firmOn: Partial<Tenant> = {
    id: 't1',
    firmName: 'Test Firm',
    contactName: 'Alex',
    autoChaseEnabled: true,
    chaseFrequencyDays: 7,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    configService.get.mockReturnValue('true');
    chaseTemplatesService.list.mockResolvedValue([
      {
        id: 'tpl1',
        name: 'Bookkeeping overdue',
        type: 'bookkeeping',
        subject: 'Overdue {name}',
        body: 'Hi {name}',
        isDefault: true,
      },
    ]);
    chaseLogsService.create.mockResolvedValue({ id: 'log1' });
    emailConnectionsService.isFirmMailboxConnected.mockResolvedValue(true);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChaseSchedulerService,
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: ChaseService, useValue: chaseService },
        { provide: ChaseLogsService, useValue: chaseLogsService },
        { provide: ChaseTemplatesService, useValue: chaseTemplatesService },
        { provide: EmailConnectionsService, useValue: emailConnectionsService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();
    service = module.get(ChaseSchedulerService);
  });

  it('does nothing when the server cron switch is off', async () => {
    configService.get.mockReturnValue('false');
    await service.runDailyChase();
    expect(tenantRepo.find).not.toHaveBeenCalled();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('skips a firm when auto chase is off', async () => {
    tenantRepo.find.mockResolvedValue([{ ...firmOn, autoChaseEnabled: false }]);
    await service.runDailyChase();
    expect(chaseService.listAllNeedsChasing).not.toHaveBeenCalled();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('skips a firm when the mailbox is not connected', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    emailConnectionsService.isFirmMailboxConnected.mockResolvedValue(false);
    await service.runDailyChase();
    expect(chaseService.listAllNeedsChasing).not.toHaveBeenCalled();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('skips a manual client even when firm auto chase is on', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseService.listAllNeedsChasing.mockResolvedValue([chaseRow({ chaseMode: 'manual' })]);
    await service.runDailyChase();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('sends to an auto client after the period has ended', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseService.listAllNeedsChasing.mockResolvedValue([chaseRow()]);
    await service.runDailyChase();
    expect(chaseLogsService.create).toHaveBeenCalledTimes(1);
    expect(chaseLogsService.create).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ clientId: 'c1', channel: 'email' }),
    );
  });

  it('blocks a second auto chase before the firm frequency', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseService.listAllNeedsChasing.mockResolvedValue([
      chaseRow({ lastChase: daysAgoIso(3), chaseCount: 1 }),
    ]);
    await service.runDailyChase();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('sends again after the firm frequency has passed', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseService.listAllNeedsChasing.mockResolvedValue([
      chaseRow({ lastChase: daysAgoIso(7), chaseCount: 1 }),
    ]);
    await service.runDailyChase();
    expect(chaseLogsService.create).toHaveBeenCalledTimes(1);
  });

  it('keeps the period end and overdue trigger rules', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseService.listAllNeedsChasing.mockResolvedValue([
      chaseRow({ daysOverdue: -5, daysSincePeriodEnd: 0 }),
    ]);
    await service.runDailyChase();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });

  it('skips a client when no suitable template exists', async () => {
    tenantRepo.find.mockResolvedValue([firmOn]);
    chaseTemplatesService.list.mockResolvedValue([]);
    chaseService.listAllNeedsChasing.mockResolvedValue([chaseRow()]);
    await service.runDailyChase();
    expect(chaseLogsService.create).not.toHaveBeenCalled();
  });
});
