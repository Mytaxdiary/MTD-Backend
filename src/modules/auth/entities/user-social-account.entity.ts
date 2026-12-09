import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { BaseEntity } from '../../../database/base.entity';
import { User } from '../../users/entities/user.entity';

export type SocialProvider = 'google' | 'microsoft';

/**
 * Linked social login identities for firm users (owner/staff).
 * v1: explicit link only — no auto firm create from a cold social login.
 */
@Entity('user_social_accounts')
@Unique('UQ_user_social_provider_subject', ['provider', 'providerUserId'])
@Unique('UQ_user_social_user_provider', ['userId', 'provider'])
@Index('IDX_user_social_accounts_user', ['userId'])
export class UserSocialAccount extends BaseEntity {
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'user_id', type: 'varchar', length: 36 })
  userId: string;

  /** OIDC provider key used by MTD (not the issuer URL). */
  @Column({ type: 'varchar', length: 32 })
  provider: SocialProvider;

  /**
   * Stable subject from the IdP.
   * Google: `sub`. Microsoft: prefer `oid` (fallback `sub` if oid missing).
   */
  @Column({ name: 'provider_user_id', type: 'varchar', length: 255 })
  providerUserId: string;

  /** Token `iss` claim (e.g. https://accounts.google.com). */
  @Column({ type: 'varchar', length: 255 })
  issuer: string;

  /** Microsoft Entra directory tenant id (`tid`), when present. */
  @Column({ name: 'microsoft_tid', type: 'varchar', length: 64, nullable: true })
  microsoftTid?: string | null;

  /** Email from the IdP at link/login time (informational; MTD user email remains source of truth). */
  @Column({ type: 'varchar', length: 255, nullable: true })
  email?: string | null;

  @Column({ name: 'linked_at', type: 'datetime' })
  linkedAt: Date;

  @Column({ name: 'last_login_at', type: 'datetime', nullable: true })
  lastLoginAt?: Date | null;
}
