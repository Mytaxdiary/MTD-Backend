import { Column, Entity } from 'typeorm';
import { TenantAwareBaseEntity } from '../../../database/base-tenant.entity';

/**
 * Records every chase message sent to a client.
 * subject/body are stored already rendered (variables substituted)
 * so the history is accurate even if the template is later edited.
 */
@Entity('chase_logs')
export class ChaseLog extends TenantAwareBaseEntity {
  /** FK to clients.id */
  @Column({ name: 'client_id', type: 'varchar', length: 36 })
  clientId: string;

  /** HMRC business income source id — null for legacy client-level chases */
  @Column({ name: 'business_id', type: 'varchar', length: 64, nullable: true })
  businessId?: string | null;

  /** Trading name at send time (denormalised for history UI) */
  @Column({ name: 'business_name', type: 'varchar', length: 255, nullable: true })
  businessName?: string | null;

  /** HMRC obligation period start — scopes chase to one quarter */
  @Column({ name: 'period_start_date', type: 'date', nullable: true })
  periodStartDate?: string | null;

  /** HMRC obligation period end */
  @Column({ name: 'period_end_date', type: 'date', nullable: true })
  periodEndDate?: string | null;

  /** HMRC due date for the chased period */
  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate?: string | null;

  /** e.g. Q1 2025–26 — denormalised for history UI */
  @Column({ name: 'quarter_label', type: 'varchar', length: 32, nullable: true })
  quarterLabel?: string | null;

  /** FK to chase_templates.id — nullable so logs survive template deletion */
  @Column({ name: 'template_id', type: 'varchar', length: 36, nullable: true })
  templateId?: string;

  /** Delivery channel used */
  @Column({ name: 'channel', type: 'varchar', length: 10, default: 'email' })
  channel: string;

  /** Rendered subject (variables already substituted) */
  @Column({ name: 'subject', type: 'varchar', length: 500 })
  subject: string;

  /** Rendered body (variables already substituted) */
  @Column({ name: 'body', type: 'text' })
  body: string;

  /** sent | opened | responded | bounced */
  @Column({ name: 'status', type: 'varchar', length: 20, default: 'sent' })
  status: string;

  @Column({ name: 'sent_at', type: 'datetime' })
  sentAt: Date;

  /** Agent who triggered the chase (for mailbox audit). */
  @Column({ name: 'sent_by_user_id', type: 'varchar', length: 36, nullable: true })
  sentByUserId?: string;

  /** Actual From address used for delivery. */
  @Column({ name: 'from_email', type: 'varchar', length: 255, nullable: true })
  fromEmail?: string;

  /** agent = firm mailbox. Client chase emails no longer use the system sender. */
  @Column({ name: 'send_via', type: 'varchar', length: 16, nullable: true })
  sendVia?: string;
}
