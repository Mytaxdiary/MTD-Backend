import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ChaseService } from './chase.service';
import { Client } from '../clients/entities/client.entity';
import { ChaseLogsService } from '../chase-logs/chase-logs.service';
import { ClientsService } from '../clients/clients.service';
import type { RequestUser } from '../auth/strategies/jwt.strategy';

describe('ChaseService staff scope', () => {
  let service: ChaseService;
  const clientRepo = { find: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    clientRepo.find.mockResolvedValue([]);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChaseService,
        { provide: getRepositoryToken(Client), useValue: clientRepo },
        { provide: ChaseLogsService, useValue: {} },
        { provide: ClientsService, useValue: {} },
      ],
    }).compile();
    service = module.get(ChaseService);
  });

  it('filters the chase list to assigned clients for staff', async () => {
    const staff = { role: 'staff', userId: 'staff-1', tenantId: 't1' } as RequestUser;
    await service.listNeedsChasing('t1', {}, staff);
    expect(clientRepo.find).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: 't1',
        assignedToUserId: 'staff-1',
        portalOnly: false,
      }),
      order: { createdAt: 'ASC' },
    });
  });

  it('lets the owner see all firm chase clients', async () => {
    const owner = { role: 'owner', userId: 'owner-1', tenantId: 't1' } as RequestUser;
    await service.listNeedsChasing('t1', {}, owner);
    expect(clientRepo.find).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: 't1',
        portalOnly: false,
      }),
      order: { createdAt: 'ASC' },
    });
    expect(clientRepo.find.mock.calls[0][0].where.assignedToUserId).toBeUndefined();
  });
});
