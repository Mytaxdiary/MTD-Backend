import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../database/base.entity';
import { User } from '../../users/entities/user.entity';
import type { SocialProvider } from './user-social-account.entity';

export type OAuthTransactionPurpose = 'login' | 'link';

/**
 * Short-lived OAuth start/callback state (CSRF `state` + PKCE verifier).
 * Rows are single-use and expire quickly; cleanup job can purge old rows later.
 */
@Entity('oauth_transactions')
@Index('UQ_oauth_transactions_state', ['state'], { unique: true })
@Index('IDX_oauth_transactions_expires', ['expiresAt'])
export class OAuthTransaction extends BaseEntity {
  @Column({ type: 'varchar', length: 32 })
  provider: SocialProvider;

  /** login = firm login page; link = logged-in user attaching a provider. */
  @Column({ type: 'varchar', length: 16 })
  purpose: OAuthTransactionPurpose;

  /** Opaque CSRF state returned by the IdP. */
  @Column({ type: 'varchar', length: 128 })
  state: string;

  /** PKCE code_verifier (plain). Never log this. */
  @Column({ name: 'code_verifier', type: 'varchar', length: 128 })
  codeVerifier: string;

  /** OIDC nonce when used. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  nonce?: string | null;

  /**
   * Safe relative frontend path after success/error (e.g. /login or /settings/security).
   * Never store absolute external URLs.
   */
  @Column({ name: 'return_path', type: 'varchar', length: 512, nullable: true })
  returnPath?: string | null;

  /** Set when purpose=link (logged-in user starting link flow). */
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user?: User | null;

  @Column({ name: 'user_id', type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  @Column({ name: 'expires_at', type: 'datetime' })
  expiresAt: Date;

  @Column({ name: 'consumed_at', type: 'datetime', nullable: true })
  consumedAt?: Date | null;
}
