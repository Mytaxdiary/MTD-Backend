import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Res,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  HttpCode,
} from '@nestjs/common';
import type { Response as ExpressResponse } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request as ExpressRequest } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import {
  RequireOwner,
  RequirePermission,
} from '../../common/decorators/require-permission.decorator';
import { ClientsService } from './clients.service';
import { ClientPipelineService } from './client-pipeline.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { UpdateChaseModeDto } from './dto/update-chase-mode.dto';
import { UpdatePipelineStatusDto } from './dto/update-pipeline-status.dto';
import { ResendInvitationDto } from './dto/resend-invitation.dto';
import { ListClientsQueryDto } from './dto/list-clients-query.dto';
import { SendPortalMessageDto } from '../client-portal/dto/send-portal-message.dto';
import { PortalService } from '../client-portal/portal.service';
import { GetItsaStatusQueryDto } from './dto/get-itsa-status-query.dto';
import { GetIncomeExpenditureObligationsQueryDto } from './dto/get-income-expenditure-obligations-query.dto';
import { GetCrystallisationObligationsQueryDto } from './dto/get-crystallisation-obligations-query.dto';
import { GetBalanceAndTransactionsQueryDto } from './dto/get-balance-and-transactions-query.dto';
import { GetPaymentsAndAllocationsQueryDto } from './dto/get-payments-and-allocations-query.dto';
import { GetIncomeSummaryQueryDto } from './dto/get-income-summary-query.dto';
import { CreateSeCumulativeDto } from './dto/create-se-cumulative.dto';
import { CreateUkPropertyCumulativeDto } from './dto/create-uk-property-cumulative.dto';
import { UpsertCodingOutDto } from './dto/upsert-coding-out.dto';
import { buildHmrcFraudRequestContext } from '../hmrc/fraud-prevention.parser';
import type { RequestUser } from '../auth/strategies/jwt.strategy';
import { AssignClientDto } from './dto/assign-client.dto';
import { InvitePortalClientDto } from './dto/invite-portal-client.dto';
import { StaffAssignedClientInterceptor } from './staff-assigned-client.interceptor';

