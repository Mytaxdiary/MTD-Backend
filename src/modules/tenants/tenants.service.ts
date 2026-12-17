import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from './entities/tenant.entity';
import { NotificationPreferences } from './entities/notification-preferences.entity';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { UpdateNotificationPreferencesDto } from '../users/dto/update-notification-preferences.dto';
import { UsersService } from '../users/users.service';
import { FileStorageService } from '../storage/file-storage.service';
import { isFirmDetailsComplete, needsFirmDetails } from './firm-details-complete.util';

const LOGO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const LOGO_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

export type FirmDetailsDto = {
  id: string;
  firmName: string;
  contactName?: string;
  contactEmail?: string;
  phone?: string;
  address?: string;
  postcode?: string;
  needsFirmDetails: boolean;
  hasLogo: boolean;
};

@Injectable()
export class TenantsService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(NotificationPreferences)
    private readonly notifRepo: Repository<NotificationPreferences>,
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async create(
    firmName: string,
    prefill?: { contactName?: string; contactEmail?: string },
  ): Promise<Tenant> {
    const tenant = this.tenantRepo.create({
      firmName,
      isActive: true,
      contactName: prefill?.contactName,
      contactEmail: prefill?.contactEmail,
    });
    return this.tenantRepo.save(tenant);
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.tenantRepo.findOne({ where: { id } });
  }

  isFirmProfileComplete(tenant: Tenant): boolean {
    return isFirmDetailsComplete(tenant);
  }

  toFirmDetailsDto(tenant: Tenant): FirmDetailsDto {
    return {
      id: tenant.id,
      firmName: tenant.firmName,
      contactName: tenant.contactName,
      contactEmail: tenant.contactEmail,
      phone: tenant.phone,
      address: tenant.address,
      postcode: tenant.postcode,
      needsFirmDetails: needsFirmDetails(tenant),
      hasLogo: Boolean(tenant.logoStoragePath),
    };
  }

  async update(id: string, dto: UpdateTenantDto): Promise<FirmDetailsDto> {
    const tenant = await this.tenantRepo.findOne({ where: { id } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    Object.assign(tenant, dto);
    const saved = await this.tenantRepo.save(tenant);
    if (dto.firmName !== undefined) {
      await this.usersService.syncFirmNameForTenant(id, saved.firmName);
    }
    return this.toFirmDetailsDto(saved);
  }

  async uploadLogo(tenantId: string, file: Express.Multer.File): Promise<FirmDetailsDto> {
    if (!file?.buffer?.length) {
      throw new BadRequestException('No image file provided.');
    }
    if (file.size > LOGO_MAX_BYTES) {
      throw new BadRequestException('Logo must be 2 MB or smaller.');
    }
    if (!LOGO_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException('Use a JPEG, PNG, GIF, or WebP image.');
    }

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found');

    if (tenant.logoStoragePath) {
      await this.fileStorage.delete(tenant.logoStoragePath);
    }

    const key = this.fileStorage.buildFirmLogoKey(tenantId, file.originalname);
    await this.fileStorage.put(key, file.buffer, file.mimetype);
    tenant.logoStoragePath = key;
    tenant.logoMimeType = file.mimetype;
    const saved = await this.tenantRepo.save(tenant);
    return this.toFirmDetailsDto(saved);
  }

  async getLogoBuffer(
    tenantId: string,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant?.logoStoragePath) throw new NotFoundException('No firm logo uploaded');
    const buffer = await this.fileStorage.getBuffer(tenant.logoStoragePath);
    if (!buffer) throw new NotFoundException('Logo file not found in storage');
    const mimeType = tenant.logoMimeType || 'application/octet-stream';
    const ext = mimeType.split('/')[1] || 'bin';
    return { buffer, mimeType, fileName: `firm-logo.${ext}` };
  }

  async deleteLogo(tenantId: string): Promise<FirmDetailsDto> {
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (tenant.logoStoragePath) {
      await this.fileStorage.delete(tenant.logoStoragePath);
    }
    tenant.logoStoragePath = null;
    tenant.logoMimeType = null;
    const saved = await this.tenantRepo.save(tenant);
    return this.toFirmDetailsDto(saved);
  }

  /** Returns notification preferences for a tenant, creating defaults on first call. */
  async getNotificationPreferences(tenantId: string): Promise<NotificationPreferences> {
    const existing = await this.notifRepo.findOne({ where: { tenantId } });
    if (existing) return existing;
    const prefs = this.notifRepo.create({ tenantId });
    return this.notifRepo.save(prefs);
  }

  async updateNotificationPreferences(
    tenantId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferences> {
    const prefs = await this.getNotificationPreferences(tenantId);
    Object.assign(prefs, dto);
    return this.notifRepo.save(prefs);
  }
}
