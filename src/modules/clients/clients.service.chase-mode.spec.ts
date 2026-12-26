import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ClientsService } from './clients.service';
import { Client } from './entities/client.entity';
import { Tenant } from '../tenants/entities/tenant.entity';
import { NotificationPreferences } from '../tenants/entities/notification-preferences.entity';
import { ClientNote } from './entities/client-note.entity';
import { User } from '../users/entities/user.entity';
import { ConfigService } from '@nestjs/config';
import { HmrcService } from '../hmrc/hmrc.service';
import { HmrcApiClient } from '../hmrc/hmrc-api.client';
import { MailService } from '../mail/mail.service';
import { EmailConnectionsService } from '../email-connections/email-connections.service';
import { AppNotificationsService } from '../app-notifications/app-notifications.service';
import { PortalService } from '../client-portal/portal.service';
import { ClientPipelineService } from './client-pipeline.service';
import type { RequestUser } from '../auth/strategies/jwt.strategy';

describe('ClientsService chase mode', () => {
  let service: ClientsService;

  const clientRepo = {
    findOne: jest.fn(),
    save: jest.fn(async (client: Client) => client),
  };

  const owner = {
    role: 'owner',
    userId: 'owner-1',
    tenantId: 't1',
  } as RequestUser;

  const staff = {
    role: 'staff',
    userId: 'staff-1',
    tenantId: 't1',
  } as RequestUser;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClientsService,
        { provide: getRepositoryToken(Client), useValue: clientRepo },
        { provide: getRepositoryToken(Tenant), useValue: {} },
        { provide: getRepositoryToken(NotificationPreferences), useValue: {} },
        { provide: getRepositoryToken(ClientNote), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: ConfigService, useValue: {} },
        { provide: HmrcService, useValue: {} },
        { provide: HmrcApiClient, useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: EmailConnectionsService, useValue: {} },
        { provide: AppNotificationsService, useValue: {} },
        { provide: PortalService, useValue: {} },
        { provide: ClientPipelineService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();
    service = module.get(ClientsService);
  });

  it('returns manual when a client has no chase mode yet', async () => {
    clientRepo.findOne.mockResolvedValue({ id: 'c1', tenantId: 't1' });
    await expect(service.findOne('t1', 'c1', owner)).resolves.toMatchObject({
      id: 'c1',
      chaseMode: 'manual',
    });
  });

  it('lets the owner set a client to auto', async () => {
    clientRepo.findOne.mockResolvedValue({
      id: 'c1',
      tenantId: 't1',
      chaseMode: 'manual',
    });
    await expect(service.updateChaseMode('t1', 'c1', 'auto', owner)).resolves.toMatchObject({
      id: 'c1',
      chaseMode: 'auto',
    });
    expect(clientRepo.findOne).toHaveBeenCalledWith({
      where: { tenantId: 't1', id: 'c1' },
    });
    expect(clientRepo.save).toHaveBeenCalled();
  });

  it('loads staff clients with the same assignment filter as the client list', async () => {
    clientRepo.findOne.mockResolvedValue({
      id: 'c1',
      tenantId: 't1',
      assignedToUserId: 'staff-1',
      chaseMode: 'manual',
    });
    await service.updateChaseMode('t1', 'c1', 'auto', staff);
    expect(clientRepo.findOne).toHaveBeenCalledWith({
      where: { tenantId: 't1', id: 'c1', assignedToUserId: 'staff-1' },
    });
  });

  it('does not let staff change chase mode for a client that is not assigned to them', async () => {
    clientRepo.findOne.mockResolvedValue(null);
    await expect(service.updateChaseMode('t1', 'c-other', 'auto', staff)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(clientRepo.save).not.toHaveBeenCalled();
  });
});
