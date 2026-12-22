import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../database/base.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { piiTransformer } from '../../../common/transformers/pii-column.transformer';

/** HMRC invitation status — any value returned by the API (not a fixed enum). */
export type InvitationStatus = string;

@Entity('clients')
// Unique per-tenant per-NINO enforced via deterministic HMAC hash (plaintext NINO is encrypted).
@Index('UQ_clients_tenant_nino_hash', ['tenantId', 'ninoHash'], { unique: true })
export class Client extends BaseEntity {
  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  @Column({ name: 'tenant_id', type: 'varchar', length: 36 })
  tenantId: string;

  /** Encrypted at rest — AES-256-GCM via piiTransformer. */
  @Column({ name: 'name', type: 'varchar', length: 500, transformer: piiTransformer() })
  name: string;

  /**
   * Optional short name for chase greetings (e.g. "Tom" for Thomas).
   * Encrypted at rest. When unset, chase templates use the first name.
   */
  @Column({
    name: 'preferred_name',
    type: 'varchar',
    length: 500,
    nullable: true,
    transformer: piiTransformer(true),
  })
  preferredName?: string;

  /** Encrypted at rest. Use ninoHash for DB queries / unique checks. */
  @Column({ name: 'nino', type: 'varchar', length: 500, transformer: piiTransformer() })
  nino: string;

  /**
   * Deterministic HMAC-SHA256 of the uppercase NINO.
   * Never exposed in API responses — used only for uniqueness enforcement.
   */
  @Column({ name: 'nino_hash', type: 'varchar', length: 64 })
  ninoHash: string;

  /** Encrypted at rest. */
  @Column({ name: 'postcode', type: 'varchar', length: 500, transformer: piiTransformer() })
  postcode: string;

  /** Encrypted at rest. */
  @Column({ name: 'email', type: 'varchar', length: 500, transformer: piiTransformer() })
  email: string;

  /** Encrypted at rest. */
  @Column({
    name: 'phone',
    type: 'varchar',
    length: 500,
    nullable: true,
    transformer: piiTransformer(true),
  })
  phone?: string;

  /** Encrypted at rest. 10-digit Self Assessment Unique Taxpayer Reference. */
  @Column({
    name: 'utr',
    type: 'varchar',
    length: 500,
    nullable: true,
    transformer: piiTransformer(true),
  })
  utr?: string;

  @Column({ name: 'agent_type', type: 'varchar', length: 20, default: 'main' })
  agentType: string;

  @Column({ name: 'invitation_id', type: 'varchar', length: 100, nullable: true })
  invitationId?: string;

  @Column({
    name: 'invitation_status',
    type: 'varchar',
    length: 64,
    default: 'pending',
  })
  invitationStatus: InvitationStatus;

  @Column({ name: 'invitation_sent_at', type: 'datetime', nullable: true })
  invitationSentAt?: Date;

  @Column({ name: 'invitation_expires_at', type: 'datetime', nullable: true })
  invitationExpiresAt?: Date;

  @Column({ name: 'authorised_at', type: 'datetime', nullable: true })
  authorisedAt?: Date;

  /**
   * Current MTD pipeline status for this client (dashboard + client history).
   * Auto: pending-invite → not-started → chased → submitted.
   * Manual: records-received → ready-for-review (agent).
   */
  @Column({
    name: 'pipeline_status',
    type: 'varchar',
    length: 32,
    default: 'pending-invite',
  })
  pipelineStatus: string;

  /**
   * How this client's bookkeeping is handled.
   * 'bookkeeping' = client uses Xero/QBO themselves (we chase to confirm completion).
   * 'data-request' = client sends raw data to us (we chase for bank statements/receipts).
   */
  @Column({ name: 'workflow_type', type: 'varchar', length: 20, nullable: true, default: null })
  workflowType?: string;

  /**
   * Auto chase is sent only when the firm has auto chase on and this client is auto.
   * Existing and new clients start as manual.
   */
  @Column({ name: 'chase_mode', type: 'varchar', length: 16, default: 'manual' })
  chaseMode: 'auto' | 'manual';

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_user_id' })
  assignedTo?: User | null;

  /** Staff member this client is assigned to. Null = unassigned (owner-only). */
  @Column({ name: 'assigned_to_user_id', type: 'varchar', length: 36, nullable: true })
  assignedToUserId?: string | null;

  /** Portal-only customer — no HMRC authorisation; hidden from the main client list. */
  @Column({ name: 'portal_only', type: 'boolean', default: false })
  portalOnly: boolean;
}
