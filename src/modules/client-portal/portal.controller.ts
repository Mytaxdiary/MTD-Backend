import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request as ExpressRequest, Response } from 'express';
import * as path from 'path';
import { PortalJwtGuard } from './guards/portal-jwt.guard';
import { PortalService } from './portal.service';
import type { PortalRequestUser } from './strategies/portal-jwt.strategy';
import { ClientPortalReplyDto } from './dto/client-portal-reply.dto';
import { PortalEnableMfaDto } from './dto/portal-enable-mfa.dto';
import { PortalDisableMfaDto } from './dto/portal-disable-mfa.dto';
import { buildHmrcFraudRequestContext } from '../hmrc/fraud-prevention.parser';
import type { HmrcFraudRequestContext } from '../hmrc/fraud-prevention.types';

@ApiTags('Client Portal')
@ApiBearerAuth('access-token')
@UseGuards(PortalJwtGuard)
@Controller('portal')
export class PortalController {
  constructor(private readonly portalService: PortalService) {}

  private user(req: ExpressRequest): PortalRequestUser {
    return req.user as PortalRequestUser;
  }

  private fraudContext(req: ExpressRequest): HmrcFraudRequestContext {
    const u = this.user(req);
    return buildHmrcFraudRequestContext(req, u.email);
  }

  @Get('me')
  @ApiOperation({ summary: 'Client profile + firm details' })
  async getMe(@Request() req: ExpressRequest) {
    const { clientId, tenantId, isPreview } = this.user(req);
    const data = await this.portalService.getMe(clientId, tenantId);
    return { ...data, isPreview: isPreview ?? false };
  }

  @Get('mfa/setup')
  @ApiOperation({ summary: 'Generate TOTP secret + QR URL for portal MFA setup' })
  async mfaSetup(@Request() req: ExpressRequest) {
    const u = this.user(req);
    if (u.isPreview) throw new BadRequestException('Preview mode is read-only');
    return this.portalService.setupMfa(u.clientUserId);
  }

  @Post('mfa/enable')
  @ApiOperation({ summary: 'Confirm TOTP code and enable portal MFA' })
  async mfaEnable(@Request() req: ExpressRequest, @Body() dto: PortalEnableMfaDto) {
    const u = this.user(req);
    if (u.isPreview) throw new BadRequestException('Preview mode is read-only');
    await this.portalService.enableMfa(u.clientUserId, dto.setupToken, dto.code);
    return { message: 'Two-step verification enabled.' };
  }

  @Post('mfa/disable')
  @ApiOperation({ summary: 'Disable portal MFA after password + TOTP check' })
  async mfaDisable(@Request() req: ExpressRequest, @Body() dto: PortalDisableMfaDto) {
    const u = this.user(req);
    if (u.isPreview) throw new BadRequestException('Preview mode is read-only');
    await this.portalService.disableMfa(u.clientUserId, dto.password, dto.code);
    return { message: 'Two-step verification disabled.' };
  }

  @Get('obligations')
  @ApiOperation({ summary: 'HMRC quarterly obligations for this client' })
  getObligations(@Request() req: ExpressRequest) {
    const { clientId, tenantId } = this.user(req);
    return this.portalService.getObligations(clientId, tenantId, this.fraudContext(req));
  }

  @Get('itsa-status')
  @ApiOperation({ summary: 'HMRC ITSA (MTD) enrolment status for this client' })
  getItsaStatus(@Request() req: ExpressRequest) {
    const { clientId, tenantId } = this.user(req);
    return this.portalService.getItsaStatus(clientId, tenantId, this.fraudContext(req));
  }

  @Get('submissions')
  @ApiOperation({ summary: 'YTD submitted income and expenses from HMRC for this client' })
  getSubmissions(@Request() req: ExpressRequest) {
    const { clientId, tenantId } = this.user(req);
    return this.portalService.getSubmissions(clientId, tenantId, this.fraudContext(req));
  }

  @Get('liabilities')
  @ApiOperation({ summary: 'HMRC SA balance and transactions for this client' })
  getLiabilities(@Request() req: ExpressRequest) {
    const { clientId, tenantId } = this.user(req);
    return this.portalService.getLiabilities(clientId, tenantId, this.fraudContext(req));
  }

  @Get('messages')
  @ApiOperation({ summary: 'Portal chat history (client + accountant)' })
  getMessages(@Request() req: ExpressRequest) {
    const { clientId } = this.user(req);
    return this.portalService.getMessages(clientId);
  }

  @Post('messages')
  @ApiOperation({ summary: 'Client sends a portal chat message to the accountant' })
  reply(@Request() req: ExpressRequest, @Body() dto: ClientPortalReplyDto) {
    const { clientId, tenantId, isPreview } = this.user(req);
    if (isPreview) throw new BadRequestException('Preview mode is read-only');
    return this.portalService.replyFromClient(tenantId, clientId, dto);
  }

  @Get('messages/unread-count')
  @ApiOperation({ summary: 'Number of unread messages' })
  async getUnreadCount(@Request() req: ExpressRequest) {
    const { clientId } = this.user(req);
    const count = await this.portalService.getUnreadCount(clientId);
    return { count };
  }

  @Patch('messages/:id/read')
  @ApiOperation({ summary: 'Mark a message as read' })
  markRead(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { clientId } = this.user(req);
    return this.portalService.markMessageRead(clientId, id);
  }

  // ── File drop ──────────────────────────────────────────────────────────────

  @Post('files')
  @ApiOperation({ summary: 'Upload a file to the client portal (max 10 MB)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const allowed = [
          '.pdf',
          '.jpg',
          '.jpeg',
          '.png',
          '.gif',
          '.webp',
          '.csv',
          '.xls',
          '.xlsx',
          '.doc',
          '.docx',
          '.zip',
          '.txt',
        ];
        if (!allowed.includes(ext)) {
          return cb(new BadRequestException(`File type ${ext} is not allowed`), false);
        }
        cb(null, true);
      },
    }),
  )
  async uploadFile(@Request() req: ExpressRequest, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file attached');
    const { clientId, tenantId } = this.user(req);
    return this.portalService.uploadFile(clientId, tenantId, file);
  }

  @Get('files')
  @ApiOperation({ summary: 'List files uploaded by this client' })
  getFiles(@Request() req: ExpressRequest) {
    const { clientId } = this.user(req);
    return this.portalService.getFiles(clientId);
  }

  @Get('files/:id/download')
  @ApiOperation({ summary: 'Download a file uploaded by this client' })
  async downloadFile(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { clientId } = this.user(req);
    const record = await this.portalService.getFileRecord(clientId, id);
    try {
      const buffer = await this.portalService.getFileBuffer(record);
      res.setHeader('Content-Type', record.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${record.originalName.replace(/"/g, '')}"`,
      );
      return res.send(buffer);
    } catch {
      return res.status(404).json({ message: 'File not found in storage' });
    }
  }
}
