import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TenantsService } from './tenants.service';
import { Tenant } from './entities/tenant.entity';
import { NotificationPreferences } from './entities/notification-preferences.entity';
import { UsersService } from '../users/users.service';
import { FileStorageService } from '../storage/file-storage.service';

describe('TenantsService chase settings', () => {
  let service: TenantsService;

  const mockTenantRepo = {
    findOne: jest.fn(),
    save: jest.fn(async (t: Tenant) => t),
    create: jest.fn((t: Partial<Tenant>) => t),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TenantsService,
        { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo },
        { provide: getRepositoryToken(NotificationPreferences), useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: FileStorageService, useValue: {} },
      ],
    }).compile();
    service = module.get(TenantsService);
  });

  it('creates a new firm with auto chase off and 7 day frequency', async () => {
    await expect(service.create('New Firm')).resolves.toMatchObject({
      firmName: 'New Firm',
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
    expect(mockTenantRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        autoChaseEnabled: false,
        chaseFrequencyDays: 7,
      }),
    );
  });

  it('returns auto chase off and 7 day frequency by default', async () => {
    mockTenantRepo.findOne.mockResolvedValue({
      id: 't1',
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
    await expect(service.getChaseSettings('t1')).resolves.toEqual({
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
  });

  it('saves firm auto chase on and a custom frequency', async () => {
    mockTenantRepo.findOne.mockResolvedValue({
      id: 't1',
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
    await expect(
      service.updateChaseSettings('t1', { autoChaseEnabled: true, chaseFrequencyDays: 7 }),
    ).resolves.toEqual({
      autoChaseEnabled: true,
      chaseFrequencyDays: 7,
    });
    expect(mockTenantRepo.save).toHaveBeenCalled();
  });

  it('rejects an empty chase settings update', async () => {
    await expect(service.updateChaseSettings('t1', {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws when the firm is missing', async () => {
    mockTenantRepo.findOne.mockResolvedValue(null);
    await expect(service.getChaseSettings('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads MySQL tinyint defaults as auto chase off', async () => {
    mockTenantRepo.findOne.mockResolvedValue({
      id: 't1',
      autoChaseEnabled: 0,
      chaseFrequencyDays: 7,
    });
    await expect(service.getChaseSettings('t1')).resolves.toEqual({
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
  });

  it('rejects a frequency outside 1 to 30 days', async () => {
    mockTenantRepo.findOne.mockResolvedValue({
      id: 't1',
      autoChaseEnabled: false,
      chaseFrequencyDays: 7,
    });
    await expect(
      service.updateChaseSettings('t1', { chaseFrequencyDays: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.updateChaseSettings('t1', { chaseFrequencyDays: 31 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.updateChaseSettings('t1', { chaseFrequencyDays: 1.5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