@ApiTags('Clients')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UseInterceptors(StaffAssignedClientInterceptor)
@Controller('clients')
export class ClientsController {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly clientPipelineService: ClientPipelineService,
    private readonly portalService: PortalService,
  ) {}

  private fraudContext(req: ExpressRequest) {
    const u = req.user as RequestUser;
    return buildHmrcFraudRequestContext(req, u.email, u.loginAt, u.mfaAuthenticated);
  }

  /** Create client + send HMRC invitation + send notification email */
  @Post()
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Add a client and send HMRC authorisation invitation' })
  async create(@Request() req: ExpressRequest, @Body() dto: CreateClientDto) {
    const { tenantId, email, userId } = req.user as RequestUser;
    return this.clientsService.create(tenantId, email, dto, this.fraudContext(req), userId);
  }

  /** List clients for this firm — paginated, server-side status filter */
  @Get()
  @ApiOperation({ summary: 'List clients (paginated, filtered)' })
  async findAll(@Request() req: ExpressRequest, @Query() query: ListClientsQueryDto) {
    const actor = req.user as RequestUser;
    return this.clientsService.findAll(actor.tenantId, query, this.fraudContext(req), actor);
  }

  /** Pending HMRC invitations (sent, awaiting client accept) */
  @Get('outstanding-invitations')
  @ApiOperation({ summary: 'List clients with outstanding HMRC invitations' })
  async findOutstandingInvitations(@Request() req: ExpressRequest) {
    const actor = req.user as RequestUser;
    return this.clientsService.findOutstandingInvitations(
      actor.tenantId,
      this.fraudContext(req),
      actor,
    );
  }

  /** Add Client invitations panel (pending / expired / declined / awaiting relationship) */
  @Get('invitation-panel')
  @ApiOperation({
    summary: 'List clients for the Add Client invitations panel',
  })
  async findInvitationPanelClients(@Request() req: ExpressRequest) {
    const actor = req.user as RequestUser;
    return this.clientsService.findInvitationPanelClients(
      actor.tenantId,
      this.fraudContext(req),
      actor,
    );
  }

  /** Invite a portal-only customer (no HMRC authorisation) */
  @Post('portal-invite')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Invite a customer to the client portal only' })
  async invitePortalClient(@Request() req: ExpressRequest, @Body() dto: InvitePortalClientDto) {
    const actor = req.user as RequestUser;
    return this.clientsService.invitePortalClient(actor.tenantId, dto, actor.userId, actor);
  }

  /** List portal customers for customer management */
  @Get('portal-customers')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'List portal customers' })
  async listPortalCustomers(@Request() req: ExpressRequest) {
    const actor = req.user as RequestUser;
    return this.clientsService.listPortalCustomers(actor.tenantId, actor);
  }

  /** Get a single client */
  @Get(':id')
  @ApiOperation({ summary: 'Get client by ID' })
  async findOne(@Request() req: ExpressRequest, @Param('id') id: string) {
    const actor = req.user as RequestUser;
    return this.clientsService.findOne(actor.tenantId, id, actor);
  }

  /** Owner assigns or unassigns a client to a staff member */
  @Patch(':id/assignment')
  @RequireOwner()
  @ApiOperation({ summary: 'Assign or unassign a client to a staff member (owner only)' })
  async assignClient(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: AssignClientDto,
  ) {
    return this.clientsService.assignClient(req.user as RequestUser, id, dto.assignedToUserId);
  }

  /** Set whether this client is chased automatically or only by hand */
  @Patch(':id/chase-mode')
  @RequirePermission('canChase')
  @ApiOperation({ summary: 'Set client chase mode to auto or manual' })
  async updateChaseMode(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: UpdateChaseModeDto,
  ) {
    const actor = req.user as RequestUser;
    return this.clientsService.updateChaseMode(actor.tenantId, id, dto.chaseMode, actor);
  }

  /** Update editable client fields (name, UTR, preferred name) */
  @Patch(':id')
  @ApiOperation({ summary: 'Update client fields (name, UTR, preferred name)' })
  async update(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: UpdateClientDto,
  ) {
    const actor = req.user as RequestUser;
    return this.clientsService.updateClient(actor.tenantId, id, dto, actor);
  }

  /** Client pipeline status audit history */
  @Get(':id/status-history')
  @ApiOperation({ summary: 'Get client pipeline status history (audit)' })
  async getStatusHistory(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientPipelineService.getStatusHistory(tenantId, id);
  }

  /** Agent manual pipeline transition (records-received / ready-for-review) */
  @Patch(':id/pipeline-status')
  @ApiOperation({
    summary:
      'Advance client pipeline status manually (one step: records-received or ready-for-review)',
  })
  async updatePipelineStatus(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: UpdatePipelineStatusDto,
  ) {
    const { tenantId, userId } = req.user as RequestUser;
    return this.clientPipelineService.setManualStatus(tenantId, id, dto.status, userId);
  }

  /** Resend HMRC invitation for an existing client */
  @Post(':id/resend-invitation')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Resend HMRC authorisation invitation for an existing client' })
  async resendInvitation(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: ResendInvitationDto,
  ) {
    const { tenantId, email, userId } = req.user as RequestUser;
    return this.clientsService.resendInvitation(
      tenantId,
      id,
      email,
      dto.personalMessage,
      this.fraudContext(req),
      userId,
    );
  }

  /** Refresh invitation status from HMRC */
  @Get(':id/invitation-status')
  @ApiOperation({ summary: 'Check and refresh invitation status from HMRC' })
  async checkInvitationStatus(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.checkInvitationStatus(tenantId, id, this.fraudContext(req));
  }

  /** Retrieve ITSA status from HMRC for an authorised client */
  @Get(':id/itsa-status')
  @ApiOperation({ summary: 'Retrieve HMRC ITSA status for a client (SA Individual Details v2.0)' })
  async getItsaStatus(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetItsaStatusQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getItsaStatus(tenantId, id, query, this.fraudContext(req));
  }

  /** List all business income sources from HMRC (Business Details v2.0) */
  @Get(':id/businesses')
  @ApiOperation({ summary: 'List HMRC business income sources for a client' })
  async listBusinesses(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.listBusinesses(tenantId, id, this.fraudContext(req));
  }

  /** UK Property Business figures (cumulative/period + annual) for one income source */
  @Get(':id/businesses/:businessId/property-figures')
  @ApiOperation({
    summary: 'Retrieve HMRC UK property income, expenses, allowances and adjustments',
  })
  async getUkPropertyFigures(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
    @Query() query: GetIncomeSummaryQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getUkPropertyFigures(
      tenantId,
      id,
      businessId,
      query.taxYear,
      this.fraudContext(req),
    );
  }

  /** Retrieve UK property cumulative period summary (2025-26+) */
  @Get(':id/businesses/:businessId/property-cumulative/:taxYear')
  @ApiOperation({ summary: 'Retrieve HMRC UK property cumulative period summary' })
  async getUkPropertyCumulativePeriodSummary(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getUkPropertyCumulativePeriodSummary(
      tenantId,
      id,
      businessId,
      taxYear,
      this.fraudContext(req),
    );
  }

  /** Create or amend UK property cumulative period summary (2025-26+) */
  @Put(':id/businesses/:businessId/property-cumulative/:taxYear')
  @ApiOperation({ summary: 'Create or amend HMRC UK property cumulative period summary' })
  async createOrAmendUkPropertyCumulativePeriodSummary(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
    @Param('taxYear') taxYear: string,
    @Body() dto: CreateUkPropertyCumulativeDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.createOrAmendUkPropertyCumulativePeriodSummary(
      tenantId,
      id,
      businessId,
      taxYear,
      dto,
      this.fraudContext(req),
    );
  }

  /** Retrieve SE cumulative period summary (2025-26+) */
  @Get(':id/businesses/:businessId/cumulative/:taxYear')
  @ApiOperation({ summary: 'Retrieve HMRC self-employment cumulative period summary' })
  async getSeCumulativePeriodSummary(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getSeCumulativePeriodSummary(
      tenantId,
      id,
      businessId,
      taxYear,
      this.fraudContext(req),
    );
  }

  /** Create or amend SE cumulative period summary (2025-26+) */
  @Put(':id/businesses/:businessId/cumulative/:taxYear')
  @ApiOperation({ summary: 'Create or amend HMRC self-employment cumulative period summary' })
  async createOrAmendSeCumulativePeriodSummary(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
    @Param('taxYear') taxYear: string,
    @Body() dto: CreateSeCumulativeDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.createOrAmendSeCumulativePeriodSummary(
      tenantId,
      id,
      businessId,
      taxYear,
      dto,
      this.fraudContext(req),
    );
  }

  /** Retrieve one business income source from HMRC (Business Details v2.0) */
  @Get(':id/businesses/:businessId')
  @ApiOperation({ summary: 'Retrieve HMRC business details for a client business' })
  async getBusinessDetails(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('businessId') businessId: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getBusinessDetails(tenantId, id, businessId, this.fraudContext(req));
  }

  /** Income & expenditure obligations (Obligations MTD v3.0) */
  @Get(':id/obligations/income-and-expenditure')
  @ApiOperation({ summary: 'Retrieve HMRC quarterly obligations for a client business' })
  async getIncomeAndExpenditureObligations(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetIncomeExpenditureObligationsQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getIncomeAndExpenditureObligations(
      tenantId,
      id,
      query,
      this.fraudContext(req),
    );
  }

  /** Final declaration obligations (Obligations MTD v3.0 crystallisation) */
  @Get(':id/obligations/crystallisation')
  @ApiOperation({ summary: 'Retrieve HMRC final declaration obligations for a client' })
  async getCrystallisationObligations(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetCrystallisationObligationsQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getCrystallisationObligations(
      tenantId,
      id,
      query,
      this.fraudContext(req),
    );
  }

  /** SA Accounts balance and transactions (v4.0) */
  @Get(':id/liabilities/balance-and-transactions')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC SA balance and transactions for a client' })
  async getBalanceAndTransactions(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetBalanceAndTransactionsQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getBalanceAndTransactions(
      tenantId,
      id,
      query,
      this.fraudContext(req),
    );
  }

  /** SA Accounts payment history and allocations (v4.0) */
  @Get(':id/liabilities/payments-and-allocations')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'List HMRC SA payments and allocation details for a client' })
  async getPaymentsAndAllocations(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetPaymentsAndAllocationsQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getPaymentsAndAllocations(
      tenantId,
      id,
      query,
      this.fraudContext(req),
    );
  }

  /** SA Accounts charge history by transaction ID path (v4.0) */
  @Get(':id/liabilities/charges/by-transaction/:transactionId')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC SA charge history by transaction ID path' })
  async getChargeHistoryByTransactionId(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('transactionId') transactionId: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getChargeHistory(
      tenantId,
      id,
      'transaction-id',
      transactionId,
      this.fraudContext(req),
    );
  }

  /** SA Accounts charge history by charge reference (v4.0) */
  @Get(':id/liabilities/charges/by-reference/:chargeReference')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC SA charge history by charge reference' })
  async getChargeHistoryByChargeReference(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('chargeReference') chargeReference: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getChargeHistory(
      tenantId,
      id,
      'charge-reference',
      chargeReference,
      this.fraudContext(req),
    );
  }

  /** SA Accounts charge history by document / transaction ID (v4.0) */
  @Get(':id/liabilities/charges/:transactionId')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC SA charge history by document ID' })
  async getChargeHistoryByDocumentId(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('transactionId') transactionId: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getChargeHistory(
      tenantId,
      id,
      'document-id',
      transactionId,
      this.fraudContext(req),
    );
  }

  /** Coding Out Status — retrieve (register before :taxYear retrieve) */
  @Get(':id/liabilities/coding-out/:taxYear/status')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC coding out opt-in/opt-out status' })
  async getCodingOutStatus(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getCodingOutStatus(tenantId, id, taxYear, this.fraudContext(req));
  }

  /** Coding Out Status — opt out */
  @Post(':id/liabilities/coding-out/:taxYear/opt-out')
  @RequirePermission('canViewLiabilities')
  @HttpCode(200)
  @ApiOperation({ summary: 'Opt client out of HMRC coding out for a tax year' })
  async optOutOfCodingOut(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.optOutOfCodingOut(tenantId, id, taxYear, this.fraudContext(req));
  }

  /** Coding Out Status — opt in */
  @Post(':id/liabilities/coding-out/:taxYear/opt-in')
  @RequirePermission('canViewLiabilities')
  @HttpCode(200)
  @ApiOperation({ summary: 'Opt client in to HMRC coding out for a tax year' })
  async optInToCodingOut(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.optInToCodingOut(tenantId, id, taxYear, this.fraudContext(req));
  }

  /** Coding Out Underpayments and Debts — retrieve */
  @Get(':id/liabilities/coding-out/:taxYear')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC coding out underpayments and debts' })
  async getCodingOutUnderpayments(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getCodingOutUnderpayments(
      tenantId,
      id,
      taxYear,
      this.fraudContext(req),
    );
  }

  /** Coding Out Underpayments and Debts — create or amend */
  @Put(':id/liabilities/coding-out/:taxYear')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Create or amend HMRC coding out underpayments and debts' })
  async upsertCodingOutUnderpayments(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
    @Body() dto: UpsertCodingOutDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.upsertCodingOutUnderpayments(
      tenantId,
      id,
      taxYear,
      dto,
      this.fraudContext(req),
    );
  }

  /** Coding Out Underpayments and Debts — delete user-submitted amounts */
  @Delete(':id/liabilities/coding-out/:taxYear')
  @RequirePermission('canViewLiabilities')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete HMRC coding out underpayments and debts' })
  async deleteCodingOutUnderpayments(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('taxYear') taxYear: string,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.deleteCodingOutUnderpayments(
      tenantId,
      id,
      taxYear,
      this.fraudContext(req),
    );
  }

  /** ITSA Penalties — retrieve */
  @Get(':id/liabilities/penalties')
  @RequirePermission('canViewLiabilities')
  @ApiOperation({ summary: 'Retrieve HMRC ITSA penalties for a client' })
  async getItsaPenalties(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getItsaPenalties(tenantId, id, this.fraudContext(req));
  }

  /**
   * Aggregate Business Income Source Summary (BISS v3.0) for all businesses.
   * Returns YTD totalIncome, totalExpenses, netProfit, netLoss.
   */
  @Get(':id/income-summary')
  @ApiOperation({ summary: 'Retrieve aggregated YTD income summary (BISS v3.0) for a client' })
  async getIncomeSummary(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetIncomeSummaryQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getIncomeSummary(
      tenantId,
      id,
      query.taxYear,
      this.fraudContext(req),
    );
  }

  /**
   * YTD (BISS) + per-quarter / cumulative period summaries
   * from Self-Employment Business and Property Business APIs.
   */
  @Get(':id/submitted-figures')
  @ApiOperation({
    summary:
      'Retrieve YTD + submitted period figures (BISS + Self-Employment / Property period summaries)',
  })
  async getSubmittedFigures(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Query() query: GetIncomeSummaryQueryDto,
  ) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.getSubmittedFigures(
      tenantId,
      id,
      query.taxYear,
      this.fraudContext(req),
    );
  }

  /** Verify agent–client relationship with HMRC (POST /agents/{arn}/relationships) */
  @Get(':id/relationship-status')
  @ApiOperation({ summary: 'Verify HMRC agent–client relationship is active' })
  async checkRelationshipStatus(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.checkRelationshipStatus(tenantId, id, this.fraudContext(req));
  }

  /** Send a message to the client's portal */
  @Post(':id/portal-message')
  @RequirePermission('canChase')
  @ApiOperation({ summary: 'Send a message to the client portal' })
  async sendPortalMessage(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: SendPortalMessageDto,
  ) {
    const { tenantId, userId } = req.user as RequestUser;
    return this.portalService.sendMessage(tenantId, id, dto, userId);
  }

  /** List portal chat history for a client (agent view) */
  @Get(':id/portal-messages')
  @ApiOperation({ summary: 'List portal chat history for a client' })
  async listPortalMessages(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    await this.clientsService.findOne(tenantId, id, req.user as RequestUser);
    const messages = await this.portalService.getMessagesForAgent(tenantId, id);
    await this.portalService.markClientMessagesRead(tenantId, id);
    return messages;
  }

  /** Resend portal setup invite email */
  @Post(':id/portal-invite')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Resend client portal setup invite' })
  async resendPortalInvite(@Request() req: ExpressRequest, @Param('id') id: string) {
    const actor = req.user as RequestUser;
    const client = await this.clientsService.findOne(actor.tenantId, id, actor);
    await this.portalService.createAndInvite(
      actor.tenantId,
      id,
      client.email,
      client.name,
      actor.userId,
    );
    return { message: 'Portal invite resent' };
  }

  /** Remove portal access (or delete portal-only customer) */
  @Delete(':id/portal-access')
  @RequirePermission('canAddClients')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a customer’s portal access' })
  async removePortalAccess(@Request() req: ExpressRequest, @Param('id') id: string) {
    const actor = req.user as RequestUser;
    return this.clientsService.removePortalCustomer(actor.tenantId, id, actor);
  }

  /** Generate a short-lived preview token for the agent to view the client portal */
  @Post(':id/portal-preview-token')
  @ApiOperation({ summary: 'Generate agent preview token for client portal' })
  async generatePortalPreviewToken(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    const token = await this.portalService.generatePreviewToken(tenantId, id);
    return { previewToken: token };
  }

  /** Agent — list files uploaded by a client via the portal */
  @Get(':id/portal-files')
  @ApiOperation({ summary: 'List files the client uploaded to their portal' })
  async getPortalFiles(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.portalService.getFilesForAgent(tenantId, id);
  }

  /** Agent — download a file uploaded by a client */
  @Get(':id/portal-files/:fileId/download')
  @ApiOperation({ summary: 'Download a file the client uploaded to their portal' })
  async downloadPortalFile(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @Res() res: ExpressResponse,
  ) {
    const { tenantId } = req.user as RequestUser;
    const record = await this.portalService.getFileRecordForAgent(tenantId, id, fileId);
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

  // ── Client Notes ─────────────────────────────────────────────────────────────

  @Get(':id/notes')
  @RequirePermission('canViewNotes')
  @ApiOperation({ summary: 'List notes for a client' })
  async getNotes(@Request() req: ExpressRequest, @Param('id') id: string) {
    const actor = req.user as RequestUser;
    return this.clientsService.getNotes(actor.tenantId, id, actor);
  }

  @Post(':id/notes')
  @RequirePermission('canViewNotes')
  @ApiOperation({ summary: 'Create a note for a client' })
  async createNote(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() body: { text: string },
  ) {
    const actor = req.user as RequestUser;
    const authorName = actor.email;
    return this.clientsService.createNote(actor.tenantId, id, body.text, authorName, actor);
  }

  @Patch(':id/notes/:noteId')
  @RequirePermission('canViewNotes')
  @ApiOperation({ summary: 'Update a client note (text or isPinned)' })
  async updateNote(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Body() body: { text?: string; isPinned?: boolean },
  ) {
    const actor = req.user as RequestUser;
    return this.clientsService.updateNote(actor.tenantId, id, noteId, body, actor);
  }

  @Delete(':id/notes/:noteId')
  @HttpCode(204)
  @RequirePermission('canViewNotes')
  @ApiOperation({ summary: 'Delete a client note' })
  async deleteNote(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Param('noteId') noteId: string,
  ) {
    const actor = req.user as RequestUser;
    await this.clientsService.deleteNote(actor.tenantId, id, noteId, actor);
  }

  /** Sandbox only — simulate client accepting invitation (Postman step 9) */
  @Post(':id/accept-invitation-sandbox')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Accept HMRC invitation in sandbox (test-support API)' })
  async acceptInvitationSandbox(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.acceptInvitationSandbox(tenantId, id, this.fraudContext(req));
  }

  /** Sandbox only — create a UK property income source via SA Test Support */
  @Post(':id/sandbox/uk-property-business')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Create a sandbox UK property test business for a client' })
  async createUkPropertyTestBusiness(@Request() req: ExpressRequest, @Param('id') id: string) {
    const { tenantId } = req.user as RequestUser;
    return this.clientsService.createUkPropertyTestBusiness(tenantId, id, this.fraudContext(req));
  }

  /** Bulk CSV import — validates all rows first; creates clients + sends invitations only if clean */
  @Post('import')
  @RequirePermission('canAddClients')
  @ApiOperation({ summary: 'Bulk import clients from a CSV file' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB max
      fileFilter: (_req, file, cb) => {
        if (!file.originalname.match(/\.(csv|txt)$/i)) {
          return cb(new BadRequestException('Only .csv files are accepted'), false);
        }
        cb(null, true);
      },
    }),
  )
  async bulkImport(@Request() req: ExpressRequest, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded. Please attach a CSV file.');
    const { tenantId, email } = req.user as RequestUser;
    return this.clientsService.bulkImport(tenantId, email, file.buffer, this.fraudContext(req));
  }
}
