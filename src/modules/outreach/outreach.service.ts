import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, LessThanOrEqual, Like, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  BlockReason,
  ProspectStatus,
  SuppressionValueType,
  TaskStatus,
  TaskType,
  TouchChannel,
  TouchDirection,
  TouchEventType,
} from './outreach.enums';
import { Campaign } from './entities/campaign.entity';
import { Contact } from './entities/contact.entity';
import { Firm } from './entities/firm.entity';
import { Sequence } from './entities/sequence.entity';
import { SequenceStep } from './entities/sequence-step.entity';
import { Suppression } from './entities/suppression.entity';
import { Task } from './entities/task.entity';
import { Template } from './entities/template.entity';
import { Touchpoint } from './entities/touchpoint.entity';
import {
  AssignSequenceDto,
  ContactsQueryDto,
  CreateCampaignDto,
  CreateContactDto,
  CreateFirmDto,
  CreateSequenceDto,
  CreateSequenceStepDto,
  CreateSuppressionDto,
  CreateTemplateDto,
  CreateTouchpointDto,
  PaginationQueryDto,
  SuppressionsQueryDto,
  UpdateContactDto,
  UpdateFirmDto,
  UpdateSequenceDto,
  UpdateSuppressionDto,
  UpdateTaskDto,
  UpdateTemplateDto,
} from './dto/outreach.dto';

