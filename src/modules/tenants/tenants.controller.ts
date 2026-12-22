import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Body,
  UseGuards,
  Request,
  NotFoundException,
  BadRequestException,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { TenantsService } from './tenants.service';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { UpdateChaseSettingsDto } from './dto/update-chase-settings.dto';
import { UpdateNotificationPreferencesDto } from '../users/dto/update-notification-preferences.dto';

@ApiTags('tenants')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission('canViewSettings')
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  private getTenantId(req: ExpressRequest): string {
    const tenantId = (req.user as { tenantId?: string })?.tenantId;
    if (!tenantId) throw new NotFoundException('No tenant associated with this account');
    return tenantId;
  }

  @Get('me')
  @ApiOperation({ summary: 'Get current firm details' })
  async getMyTenant(@Request() req: ExpressRequest) {
    const tenantId = this.getTenantId(req);
    const tenant = await this.tenantsService.findById(tenantId);
    if (!tenant) throw new NotFoundException('Tenant not found');
    return this.tenantsService.toFirmDetailsDto(tenant);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update current firm details' })
  async updateMyTenant(@Request() req: ExpressRequest, @Body() dto: UpdateTenantDto) {
    return this.tenantsService.update(this.getTenantId(req), dto);
  }

  @Post('me/logo')
  @ApiOperation({
    summary: 'Upload firm logo / profile image (stored in Object Storage when configured)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  async uploadLogo(
    @Request() req: ExpressRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('No image file provided.');
    return this.tenantsService.uploadLogo(this.getTenantId(req), file);
  }

  @Get('me/logo')
  @ApiOperation({ summary: 'Download current firm logo image' })
  async downloadLogo(@Request() req: ExpressRequest, @Res() res: Response) {
    const { buffer, mimeType, fileName } = await this.tenantsService.getLogoBuffer(
      this.getTenantId(req),
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    return res.send(buffer);
  }

  @Delete('me/logo')
  @ApiOperation({ summary: 'Remove firm logo' })
  async deleteLogo(@Request() req: ExpressRequest) {
    return this.tenantsService.deleteLogo(this.getTenantId(req));
  }

  @Get('me/notifications')
  @ApiOperation({ summary: 'Get notification preferences for this firm' })
  async getNotifications(@Request() req: ExpressRequest) {
    return this.tenantsService.getNotificationPreferences(this.getTenantId(req));
  }

  @Patch('me/notifications')
  @ApiOperation({ summary: 'Update notification preferences for this firm' })
  async updateNotifications(
    @Request() req: ExpressRequest,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.tenantsService.updateNotificationPreferences(this.getTenantId(req), dto);
  }

  @Get('me/chase-settings')
  @RequirePermission('canChase', 'canViewSettings')
  @ApiOperation({ summary: 'Get auto chase settings for this firm' })
  async getChaseSettings(@Request() req: ExpressRequest) {
    return this.tenantsService.getChaseSettings(this.getTenantId(req));
  }

  @Patch('me/chase-settings')
  @RequirePermission('canChase', 'canViewSettings')
  @ApiOperation({ summary: 'Update auto chase on or off and chase frequency for this firm' })
  async updateChaseSettings(@Request() req: ExpressRequest, @Body() dto: UpdateChaseSettingsDto) {
    return this.tenantsService.updateChaseSettings(this.getTenantId(req), dto);
  }
}
