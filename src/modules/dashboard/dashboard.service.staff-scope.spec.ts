import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DashboardService } from './dashboard.service';
import { Client } from '../clients/entities/client.entity';
import { ChaseLogsService } from '../chase-logs/chase-logs.service';
import { ClientsService } from '../clients/clients.service';
import { ClientPipelineService } from '../clients/client-pipeline.service';
import type { RequestUser } from '../auth/strategies/jwt.strategy';

describe('DashboardService staff scope', () => {
  let service: DashboardService;
  const clientRepo = { find: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    clientRepo.find.mockResolvedValue([]);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DashboardService,
        { provide: getRepositoryToken(Client), useValue: clientRepo },
        { provide: ChaseLogsService, useValue: {} },
        { provide: ClientsService, useValue: {} },
        { provide: ClientPipelineService, useValue: {} },
      ],
    }).compile();
    service = module.get(DashboardService);
  });

  it('filters dashboard clients the same way as the client list for staff', async () => {
    const staff = { role: 'staff', userId: 'staff-1', tenantId: 't1' } as RequestUser;
    await service.getSummary('t1', staff);
    expect(clientRepo.find).toHaveBeenCalledWith({
      where: {
        tenantId: 't1',
        portalOnly: false,
        assignedToUserId: 'staff-1',
      },
      order: { createdAt: 'ASC' },
    });
  });

  it('lets the owner see all firm dashboard clients', async () => {
    const owner = { role: 'owner', userId: 'owner-1', tenantId: 't1' } as RequestUser;
    await service.getSummary('t1', owner);
    expect(clientRepo.find).toHaveBeenCalledWith({
      where: {
        tenantId: 't1',
        portalOnly: false,
      },
      order: { createdAt: 'ASC' },
    });
  });
});