function pageMeta(total: number, page: number, limit: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

@Injectable()
export class OutreachService {
  private readonly logger = new Logger(OutreachService.name);

  constructor(
    @InjectRepository(Firm) private readonly firms: Repository<Firm>,
    @InjectRepository(Contact) private readonly contacts: Repository<Contact>,
    @InjectRepository(Touchpoint)
    private readonly touchpoints: Repository<Touchpoint>,
    @InjectRepository(Template)
    private readonly templates: Repository<Template>,
    @InjectRepository(Sequence)
    private readonly sequences: Repository<Sequence>,
    @InjectRepository(SequenceStep)
    private readonly steps: Repository<SequenceStep>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(Suppression)
    private readonly suppressions: Repository<Suppression>,
    @InjectRepository(Campaign)
    private readonly campaigns: Repository<Campaign>,
  ) {}

  // ---- Firms ----
  async listFirms(q: PaginationQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: FindOptionsWhere<Firm>[] | FindOptionsWhere<Firm> = q.search
      ? [{ name: Like(`%${q.search}%`) }, { domain: Like(`%${q.search}%`) }]
      : {};
    const [items, total] = await this.firms.findAndCount({
      where,
      order: { updatedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, ...pageMeta(total, page, limit) };
  }

  async findFirmOrFail(id: string) {
    const firm = await this.firms.findOne({ where: { id } });
    if (!firm) throw new NotFoundException('Firm not found');
    return firm;
  }

  async getFirm(id: string) {
    const firm = await this.findFirmOrFail(id);
    const contacts = await this.contacts.find({
      where: { firmId: id },
      order: { updatedAt: 'DESC' },
      take: 50,
    });
    return { ...firm, contacts };
  }

  createFirm(dto: CreateFirmDto) {
    const firm = this.firms.create({
      name: dto.name,
      domain: dto.domain,
      website: dto.website,
      notes: dto.notes,
    });
    return this.firms.save(firm);
  }

  async updateFirm(id: string, dto: UpdateFirmDto) {
    const firm = await this.findFirmOrFail(id);
    Object.assign(firm, dto);
    return this.firms.save(firm);
  }

  // ---- Contacts ----
  async listContacts(q: ContactsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const qb = this.contacts
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.firm', 'firm')
      .orderBy('c.updatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    if (q.firmId) qb.andWhere('c.firm_id = :firmId', { firmId: q.firmId });
    if (q.status) qb.andWhere('c.status = :status', { status: q.status });
    if (q.search) {
      qb.andWhere(
        '(c.email LIKE :s OR c.first_name LIKE :s OR c.last_name LIKE :s OR c.recipient_id LIKE :s)',
        { s: `%${q.search}%` },
      );
    }
    const [items, total] = await qb.getManyAndCount();
    return { items, ...pageMeta(total, page, limit) };
  }

  async getContact(id: string) {
    const contact = await this.contacts.findOne({
      where: { id },
      relations: ['firm', 'currentSequence'],
    });
    if (!contact) throw new NotFoundException('Contact not found');
    const touchpoints = await this.touchpoints.find({
      where: { contactId: id },
      order: { occurredAt: 'DESC' },
      take: 100,
    });
    const openTasks = await this.tasks.find({
      where: { contactId: id, status: TaskStatus.OPEN },
      order: { dueAt: 'ASC' },
    });
    return { ...contact, touchpoints, openTasks };
  }

  async createContact(dto: CreateContactDto) {
    const firm = await this.firms.findOne({ where: { id: dto.firmId } });
    if (!firm) throw new NotFoundException('Firm not found');
    const recipientId = dto.recipientId?.trim() || randomUUID();
    const existingEmail = await this.contacts.findOne({
      where: { email: dto.email.toLowerCase() },
    });
    if (existingEmail) {
      throw new BadRequestException('Email already exists on another contact');
    }
    const contact = this.contacts.create({
      firmId: dto.firmId,
      email: dto.email.toLowerCase(),
      recipientId,
      firstName: dto.firstName,
      lastName: dto.lastName,
      salutation: dto.salutation || (dto.firstName ? `Hi ${dto.firstName},` : 'Hello,'),
      currentSequenceId: dto.currentSequenceId,
      status: ProspectStatus.NEW,
      sendHeld: true,
    });
    return this.contacts.save(contact);
  }

  async updateContact(id: string, dto: UpdateContactDto) {
    const contact = await this.contacts.findOne({ where: { id } });
    if (!contact) throw new NotFoundException('Contact not found');
    Object.assign(contact, dto);
    return this.contacts.save(contact);
  }

  // ---- Touchpoints ----
  async createTouchpoint(dto: CreateTouchpointDto) {
    if (!dto.contactId && !dto.firmId) {
      throw new BadRequestException('contactId or firmId is required');
    }
    if (dto.contactId) {
      const c = await this.contacts.findOne({ where: { id: dto.contactId } });
      if (!c) throw new NotFoundException('Contact not found');
    }
    const now = new Date();
    const touch = this.touchpoints.create({
      contactId: dto.contactId,
      firmId: dto.firmId,
      occurredAt: now,
      channel: dto.channel,
      direction: dto.direction,
      eventType: dto.eventType,
      summary: dto.summary,
      responseCategory: dto.responseCategory,
      templateId: dto.templateId,
      sequenceId: dto.sequenceId,
      stepNumber: dto.stepNumber,
      campaignId: dto.campaignId,
      externalIdsJson: dto.externalIdsJson,
      loggedAt: now,
    });
    return this.touchpoints.save(touch);
  }

  // ---- Templates ----
  async listTemplates(q: PaginationQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where = q.search
      ? [{ handbookCode: Like(`%${q.search}%`) }, { name: Like(`%${q.search}%`) }]
      : {};
    const [items, total] = await this.templates.findAndCount({
      where,
      order: { handbookCode: 'ASC', version: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, ...pageMeta(total, page, limit) };
  }

  async getTemplate(id: string) {
    const row = await this.templates.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Template not found');
    return row;
  }

  createTemplate(dto: CreateTemplateDto) {
    const row = this.templates.create({
      handbookCode: dto.handbookCode,
      version: dto.version || '1.0',
      name: dto.name,
      channel: dto.channel,
      subject: dto.subject,
      body: dto.body,
      linkAsset: dto.linkAsset,
    });
    return this.templates.save(row);
  }

  async updateTemplate(id: string, dto: UpdateTemplateDto) {
    const row = await this.getTemplate(id);
    Object.assign(row, dto);
    return this.templates.save(row);
  }

  // ---- Sequences ----
  async listSequences() {
    return this.sequences.find({
      relations: ['steps'],
      order: { code: 'ASC' },
    });
  }

  async getSequence(id: string) {
    const seq = await this.sequences.findOne({
      where: { id },
      relations: ['steps', 'steps.template'],
    });
    if (!seq) throw new NotFoundException('Sequence not found');
    seq.steps = (seq.steps || []).sort((a, b) => a.stepNumber - b.stepNumber);
    return seq;
  }

  createSequence(dto: CreateSequenceDto) {
    const seq = this.sequences.create({ ...dto });
    return this.sequences.save(seq);
  }

  async updateSequence(id: string, dto: UpdateSequenceDto) {
    const seq = await this.sequences.findOne({ where: { id } });
    if (!seq) throw new NotFoundException('Sequence not found');
    Object.assign(seq, dto);
    return this.sequences.save(seq);
  }

  async addSequenceStep(sequenceId: string, dto: CreateSequenceStepDto) {
    await this.getSequence(sequenceId);
    const tpl = await this.templates.findOne({ where: { id: dto.templateId } });
    if (!tpl) throw new NotFoundException('Template not found');
    const step = this.steps.create({ sequenceId, ...dto });
    return this.steps.save(step);
  }

  async assignSequence(contactId: string, dto: AssignSequenceDto) {
    const contact = await this.contacts.findOne({ where: { id: contactId } });
    if (!contact) throw new NotFoundException('Contact not found');
    const seq = await this.getSequence(dto.sequenceId);
    const first = (seq.steps || []).sort((a, b) => a.stepNumber - b.stepNumber)[0];
    contact.currentSequenceId = seq.id;
    contact.currentStep = first?.stepNumber ?? 1;
    contact.status = ProspectStatus.READY;
    contact.sendHeld = true;
    return this.contacts.save(contact);
  }

  /**
   * Basic advance: if held or suppressed, log send_blocked and refuse.
   * Otherwise move to next step (or unresponsive at end).
   */
  async advanceStep(contactId: string) {
    const contact = await this.contacts.findOne({ where: { id: contactId } });
    if (!contact) throw new NotFoundException('Contact not found');
    if (!contact.currentSequenceId) {
      throw new BadRequestException('Contact is not on a sequence');
    }

    const blocked = await this.checkSendBlocked(contact);
    if (blocked) {
      const detail = await this.describeBlock(contact, blocked);
      await this.createTouchpoint({
        contactId: contact.id,
        firmId: contact.firmId,
        channel: TouchChannel.SYSTEM,
        direction: TouchDirection.SYSTEM,
        eventType: TouchEventType.SEND_BLOCKED,
        summary: `Send blocked: ${detail}`,
        sequenceId: contact.currentSequenceId,
        stepNumber: contact.currentStep ?? undefined,
      });
      return { ok: false, blocked, detail, contact };
    }

    const seq = await this.getSequence(contact.currentSequenceId);
    const ordered = (seq.steps || []).sort((a, b) => a.stepNumber - b.stepNumber);
    const current = contact.currentStep ?? ordered[0]?.stepNumber ?? 1;
    const idx = ordered.findIndex((s) => s.stepNumber === current);
    const step = idx >= 0 ? ordered[idx] : ordered[0];
    if (!step) throw new BadRequestException('Sequence has no steps');

    await this.createTouchpoint({
      contactId: contact.id,
      firmId: contact.firmId,
      channel: TouchChannel.EMAIL_COLD,
      direction: TouchDirection.OUTBOUND,
      eventType: TouchEventType.SENT,
      summary: `Advanced/sent step ${step.stepNumber} (${step.template?.handbookCode || step.templateId})`,
      sequenceId: seq.id,
      stepNumber: step.stepNumber,
      templateId: step.templateId,
    });

    contact.status = ProspectStatus.IN_SEQUENCE;
    const next = ordered[idx + 1];
    if (next) {
      contact.currentStep = next.stepNumber;
      await this.contacts.save(contact);
      return { ok: true, completed: false, contact, nextStep: next.stepNumber };
    }

    contact.currentStep = undefined;
    contact.currentSequenceId = undefined;
    contact.status = ProspectStatus.UNRESPONSIVE;
    await this.contacts.save(contact);
    return { ok: true, completed: true, contact };
  }

  async stopSequence(contactId: string, reason?: string) {
    const contact = await this.contacts.findOne({ where: { id: contactId } });
    if (!contact) throw new NotFoundException('Contact not found');
    const seqId = contact.currentSequenceId;
    contact.currentSequenceId = undefined;
    contact.currentStep = undefined;
    contact.status = ProspectStatus.PARKED;
    await this.contacts.save(contact);
    await this.createTouchpoint({
      contactId: contact.id,
      firmId: contact.firmId,
      channel: TouchChannel.SYSTEM,
      direction: TouchDirection.SYSTEM,
      eventType: TouchEventType.NOTE,
      summary: reason || 'Sequence stopped',
      sequenceId: seqId || undefined,
    });
    return contact;
  }

  async releaseContact(contactId: string) {
    const contact = await this.contacts.findOne({ where: { id: contactId } });
    if (!contact) throw new NotFoundException('Contact not found');
    const blocked = await this.checkSendBlocked(contact, { ignoreHold: true });
    if (blocked === BlockReason.SUPPRESSED || blocked === BlockReason.DO_NOT_CONTACT) {
      const detail = await this.describeBlock(contact, blocked);
      await this.createTouchpoint({
        contactId: contact.id,
        firmId: contact.firmId,
        channel: TouchChannel.SYSTEM,
        direction: TouchDirection.SYSTEM,
        eventType: TouchEventType.SEND_BLOCKED,
        summary: `Release blocked: ${detail}`,
        sequenceId: contact.currentSequenceId || undefined,
        stepNumber: contact.currentStep ?? undefined,
      });
      throw new BadRequestException(`Cannot release: ${detail}`);
    }
    contact.sendHeld = false;
    if (contact.status === ProspectStatus.NEW) {
      contact.status = ProspectStatus.READY;
    }
    return this.contacts.save(contact);
  }

  private async checkSendBlocked(
    contact: Contact,
    opts?: { ignoreHold?: boolean },
  ): Promise<BlockReason | null> {
    if (contact.doNotContact) return BlockReason.DO_NOT_CONTACT;
    if (!opts?.ignoreHold && contact.sendHeld) return BlockReason.OTHER; // held
    const hit = await this.findSuppressionHit(contact);
    if (hit) return BlockReason.SUPPRESSED;
    return null;
  }

  private async findSuppressionHit(contact: Contact): Promise<Suppression | null> {
    const email = contact.email.toLowerCase();
    const domain = email.includes('@') ? email.split('@')[1] : '';
    const where: FindOptionsWhere<Suppression>[] = [
      { value: email, valueType: SuppressionValueType.EMAIL },
    ];
    if (domain) {
      where.push({ value: domain, valueType: SuppressionValueType.DOMAIN });
    }
    return this.suppressions.findOne({ where });
  }

  private async describeBlock(contact: Contact, reason: BlockReason): Promise<string> {
    if (reason === BlockReason.DO_NOT_CONTACT) {
      return 'do_not_contact (contact flagged)';
    }
    if (reason === BlockReason.SUPPRESSED) {
      const hit = await this.findSuppressionHit(contact);
      if (hit) {
        return `suppressed (${hit.valueType}=${hit.value}, reason=${hit.reason})`;
      }
      return 'suppressed';
    }
    if (reason === BlockReason.OTHER) return 'send_held';
    return reason;
  }

  // ---- Tasks / today queue ----
  /**
   * Open tasks due through end of "today" in OUTREACH_QUEUE_TZ (default Europe/London),
   * plus a 36h skew horizon so same-calendar-day demos still show when the server
   * UTC date lags the operator (e.g. late evening UK / early morning PK).
   */
  async todayQueue() {
    const end = this.getTodayQueueCutoff();
    const items = await this.tasks.find({
      where: {
        status: TaskStatus.OPEN,
        dueAt: LessThanOrEqual(end),
      },
      relations: ['contact', 'contact.firm', 'suggestedTemplate'],
      order: { priority: 'ASC', dueAt: 'ASC' },
      take: 200,
    });
    return {
      items,
      asOf: new Date().toISOString(),
      cutoff: end.toISOString(),
      timeZone: (process.env.OUTREACH_QUEUE_TZ || 'Europe/London').trim(),
    };
  }

  private getTodayQueueCutoff(now = new Date()): Date {
    const timeZone = (process.env.OUTREACH_QUEUE_TZ || 'Europe/London').trim();
    const endToday = this.endOfDayInTimeZone(now, timeZone);
    const skewHorizon = new Date(now.getTime() + 36 * 60 * 60 * 1000);
    return endToday.getTime() >= skewHorizon.getTime() ? endToday : skewHorizon;
  }

  /** Last millisecond of the calendar date of `now` in `timeZone`, as a UTC Date. */
  private endOfDayInTimeZone(now: Date, timeZone: string): Date {
    const dateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const today = dateFmt.format(now); // YYYY-MM-DD

    // Search a window around the UTC midnight of that civil date for the last
    // instant that still formats as `today` in the target zone.
    const utcMidnight = Date.parse(`${today}T00:00:00.000Z`);
    let lo = utcMidnight - 14 * 60 * 60 * 1000;
    let hi = utcMidnight + 36 * 60 * 60 * 1000;
    let best = lo;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (dateFmt.format(new Date(mid)) <= today) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    // Snap to end of that millisecond window (already an instant on `today`)
    return new Date(best);
  }

  async updateTask(id: string, dto: UpdateTaskDto) {
    const task = await this.tasks.findOne({ where: { id } });
    if (!task) throw new NotFoundException('Task not found');
    Object.assign(task, dto);
    return this.tasks.save(task);
  }

  async createFollowUpTask(contactId: string, dueAt: Date, type = TaskStatus.OPEN) {
    void type;
    const contact = await this.contacts.findOne({ where: { id: contactId } });
    if (!contact) throw new NotFoundException('Contact not found');
    const task = this.tasks.create({
      contactId,
      type: 'follow_up' as never,
      dueAt,
      priority: 3,
      status: TaskStatus.OPEN,
    });
    return this.tasks.save(task);
  }

  // ---- Suppressions ----
  async listSuppressions(q: SuppressionsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const qb = this.suppressions
      .createQueryBuilder('s')
      .orderBy('s.added_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    if (q.valueType) qb.andWhere('s.value_type = :vt', { vt: q.valueType });
    if (q.search) qb.andWhere('s.value LIKE :s', { s: `%${q.search}%` });
    const [items, total] = await qb.getManyAndCount();
    return { items, ...pageMeta(total, page, limit) };
  }

  async createSuppression(dto: CreateSuppressionDto) {
    const value = dto.value.trim().toLowerCase();
    const existing = await this.suppressions.findOne({
      where: { value, valueType: dto.valueType },
    });
    if (existing) return existing;
    const row = this.suppressions.create({
      value,
      valueType: dto.valueType,
      reason: dto.reason,
      scope: dto.scope,
      notes: dto.notes,
      addedAt: new Date(),
    });
    return this.suppressions.save(row);
  }

  async updateSuppression(id: string, dto: UpdateSuppressionDto) {
    const row = await this.suppressions.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Suppression not found');
    if (dto.reason !== undefined) row.reason = dto.reason;
    if (dto.scope !== undefined) row.scope = dto.scope;
    if (dto.notes !== undefined) row.notes = dto.notes;
    return this.suppressions.save(row);
  }

  async deleteSuppression(id: string) {
    const row = await this.suppressions.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Suppression not found');
    await this.suppressions.softRemove(row);
    return { ok: true };
  }

  // ---- Campaigns ----
  async listCampaigns() {
    const items = await this.campaigns.find({
      relations: ['sequence'],
      order: { updatedAt: 'DESC' },
    });
    return { items };
  }

  async getCampaignStats(id: string) {
    const campaign = await this.campaigns.findOne({
      where: { id },
      relations: ['sequence'],
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    const rows = await this.touchpoints
      .createQueryBuilder('t')
      .select('t.event_type', 'eventType')
      .addSelect('COUNT(*)', 'count')
      .where('t.campaign_id = :id', { id })
      .groupBy('t.event_type')
      .getRawMany<{ eventType: string; count: string }>();
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.eventType] = Number(r.count);
    return {
      campaign,
      stats: {
        sent: counts[TouchEventType.SENT] || 0,
        delivered: counts[TouchEventType.DELIVERED] || 0,
        bounced:
          (counts[TouchEventType.BOUNCED_HARD] || 0) + (counts[TouchEventType.BOUNCED_SOFT] || 0),
        clicked: counts[TouchEventType.CLICKED] || 0,
        replied: counts[TouchEventType.REPLIED] || 0,
        blocked: counts[TouchEventType.SEND_BLOCKED] || 0,
      },
    };
  }

  createCampaign(dto: CreateCampaignDto) {
    const row = this.campaigns.create({
      name: dto.name,
      sequenceId: dto.sequenceId,
      waveNumber: dto.waveNumber ?? 1,
      utmCampaign: dto.utmCampaign,
      releaseHeld: true,
    });
    return this.campaigns.save(row);
  }

  async releaseCampaign(id: string) {
    const campaign = await this.campaigns.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException('Campaign not found');
    campaign.releaseHeld = false;
    await this.campaigns.save(campaign);

    const onSequence = await this.contacts.find({
      where: { currentSequenceId: campaign.sequenceId },
    });
    const blocked: Array<{ contactId: string; email: string; detail: string }> = [];
    for (const contact of onSequence) {
      const reason = await this.checkSendBlocked(contact, { ignoreHold: true });
      if (reason === BlockReason.SUPPRESSED || reason === BlockReason.DO_NOT_CONTACT) {
        const detail = await this.describeBlock(contact, reason);
        blocked.push({ contactId: contact.id, email: contact.email, detail });
        await this.createTouchpoint({
          contactId: contact.id,
          firmId: contact.firmId,
          channel: TouchChannel.SYSTEM,
          direction: TouchDirection.SYSTEM,
          eventType: TouchEventType.SEND_BLOCKED,
          summary: `Campaign release blocked: ${detail}`,
          sequenceId: contact.currentSequenceId || undefined,
          stepNumber: contact.currentStep ?? undefined,
          campaignId: campaign.id,
        });
      }
    }

    return {
      campaign,
      blockedCount: blocked.length,
      blocked,
      note:
        blocked.length > 0
          ? 'Wave released, but some contacts on this sequence are suppressed/DNC and must not be sent.'
          : 'Wave released. Per-contact send holds still apply until each contact is released.',
    };
  }

  /**
   * Cal.com webhook:
   * Step 1 — receive + verify (controller)
   * Step 2 — match contact, write demo touchpoint, update status / stop cold sequence
   * Step 3 — create prospect if unknown; open prepare_demo task on booking
   */
  async handleCalcomWebhook(body: unknown) {
    const parsed = this.parseCalcomPayload(body);
    const { triggerEvent, email, startTime, uid, attendeeName, title, guests } = parsed;

    this.logger.log(
      `Cal.com webhook: ${triggerEvent} email=${email || 'n/a'} guests=${guests.length} uid=${uid || 'n/a'} start=${startTime || 'n/a'}`,
    );

    const eventType = this.mapCalcomTrigger(triggerEvent);
    if (!eventType) {
      return {
        received: true,
        triggerEvent,
        email,
        guests,
        startTime,
        uid,
        handled: false,
        note: `Ignored trigger ${triggerEvent}`,
      };
    }

    if (!email) {
      return {
        received: true,
        triggerEvent,
        email: null,
        guests,
        startTime,
        uid,
        handled: false,
        note: 'No attendee email in payload',
      };
    }

    let contact = await this.contacts.findOne({ where: { email } });
    let createdContact = false;
    if (!contact && eventType === TouchEventType.DEMO_BOOKED) {
      contact = await this.createContactFromCalcomBooking(email, attendeeName);
      createdContact = true;
    }

    if (!contact) {
      return {
        received: true,
        triggerEvent,
        email,
        guests,
        startTime,
        uid,
        handled: false,
        note: 'No matching outreach contact (create only on BOOKING_CREATED)',
      };
    }

    const when = startTime ? ` at ${startTime}` : '';
    const guestPart =
      guests.length > 0
        ? `guests: ${guests.map((g) => (g.name ? `${g.name} <${g.email}>` : g.email)).join(', ')}`
        : null;
    const summary = this.truncateSummary(
      [
        `Cal.com ${eventType.replace(/_/g, ' ')}${when}`,
        title ? `(${title})` : null,
        guestPart,
        uid ? `uid=${uid}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    );

    const externalIdsJson: Record<string, string> = {};
    if (uid) externalIdsJson.calcom_uid = uid;
    externalIdsJson.booker_email = email;
    if (guests.length > 0) {
      externalIdsJson.guest_emails = guests.map((g) => g.email).join(',');
    }

    const touch = await this.createTouchpoint({
      contactId: contact.id,
      firmId: contact.firmId,
      channel: TouchChannel.CALENDLY,
      direction: TouchDirection.INBOUND,
      eventType,
      summary,
      sequenceId: contact.currentSequenceId || undefined,
      stepNumber: contact.currentStep ?? undefined,
      externalIdsJson,
    });

    // Mirror a short note onto existing guest prospects (do not auto-create them).
    const guestTouchpointIds: string[] = [];
    for (const guest of guests) {
      const guestContact = await this.contacts.findOne({ where: { email: guest.email } });
      if (!guestContact || guestContact.id === contact.id) continue;
      const guestSummary = this.truncateSummary(
        [
          `Cal.com guest on ${eventType.replace(/_/g, ' ')}`,
          `booker ${email}`,
          startTime ? `at ${startTime}` : null,
          title ? `(${title})` : null,
          uid ? `uid=${uid}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      );
      const guestTouch = await this.createTouchpoint({
        contactId: guestContact.id,
        firmId: guestContact.firmId,
        channel: TouchChannel.CALENDLY,
        direction: TouchDirection.INBOUND,
        eventType: TouchEventType.NOTE,
        summary: guestSummary,
        externalIdsJson: {
          ...(uid ? { calcom_uid: uid } : {}),
          booker_email: email,
          guest_role: 'additional_guest',
        },
      });
      guestTouchpointIds.push(guestTouch.id);
    }

    if (eventType === TouchEventType.DEMO_BOOKED) {
      contact.status = ProspectStatus.IN_CONVERSATION;
      if (contact.currentSequenceId) {
        const seqId = contact.currentSequenceId;
        contact.currentSequenceId = undefined;
        contact.currentStep = undefined;
        await this.contacts.save(contact);
        await this.createTouchpoint({
          contactId: contact.id,
          firmId: contact.firmId,
          channel: TouchChannel.SYSTEM,
          direction: TouchDirection.SYSTEM,
          eventType: TouchEventType.NOTE,
          summary: 'Cold/trial sequence stopped after Cal.com demo booked',
          sequenceId: seqId,
        });
      } else {
        await this.contacts.save(contact);
      }

      let dueAt = startTime ? new Date(startTime) : new Date();
      if (Number.isNaN(dueAt.getTime())) dueAt = new Date();
      const existingTask = await this.tasks.findOne({
        where: {
          contactId: contact.id,
          type: TaskType.PREPARE_DEMO,
          status: TaskStatus.OPEN,
        },
      });
      if (!existingTask) {
        await this.tasks.save(
          this.tasks.create({
            contactId: contact.id,
            type: TaskType.PREPARE_DEMO,
            dueAt,
            priority: 2,
            status: TaskStatus.OPEN,
            generatedByRule: 'calcom_booking_created',
          }),
        );
      }
    } else if (eventType === TouchEventType.DEMO_CANCELLED) {
      if (contact.status === ProspectStatus.IN_CONVERSATION) {
        contact.status = ProspectStatus.ENGAGED;
        await this.contacts.save(contact);
      }
      const openDemoTasks = await this.tasks.find({
        where: {
          contactId: contact.id,
          type: TaskType.PREPARE_DEMO,
          status: TaskStatus.OPEN,
        },
      });
      for (const t of openDemoTasks) {
        t.status = TaskStatus.SKIPPED;
        t.skipReason = 'Demo cancelled in Cal.com';
        await this.tasks.save(t);
      }
    } else if (eventType === TouchEventType.DEMO_RESCHEDULED) {
      contact.status = ProspectStatus.IN_CONVERSATION;
      await this.contacts.save(contact);
      const openDemoTasks = await this.tasks.find({
        where: {
          contactId: contact.id,
          type: TaskType.PREPARE_DEMO,
          status: TaskStatus.OPEN,
        },
      });
      const dueAt = startTime ? new Date(startTime) : new Date();
      if (!Number.isNaN(dueAt.getTime())) {
        if (openDemoTasks.length === 0) {
          await this.tasks.save(
            this.tasks.create({
              contactId: contact.id,
              type: TaskType.PREPARE_DEMO,
              dueAt,
              priority: 2,
              status: TaskStatus.OPEN,
              generatedByRule: 'calcom_booking_rescheduled',
            }),
          );
        } else {
          for (const t of openDemoTasks) {
            t.dueAt = dueAt;
            await this.tasks.save(t);
          }
        }
      }
    }

    return {
      received: true,
      triggerEvent,
      email,
      guests: guests.map((g) => g.email),
      startTime,
      uid,
      handled: true,
      createdContact,
      contactId: contact.id,
      touchpointId: touch.id,
      guestTouchpointIds,
      eventType,
    };
  }

  private truncateSummary(text: string, max = 512): string {
    if (text.length <= max) return text;
    return `${text.slice(0, max - 1)}…`;
  }

  private parseCalcomPayload(body: unknown): {
    triggerEvent: string;
    email: string | null;
    startTime: string | null;
    uid: string | null;
    attendeeName: string | null;
    title: string | null;
    guests: Array<{ email: string; name: string | null }>;
  } {
    const root = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const triggerEvent = typeof root.triggerEvent === 'string' ? root.triggerEvent : 'UNKNOWN';
    const payload =
      root.payload && typeof root.payload === 'object'
        ? (root.payload as Record<string, unknown>)
        : root;

    const attendees = Array.isArray(payload.attendees) ? payload.attendees : [];
    const firstAttendee =
      attendees[0] && typeof attendees[0] === 'object'
        ? (attendees[0] as Record<string, unknown>)
        : null;

    let email: string | undefined =
      typeof firstAttendee?.email === 'string' ? firstAttendee.email : undefined;
    if (!email && payload.responses && typeof payload.responses === 'object') {
      const responses = payload.responses as Record<string, unknown>;
      const emailField = responses.email;
      if (typeof emailField === 'string') email = emailField;
      else if (emailField && typeof emailField === 'object') {
        const value = (emailField as Record<string, unknown>).value;
        if (typeof value === 'string') email = value;
      }
    }

    let attendeeName: string | null =
      typeof firstAttendee?.name === 'string' ? firstAttendee.name : null;
    if (!attendeeName && payload.responses && typeof payload.responses === 'object') {
      const nameField = (payload.responses as Record<string, unknown>).name;
      if (typeof nameField === 'string') attendeeName = nameField;
      else if (nameField && typeof nameField === 'object') {
        const value = (nameField as Record<string, unknown>).value;
        if (typeof value === 'string') attendeeName = value;
      }
    }

    const organizer =
      payload.organizer && typeof payload.organizer === 'object'
        ? (payload.organizer as Record<string, unknown>)
        : null;
    const organizerEmail =
      typeof organizer?.email === 'string' ? organizer.email.toLowerCase().trim() : null;

    const bookerEmail = email ? email.toLowerCase().trim() : null;
    const guestMap = new Map<string, { email: string; name: string | null }>();

    const addGuest = (rawEmail: unknown, rawName?: unknown) => {
      if (typeof rawEmail !== 'string') return;
      const normalized = rawEmail.toLowerCase().trim();
      if (!normalized || !normalized.includes('@')) return;
      if (bookerEmail && normalized === bookerEmail) return;
      if (organizerEmail && normalized === organizerEmail) return;
      if (guestMap.has(normalized)) return;
      const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : null;
      guestMap.set(normalized, { email: normalized, name });
    };

    for (let i = 0; i < attendees.length; i++) {
      const row = attendees[i];
      if (!row || typeof row !== 'object') continue;
      const att = row as Record<string, unknown>;
      // Index 0 is treated as booker; still run through addGuest which skips booker.
      addGuest(att.email, att.name);
    }

    if (payload.responses && typeof payload.responses === 'object') {
      const guestsField = (payload.responses as Record<string, unknown>).guests;
      let guestValues: unknown[] = [];
      if (Array.isArray(guestsField)) {
        guestValues = guestsField;
      } else if (guestsField && typeof guestsField === 'object') {
        const value = (guestsField as Record<string, unknown>).value;
        if (Array.isArray(value)) guestValues = value;
        else if (typeof value === 'string') guestValues = [value];
      }
      for (const g of guestValues) {
        if (typeof g === 'string') addGuest(g);
        else if (g && typeof g === 'object') {
          const obj = g as Record<string, unknown>;
          addGuest(obj.email ?? obj.value, obj.name);
        }
      }
    }

    return {
      triggerEvent,
      email: bookerEmail,
      startTime: typeof payload.startTime === 'string' ? payload.startTime : null,
      uid: typeof payload.uid === 'string' ? payload.uid : null,
      attendeeName,
      title:
        (typeof payload.title === 'string' && payload.title) ||
        (typeof payload.eventTitle === 'string' && payload.eventTitle) ||
        null,
      guests: Array.from(guestMap.values()),
    };
  }

  private mapCalcomTrigger(triggerEvent: string): TouchEventType | null {
    switch (triggerEvent) {
      case 'BOOKING_CREATED':
        return TouchEventType.DEMO_BOOKED;
      case 'BOOKING_CANCELLED':
        return TouchEventType.DEMO_CANCELLED;
      case 'BOOKING_RESCHEDULED':
        return TouchEventType.DEMO_RESCHEDULED;
      default:
        return null;
    }
  }

  private async createContactFromCalcomBooking(email: string, attendeeName: string | null) {
    const domain = email.includes('@') ? email.split('@')[1] : undefined;
    const nameParts = (attendeeName || '').trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || undefined;
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined;

    let firm = domain ? await this.firms.findOne({ where: { domain } }) : null;
    if (!firm) {
      firm = await this.createFirm({
        name: domain || attendeeName || email,
        domain,
      });
    }

    return this.createContact({
      firmId: firm.id,
      email,
      firstName,
      lastName,
      salutation: firstName ? `Hi ${firstName},` : 'Hello,',
    });
  }
}
